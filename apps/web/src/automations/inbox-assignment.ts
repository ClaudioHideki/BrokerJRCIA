import { boxTemplateRoutes, type AutomationDefinitionV1, type ChannelV1 } from '@jrc/contracts';
import { ApiClientError, type ApiClient } from '../api/client.js';
import { bindChannelAutomation, getChannel, getChannelAutomation, listChannels } from '../channels/api.js';
import { checkBoxRouting } from './check-box-routing.js';
import { getBoxRouting } from './box-routing-api.js';
import { listVersions } from './api.js';

type Owner = Awaited<ReturnType<typeof getChannelAutomation>>;
export type TargetBot = { id: string; organizationId: string; name: string; version: number; departments: boolean };
export type Review = {
  box: ChannelV1;
  owner?: Owner;
  profileRevision?: number;
  teams?: string;
  issue?: string;
  confirmed?: boolean;
};

const changed = 'O vínculo ou a conexão mudou. Atualize e revise esta caixa.';
const invalid = 'O retorno não corresponde à caixa ou à empresa selecionada.';
export const providerLabel = (c: ChannelV1) => c.provider === 'QR' ? 'QR Code' : 'Meta oficial';
export const boxName = (c: ChannelV1) => c.identity.displayName || 'Caixa WhatsApp';
export const connectionReady = (c: ChannelV1) => c.providerStatus === 'READY' && c.transportStatus === 'CONNECTED';
export function unavailable(c: ChannelV1) {
  if (c.archivedAt || c.provider === 'CENTRAL') return 'Caixa indisponível';
  if (!connectionReady(c)) return 'Conexão pendente';
  if (c.automationStatus === 'UNKNOWN' || c.automationStatus === 'ERROR') return 'Verifique a automação';
  return '';
}
export const published = (b: AutomationDefinitionV1, org: string) =>
  b.organizationId === org && b.lifecycleStatus !== 'ARCHIVED' && !!b.activeVersion;

export async function assignmentChannels(client: ApiClient, org: string, signal: AbortSignal) {
  const found = new Map<string, ChannelV1>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    if (signal.aborted) throw new Error('cancelled');
    const page = await listChannels(client, false, { pageSize: 100, ...(cursor ? { cursor } : {}) }, signal);
    for (const c of page.data) {
      if (c.organizationId === org && !c.archivedAt && c.provider !== 'CENTRAL') found.set(c.id, c);
    }
    cursor = page.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new Error('invalid cursor');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return [...found.values()];
}

// The draft may have changed since publication. Only the reviewed version may be activated.
export async function resolveTarget(client: ApiClient, org: string, bot: AutomationDefinitionV1): Promise<TargetBot> {
  if (!published(bot, org)) throw new Error('unpublished');
  const version = (await listVersions(client, bot.id)).find(v =>
    v.automationId === bot.id && v.organizationId === org && v.version === bot.activeVersion);
  if (!version) throw new Error('missing version');
  return { id: bot.id, name: bot.name, organizationId: org, version: version.version,
    departments: boxTemplateRoutes(version.graph).length > 0 };
}

function belongs(c: ChannelV1, owner: Owner) {
  const b = owner.binding;
  return !b || (b.organizationId === c.organizationId && b.channelId === (c.messagingChannelId ?? c.id));
}
function matches(c: ChannelV1, owner: Owner, target: TargetBot) {
  return belongs(c, owner) && owner.binding?.automationId === target.id &&
    owner.binding.version === target.version && owner.binding.status === 'ACTIVE';
}

