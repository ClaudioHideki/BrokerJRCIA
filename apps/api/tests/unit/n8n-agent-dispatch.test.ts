import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { HttpQueryNodeConfigSchema } from '@jrc/contracts';
import { createAutomationHttpEffectDispatcher } from '../../src/modules/automations/http-effect.js';
import { createN8nAgentGuard } from '../../src/modules/automations/n8n-agent-guard.js';
import type { OutboxRow } from '../../src/modules/automations/repository.js';

const keys = ['kind', 'texto', 'complemento', 'setor', 'grupo'];
const organizationId = randomUUID(), conversationId = randomUUID(), channelId = randomUUID();
const grant = { organizationId, channelId, conversationId, automationId: randomUUID(), version: 1,
  integrationId: randomUUID(), destinationRevision: 1, accountId: 7, inboxId: 9,
  nodeId: 'agent', url: 'https://synthetic.example/webhook-test/offline', credentialId: randomUUID(),
  credentialRevision: 1, workflowId: 'agent-demo', tenantId: 'demo', profileId: 'test',
  groups: ['PRIVACIDADE'], routes: [{destination: 'SUPORTE', legacyLabel: 'help'}] };
const config = { httpConfigVersion: 2, method: 'POST', requestProfile: 'N8N_AGENT_HML',
  url: grant.url, credentialId: grant.credentialId, credentialRevision: 1, responseMode: 'selected',
  responseFields: keys.map(path => ({path, target: 'out_' + path})), queryParameters: {}, headers: {},
  bodyJson: JSON.stringify({operacao: 'AGENT', texto: '{{message}}'}), retryAttempts: 0,
  timeoutMs: 8000, maxResponseBytes: 32768, target: 'status' };
const message = 'Oi, "teste" {{literal}}';
const item: OutboxRow = {id: randomUUID(), executionId: randomUUID(), leaseToken: randomUUID(), channelId,
  conversationId, organizationId, nodeId: 'agent', ordinal: 1000, attempts: 1, kind: 'IO_HTTP',
  payload: {...config, nodeType: 'http', runtimeStateVersion: 2, variables: {message, private: 'hidden'}}};
function fixture(changes = {}, allow = true) {
  const audit = vi.fn(async () => {});
  const request = vi.fn(async () => {
    const body = JSON.stringify({message_id: item.id, conversation_id: conversationId, tenant_id: 'demo',
      ok_ligo: 'SIM', acao: 'RESPONDER', mensagem: 'Olá', tem_mensagem_2: 'NAO', ignorar_ligo: 'NAO',
      transferir_ligo: 'NAO', encerrar_ligo: 'NAO', estado_conversa: 'BOT_ACTIVE',
      handoff_status: 'NONE', handoff_request_id: '', destino: '', destination_ligo: '', fila_destino: '',
      ...changes});
    return {outcome:'success' as const, status:200, bytes:body.length, body, headers:{}};
  });
  const check = vi.fn(async () => allow);
  const guard = createN8nAgentGuard(JSON.stringify([grant]), check);
  const run = (row = item, enabled = true) => createAutomationHttpEffectDispatcher({
    request, audit, ...(enabled ? {agentGuard:guard} : {}), resolveCredential: async () => ({
      type:'BEARER', revision:1, metadata:{allowedOrigins:['https://synthetic.example']}, secret:{token:'synthetic'}
    })
  }).dispatch(row);
  return {run, request, audit, check};
}
describe('agent over API v2, isolated text only', () => {
  it('validates the closed contract without changing generic API v2 requests', () => {
    expect(HttpQueryNodeConfigSchema.safeParse(config).success).toBe(true);
    for (const changes of [{responseMode:'body',responseFields:undefined},{headers:{'x-request-id':'x'}},
      {queryParameters:{tenant:'x'}},{bodyJson:'{"operacao":"AGENT","texto":"fixed"}'},
      {responseFields:config.responseFields.slice(1)}])
      expect(HttpQueryNodeConfigSchema.safeParse({...config,...changes}).success).toBe(false);
  });
  it('builds identity from the claim and projects only approved response fields', async () => {
    const {run, request, audit, check} = fixture();
    const result = await run();
    expect(result).toMatchObject({kind:'SENT',resumePayload:{outcome:'success',output:{status:200,
      fields:{out_kind:'REPLY',out_texto:'Olá',out_grupo:'',out_complemento:'',out_setor:''}}}});
    expect(request).toHaveBeenCalledTimes(1);
    const [sent] = request.mock.calls[0] as unknown as [{body:string;headers:Record<string,string>}];
    expect(JSON.parse(sent.body)).toEqual({event_type:'MESSAGE',tenant_id:'demo',conversation_id:conversationId,
      message_id:item.id,mensagem:message,origem:'BROKER',canal:'WHATSAPP',source_type:'TEXT',
      human_active:false,environment:'HML'});
    expect(sent.headers['x-request-id']).toBe(item.id);
    expect(audit.mock.calls).toEqual([[item,'success',expect.any(Number),grant.credentialId,{status:'completed'}]]);
    expect(check).toHaveBeenCalledTimes(1);
    if (result.kind !== 'SENT') throw Error('expected receipt');
    expect(result.commit).toBeTypeOf('function');
    check.mockResolvedValueOnce(false);
    await expect(result.commit!({} as never)).rejects.toThrow('AUTOMATION_AGENT_AUTHORITY_CHANGED');
  });
  it('rejects production webhook paths and ambiguous credential grants',()=>{
    for(const raw of ['{',JSON.stringify([{...grant,url:'https://synthetic.example/webhook/public'}]),
      JSON.stringify([grant,grant]),JSON.stringify([{...grant,extra:'x'}])])
      expect(()=>createN8nAgentGuard(raw,async()=>true)).toThrow('AUTOMATION_AGENT_POLICY_INVALID');
  });
  it('never requests or resumes when permission or correlation is missing', async () => {
    const {run,request} = fixture();
    for(const row of [{...item,organizationId:randomUUID()}, {...item,conversationId:randomUUID()},
      {...item,attempts:2},{...item,nodeId:'other'}, {...item,payload:{...item.payload,requestProfile:undefined}},
      {...item,payload:{...item.payload,url:'https://synthetic.example/webhook-test/other'}},
      {...item,payload:{...item.payload,credentialId:grant.credentialId.toUpperCase(),requestProfile:undefined}},
      {...item,payload:{method:'POST',url:grant.url,credentialId:'{{key}}',variables:{key:grant.credentialId}}}]){
      expect(await run(row)).not.toHaveProperty('resumePayload');
    }
    expect(await run(item,false)).not.toHaveProperty('resumePayload');
    expect(request).not.toHaveBeenCalled();
    const denied = fixture({},false);
    expect(await denied.run()).not.toHaveProperty('resumePayload');
    expect(denied.request).not.toHaveBeenCalled();
    for(const changes of [{message_id:randomUUID()},{message_id:undefined},{conversation_id:'another'},{tenant_id:'other'}]){
      const other=fixture(changes);
      expect(await other.run()).toMatchObject({kind:'UNKNOWN'});
      expect(other.request).toHaveBeenCalledTimes(1);
    }
  });
});
