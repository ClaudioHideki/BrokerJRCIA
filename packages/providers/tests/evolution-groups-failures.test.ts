import { describe, expect, it, vi } from 'vitest';
import { EvolutionGroupsClient } from '../src/evolution/groups.js';

const context = {
  organizationId: 'synthetic', requestId: 'synthetic',
  signal: new AbortController().signal, deadline: new Date(Date.now() + 60_000),
};
const options = { baseUrl: 'https://engine.test', apiKey: 'private-canary' };
const json = { 'content-type': 'application/json; charset=utf-8' };
const envelope = (message: unknown) => JSON.stringify({ status: 500, error: 'Internal Server Error', response: { message } });

async function failure(response: Response, signal = context.signal) {
  const fetch = vi.fn(async () => response);
  const client = new EvolutionGroupsClient({ ...options, fetch });
  const error = await client.list({ ...context, signal }, 'private-canary').catch((e: unknown) => e);
  expect(fetch).toHaveBeenCalledOnce();
  expect(error).toMatchObject({ code: 'PROVIDER_REQUEST_FAILED', message: 'PROVIDER_REQUEST_FAILED', httpStatus: response.status });
  expect(JSON.parse(JSON.stringify(error))).toEqual({ code: 'PROVIDER_REQUEST_FAILED', name: 'EvolutionProviderError' });
  expect(JSON.stringify(Object.getOwnPropertyDescriptors(error))).not.toContain('private-canary');
  expect(response.body?.locked).not.toBe(true);
  return Object.getOwnPropertyDescriptor(error, 'groupFailureKind');
}

describe('Evolution group catalog private HTTP 500 diagnostics', () => {
  it.each([
    ['rate-overlimit', 'GROUP_RATE_LIMIT'],
    [['Error: Connection Closed'], 'GROUP_SESSION_UNAVAILABLE'],
    ["Cannot read properties of undefined (reading 'participants')", 'GROUP_METADATA_INCOMPLETE'],
    ["Cannot read properties of undefined (reading 'length')", 'GROUP_UNCLASSIFIED'],
    ["Cannot read properties of null (reading 'length')", 'GROUP_UNCLASSIFIED'],
    ['Timed Out', 'GROUP_TIMEOUT'],
    ['private-canary Timed Out', 'GROUP_UNCLASSIFIED'],
    [['Timed Out', 'private-canary'], 'GROUP_UNCLASSIFIED'],
    [{ stack: 'Connection Closed' }, 'GROUP_UNCLASSIFIED'],
  ] as const)('only classifies exact Evolution error messages (%#)', async (message, expected) => {
    const result = await failure(new Response(envelope(message), { status: 500, headers: json }));
    expect(result).toEqual({ value: expected, enumerable: false, configurable: false, writable: false });
  });

  it.each([
    null, '{"response":', new Uint8Array([0xff]),
    '{"status":500,"error":"Internal Server Error","message":"Connection Closed"}',
    '{"status":429,"error":"Internal Server Error","response":{"message":"Timed Out"}}',
    envelope('Timed Out').padEnd(2049),
  ])('ignores malformed, unrelated and excessive bodies (%#)', async body => {
    const result = await failure(new Response(body, { status: 500, headers: json }));
    expect(result?.value).toBe('GROUP_UNCLASSIFIED');
  });

  it('accepts a complete split body exactly at the byte limit', async () => {
    const bytes = new TextEncoder().encode(envelope('Timed Out').padEnd(2048));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 21));
        controller.enqueue(bytes.subarray(21));
        controller.close();
      },
    });
    const result = await failure(new Response(stream, { status: 500, headers: { ...json, 'content-length': '2048' } }));
    expect(result?.value).toBe('GROUP_TIMEOUT');
  });

  it.each([
    [500, { 'content-type': 'text/plain' }],
    [500, { ...json, 'content-length': '2049' }],
    [500, { ...json, 'content-length': 'invalid' }],
    [503, json],
    [429, json],
  ] as const)('skips and cancels ineligible streams without reading them (%#)', async (status, headers) => {
    const pull = vi.fn();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
    const result = await failure(new Response(body, { status, headers }));
    expect(pull).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(result?.value).toBe(status === 500 ? 'GROUP_UNCLASSIFIED' : undefined);
  });

  it.each(['stall', 'abort', 'flood', 'oversize', 'error'])('bounds and releases a %s stream', async mode => {
    const controller = new AbortController();
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    let reads = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(stream) {
        reads++;
        if (mode === 'abort') controller.abort();
        if (mode === 'error') throw Error('private-canary');
        if (mode === 'flood') stream.enqueue(new Uint8Array(0));
        if (mode === 'oversize') stream.enqueue(new Uint8Array(1025));
      }, cancel,
    }, { highWaterMark: 0 });
    const result = await failure(new Response(body, { status: 500, headers: json }), controller.signal);
    expect(result?.value).toBe('GROUP_UNCLASSIFIED');
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(mode === 'oversize' ? 2 : 33);
    if (mode !== 'error') expect(cancel).toHaveBeenCalledOnce();
  }, 1000);

  it('keeps concurrent responses isolated even with the same request ID', async () => {
    const client = new EvolutionGroupsClient({ ...options, fetch: async url =>
      new Response(envelope(String(url).includes('slow') ? 'Timed Out' : 'Connection Closed'), { status: 500, headers: json }) });
    const results = await Promise.all(['slow', 'offline'].map(key =>
      client.list(context, key).catch((e: unknown) => Object.getOwnPropertyDescriptor(e, 'groupFailureKind')?.value)));
    expect(results).toEqual(['GROUP_TIMEOUT', 'GROUP_SESSION_UNAVAILABLE']);
  });

  it('keeps validation at construction', () => {
    expect(() => new EvolutionGroupsClient({ ...options, apiKey: '' })).toThrow('INVALID_EVOLUTION_CONFIGURATION');
  });
});