export async function reviewBox(client: ApiClient, target: TargetBot, box: ChannelV1): Promise<Review> {
  if (box.organizationId !== target.organizationId || unavailable(box))
    return { box, issue: unavailable(box) || invalid };
  try {
    const owner = await getChannelAutomation(client, box.id);
    if (!belongs(box, owner)) return { box, issue: invalid };
    if (matches(box, owner, target)) return { box, owner, confirmed: true };
    if (box.ownerRevision !== undefined && owner.ownerRevision !== box.ownerRevision)
      return { box, issue: changed };
    if (!owner.binding && box.automationStatus !== 'UNBOUND') return { box, issue: 'Confira o responsável atual na caixa.' };
    if (!target.departments) return { box, owner };
    if (!box.destination || !box.messagingChannelId) return { box, issue: 'Configure o JRC Conversas nesta caixa.' };
    const data = await getBoxRouting(client, target.organizationId, target.id, target.version, box.messagingChannelId);
    if (!data.profile || !data.routes.length) return { box, issue: 'Salve os departamentos e atendentes desta versão.' };
    if (data.catalog.scope.inboxId !== box.destination.inboxId ||
        data.catalog.scope.integrationId !== box.destination.integrationId)
      return { box, issue: 'O destino humano mudou. Confira o atendimento desta caixa.' };
    const {pending} = checkBoxRouting(data, data.profile.config);
    if (pending.length) return { box, issue: pending.join(' ') };
    const teams = data.profile.config.routes.map(route =>
      data.catalog.teams.find(t => t.id === route.teamId)?.name ?? 'Equipe a conferir').join(', ');
    return { box, owner, profileRevision: data.profile.revision, teams };
  } catch {
    return { box, issue: 'Não foi possível conferir o vínculo e os destinos desta caixa.' };
  }
}

function sameBox(a: ChannelV1, b: ChannelV1) {
  return a.organizationId === b.organizationId && a.id === b.id && a.provider === b.provider &&
    a.messagingChannelId === b.messagingChannelId && a.identity.maskedAddress === b.identity.maskedAddress &&
    a.identity.displayName === b.identity.displayName && a.destination?.integrationId === b.destination?.integrationId &&
    a.destination?.inboxId === b.destination?.inboxId && !unavailable(b);
}

// Each channel has a separate owner revision. Never retry an ambiguous write automatically.
export async function activateBox(client: ApiClient, target: TargetBot, row: Review, signal: AbortSignal): Promise<Review> {
  const { box, owner, profileRevision } = row;
  if (row.confirmed || row.issue || !owner || box.organizationId !== target.organizationId || signal.aborted) return row;
  let sent = false;
  try {
    const fresh = await getChannel(client, box.id);
    if (!sameBox(box, fresh) || (fresh.ownerRevision !== undefined && fresh.ownerRevision !== owner.ownerRevision))
      return { box, issue: changed };
    if (signal.aborted) return row;
    if (target.departments) {
      if (!profileRevision || !box.messagingChannelId) return { box, issue: 'Confira os departamentos.' };
      sent = true;
      await client.request('/v1/automations/' + target.id + '/bindings', {
        method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ channelId: box.messagingChannelId, version: target.version,
          expectedOwnerRevision: owner.ownerRevision, expectedProfileRevision: profileRevision })
      });
    } else {
      sent = true;
      const result = await bindChannelAutomation(client, box.id, {
        automationId: target.id, version: target.version, expectedOwnerRevision: owner.ownerRevision
      });
      if (box.messagingChannelId && matches(box, result, target)) return { box, confirmed: true };
    }
  } catch (error) {
    if (!sent) return { box, issue: 'Não foi possível reconferir a conexão.' };
    if (error instanceof ApiClientError && error.status >= 400 && error.status < 500) {
      if (error.code === 'ATTENDANCE_HANDOFF_CONTEXT_CHANGED')
        return { box, issue: 'O destino humano fixo pertence a outro contexto. Revise o bloco de transferência.' };
      if (error.code === 'ATTENDANCE_OWNER_CHANGED') return { box, issue: changed };
      return { box, issue: error.message || 'Vínculo recusado. Confira permissões e destinos.' };
    }
  }
  if (!signal.aborted) {
    try {
      // The first QR binding can materialize the messaging channel during PUT.
      const current = await getChannel(client, box.id);
      if (current.id !== box.id || current.organizationId !== target.organizationId || current.provider !== box.provider ||
          (box.messagingChannelId && current.messagingChannelId !== box.messagingChannelId)) return {box,issue:invalid};
      if (!signal.aborted && matches(current, await getChannelAutomation(client, box.id), target)) return { box, confirmed: true };
    } catch { /* The operator must review the current state before attempting another write. */ }
  }
  return { box, issue: 'Ativação sem confirmação. Confira o vínculo antes de tentar outra vez.' };
}
