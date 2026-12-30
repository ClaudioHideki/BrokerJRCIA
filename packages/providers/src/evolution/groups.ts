import type { ProviderContext } from '../contracts/types.js';
import {
  EvolutionClient, evolutionProviderError,
  type EvolutionClientOptions, type EvolutionFetch,
} from './client.js';

// Local admission limits, not pagination or limits promised by Evolution.
const maximumResponseBytes = 2_097_152;
const maximumGroups = 2_000;
const operationTimeoutMs = 15_000;
const groupJidPattern = /^\d+(?:-\d+)?@g\.us$/u;
const diagnosticBytes = 2048;
const diagnosticTimeoutMs = 25;
const diagnosticChunks = 32;

type GroupFailureKind = 'GROUP_RATE_LIMIT' | 'GROUP_SESSION_UNAVAILABLE'
  | 'GROUP_METADATA_INCOMPLETE' | 'GROUP_TIMEOUT' | 'GROUP_UNCLASSIFIED';

// Evolution 2.3.8 main.ts returns response.message. Never search arbitrary
// fields, log the payload, or attach exception details from the upstream.
function classifyFailure(bytes: Uint8Array): GroupFailureKind {
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (data?.status !== 500 || data.error !== 'Internal Server Error') return 'GROUP_UNCLASSIFIED';
  const message = data.response?.message;
  const value = Array.isArray(message) && message.length === 1 ? message[0] : message;
  if (typeof value !== 'string') return 'GROUP_UNCLASSIFIED';
  switch (value.replace(/^(?:Error|TypeError): /u, '')) {
    case 'rate-overlimit':
    case 'Too Many Requests': return 'GROUP_RATE_LIMIT';
    case 'Connection Closed':
    case 'Connection Lost':
    case 'Connection Terminated':
    case 'Not Connected': return 'GROUP_SESSION_UNAVAILABLE';
    case "Cannot read properties of undefined (reading 'participants')":
    case "Cannot read properties of null (reading 'participants')": return 'GROUP_METADATA_INCOMPLETE';
    case 'Timed Out':
    case 'ETIMEDOUT': return 'GROUP_TIMEOUT';
    default: return 'GROUP_UNCLASSIFIED';
  }
}

// At most one bounded read of the existing 500 response, with no retry.
// Cancel wakes a pending read even when the source's cancel promise stalls.
async function failureKind(response: Response, signal?: AbortSignal | null): Promise<GroupFailureKind> {
  const body = response.body;
  if (!body || body.locked) return 'GROUP_UNCLASSIFIED';
  const length = response.headers.get('content-length');
  if (signal?.aborted || response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json'
    || (length !== null && (!/^\d+$/u.test(length) || Number(length) < 1 || Number(length) > diagnosticBytes))) {
    void body.cancel().catch(() => undefined);
    return 'GROUP_UNCLASSIFIED';
  }
  const reader = body.getReader();
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    void reader.cancel().catch(() => undefined);
  };
  const timer = setTimeout(stop, diagnosticTimeoutMs);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const buffer = new Uint8Array(diagnosticBytes);
    let used = 0;
    for (let i = 0; i <= diagnosticChunks; i++) {
      const { done, value } = await reader.read();
      if (stopped) return 'GROUP_UNCLASSIFIED';
      if (done) return classifyFailure(buffer.subarray(0, used));
      if (i === diagnosticChunks || value.byteLength > buffer.length - used) return 'GROUP_UNCLASSIFIED';
      buffer.set(value, used);
      used += value.byteLength;
    }
    return 'GROUP_UNCLASSIFIED';
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    stop();
    reader.releaseLock();
  }
}

export interface EvolutionGroupCatalogItem {
  groupJid: string;
  subject: string;
  participantCount: number;
  restrict: boolean | null;
  announce: boolean | null;
  isCommunity: boolean | null;
  isCommunityAnnounce: boolean | null;
  linkedParent: string | null;
}

function invalidResponse(): never {
  throw evolutionProviderError('PROVIDER_INVALID_RESPONSE');
}

function groupJid(value: unknown): string {
  if (typeof value !== 'string' || value.length > 128 || !groupJidPattern.test(value)) invalidResponse();
  return value;
}

function observedBoolean(value: unknown): boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'boolean') invalidResponse();
  return value;
}

function normalizeGroup(value: unknown): EvolutionGroupCatalogItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidResponse();
  const row = value as Record<string, unknown>;
  if (typeof row.subject !== 'string' || !row.subject.trim() || row.subject.length > 256
    || typeof row.size !== 'number' || !Number.isSafeInteger(row.size) || row.size < 0 || row.size > 100_000) {
    invalidResponse();
  }
  return {
    groupJid: groupJid(row.id), subject: row.subject, participantCount: row.size,
    restrict: observedBoolean(row.restrict), announce: observedBoolean(row.announce),
    isCommunity: observedBoolean(row.isCommunity), isCommunityAnnounce: observedBoolean(row.isCommunityAnnounce),
    linkedParent: row.linkedParent === undefined || row.linkedParent === null ? null : groupJid(row.linkedParent),
  };
}

function encodedKey(key: string): string {
  if (typeof key !== 'string' || !key || key.length > 200 || key === '.' || key === '..') {
    throw evolutionProviderError('INVALID_PROVIDER_CONTEXT');
  }
  return encodeURIComponent(key);
}

// Validate byte admission and UTF-8 before the shared client buffers/parses JSON.
// The same operation signal bounds fetch and the entire response consumption.
function boundedFetch(fetch: EvolutionFetch, diagnostic: { kind?: GroupFailureKind }): EvolutionFetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    if (!response.ok) {
      if (response.status === 500) {
        diagnostic.kind = await failureKind(response, init?.signal).catch(() => 'GROUP_UNCLASSIFIED' as const);
      } else {
        void response.body?.cancel().catch(() => undefined);
      }
      return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
    const contentLength = response.headers.get('content-length');
    if (contentLength !== null && (!/^\d+$/u.test(contentLength)
      || !Number.isSafeInteger(Number(contentLength)) || Number(contentLength) > maximumResponseBytes)) {
      void response.body?.cancel().catch(() => undefined);
      // Surface validation at body consumption, preserving the shared client's
      // INVALID_RESPONSE classification instead of disguising it as fetch I/O.
      const body = new ReadableStream<Uint8Array>({
        start(controller) { controller.error(evolutionProviderError('PROVIDER_INVALID_RESPONSE')); },
      });
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
    if (!response.body) return response;
    let bytes = 0;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > maximumResponseBytes) invalidResponse();
        try { decoder.decode(chunk, { stream: true }); } catch { invalidResponse(); }
        controller.enqueue(chunk);
      },
      flush() {
        try { decoder.decode(); } catch { invalidResponse(); }
      },
    }), init?.signal ? { signal: init.signal } : {});
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

/**
 * Catalog read only. Verified against Evolution fa09d378's fetchAllGroups route
 * and Baileys implementation; this does not establish the installed version,
 * participant details, group sending, Meta support or central representation.
 */
export class EvolutionGroupsClient {
  readonly #options: EvolutionClientOptions & { fetch: EvolutionFetch };

  constructor(options: EvolutionClientOptions) {
    // Retain eager configuration validation. Each list call gets a private
    // diagnostic slot, even when multiple requests reuse a request ID.
    this.#options = { ...options, fetch: options.fetch ?? globalThis.fetch };
    void new EvolutionClient(this.#options);
  }

  async list(context: ProviderContext, instanceKey: string): Promise<EvolutionGroupCatalogItem[]> {
    const key = encodedKey(instanceKey);
    const diagnostic: { kind?: GroupFailureKind } = {};
    const client = new EvolutionClient({ ...this.#options, fetch: boundedFetch(this.#options.fetch, diagnostic) });
    const operation = client.beginOperation(context, operationTimeoutMs);
    const selected = process.env.EVOLUTION_GROUP_CATALOG_METADATA_ONLY_ORGANIZATION_ID;
    const metadataOnly = selected === context.organizationId && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu.test(selected);
    const query = metadataOnly ? 'getParticipants=false&getPictures=false' : 'getParticipants=false';
    const response = await operation.request({ method: 'GET', path: `/group/fetchAllGroups/${key}?${query}` })
      .catch((error: unknown) => {
        if (diagnostic.kind && error instanceof Error && Object.getOwnPropertyDescriptor(error, 'httpStatus')?.value === 500) {
          Object.defineProperty(error, 'groupFailureKind', { value: diagnostic.kind });
        }
        throw error;
      });
    if (!response.found || !Array.isArray(response.body) || response.body.length > maximumGroups) invalidResponse();
    const items = response.body.map(normalizeGroup);
    if (new Set(items.map(item => item.groupJid)).size !== items.length) invalidResponse();
    return items;
  }
}
