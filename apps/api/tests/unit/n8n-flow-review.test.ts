import { describe, expect, it } from 'vitest';
import { createN8nFlowReview, createHandoffStatusReview } from '../../src/modules/automations/n8n-flow-review.js';
import { createOmnichannelSession } from '../../src/modules/messaging/omnichannel.js';

const scope = {
  organizationId:'tenant-a', inboxId:'inbox', conversationId:'chat', messageId:'turn-01',
  owner:'BOT' as const, authenticated:true, profileId:'profile-a', workflowId:'agent-a',
};
const route = {
  organizationId:scope.organizationId,inboxId:'inbox',workflowId:'agent-a',profileId:'profile-a',
  contextProfileId:'profile-a',botId:'bot',queueId:'queue-1',destination:'SUPORTE',
};
const reply = {
  ok_ligo:'SIM',ignorar_ligo:'NAO',transferir_ligo:'NAO',encerrar_ligo:'NAO',
  acao:'RESPONDER',mensagem:'Recebemos seu pedido.',message_id:'turn-01',conversation_id:'chat',
};
const human = {...reply,transferir_ligo:'SIM',acao:'TRANSFERIR_HUMANO',destino:'SUPORTE',
  resumo_handoff:'Resumo de teste',handoff_request_id:'r1'};
const plan=(response:unknown)=>createN8nFlowReview(scope,[route]).review(response);
const pending={...scope,owner:'PENDING' as const,requestId:'request-1',sessionId:'session-1'};
const event={...pending,status:'CONFIRMED'};
describe('verified status callback for a single pending request',()=>{
  it('requires an authenticated and correlated event before allowing a human takeover',()=>{
    const gate=createHandoffStatusReview(pending);
    for(const change of [{authenticated:false},{organizationId:'other'},{inboxId:'other'},
      {profileId:'other'},{conversationId:'other'},{requestId:'old'},{sessionId:'old'},{workflowId:'other'}])
      expect(gate.receive({...event,...change})).toBe('IGNORE');
    expect(gate.receive(event)).toBe('HUMAN_ACTIVE');
    expect(gate.receive({...event,status:'FAILED'})).toBe('IGNORE');
    expect(gate.receive(event)).toBe('IGNORE');
  });
  it.each(['FAILED','CANCELLED'])('only %s for a pending request can release the bot',status=>{
    expect(createHandoffStatusReview(pending).receive({...event,status})).toBe('BOT_ACTIVE');
    expect(createHandoffStatusReview({...pending,owner:'HUMAN'}).receive({...event,status})).toBe('IGNORE');
  });
  it('does not infer acceptance or release from queueing, HTTP success or timeout',()=>{
    const gate=createHandoffStatusReview(pending);
    for(const status of ['QUEUED','200','TIMEOUT','UNKNOWN'])expect(gate.receive({...event,status})).toBe('RECONCILE');
    expect(gate.receive({...event,status:'CONFIRMED'})).toBe('HUMAN_ACTIVE');
    expect(createHandoffStatusReview({...pending,sessionId:''}).receive({...event,sessionId:''})).toBe('IGNORE');
  });
});
describe('n8n response contract, isolated from real deliveries',()=>{
  it('supports two explicit replies in order and deduplicates the turn',()=>{
    const turn=createN8nFlowReview(scope,[route]);
    expect(turn.review({...reply,tem_mensagem_2:'SIM',mensagem_2:'Segunda'})).toEqual({kind:'REPLY',messages:[reply.mensagem,'Segunda']});
    expect(turn.review(human)).toEqual({kind:'DUPLICATE'});
  });
  it('does not interpret the text NAO as truthy or emit a hidden second message',()=>{
    expect(plan({...reply,acao:'CONTINUAR',tem_mensagem_2:'NAO',mensagem_2:'stale'})).toEqual({kind:'REPLY',messages:[reply.mensagem]});
  });
  it.each(['HUMAN','PENDING','UNCERTAIN'] as const)('does not talk while the owner is %s',owner=>{
    expect(createN8nFlowReview({...scope,owner},[route]).review(human)).toEqual({kind:'HOLD'});
  });
  it('blocks an unverified sender even for an ordinary reply',()=>{
    expect(createN8nFlowReview({...scope,authenticated:false},[route]).review(reply)).toEqual({kind:'BLOCKED'});
  });
  it.each([{message_id:'turn-02'},{conversation_id:'other'},{tenant_id:'tenant-b'},
    {ok_ligo:'NAO'},{acao:'ERRO'},{acao:'ALIEN'},{transferir_ligo:'SIM'},
    {acao:'TRANSFERIR_HUMANO'},{transferir_ligo:'SIM',encerrar_ligo:'SIM'},
    {tem_mensagem_2:'SIM'},{mensagem:'  '},{ignorar_ligo:'true'},{ok_ligo:true},
  ])('blocks an ambiguous or mismatched response %j',delta=>{
    expect(plan({...reply,...delta})).toEqual({kind:'BLOCKED'});
  });
  it('honors suppression and explicit close',()=>{
    expect(plan({...reply,ignorar_ligo:'SIM'})).toEqual({kind:'HOLD'});
    expect(plan({...reply,acao:'ENCERRAR',encerrar_ligo:'SIM'})).toEqual({kind:'END',messages:[reply.mensagem]});
  });
  it.each(['TRANSFERIR_BOT','ENTRAR_GRUPO'])('keeps internal action %s separate from a human handoff',acao=>{
    expect(plan({...reply,acao,destination_ligo:'OUTRO'})).toEqual({kind:'REVIEW_ROUTE'});
  });
  it('allows only one approved route for the tenant, inbox, workflow and profile',()=>{
    for(const delta of [{organizationId:'tenant-b'},{inboxId:'other'},{workflowId:'other'},
      {contextProfileId:'profile-b'},{contextProfileId:'prfile-a'},{profileId:'profile-b'},
      {queueId:''},{botId:''},{destination:'FINANCEIRO'}]){
      expect(createN8nFlowReview(scope,[{...route,...delta}]).review(human)).toEqual({kind:'BLOCKED'});
    }
    expect(createN8nFlowReview(scope,[route,route]).review(human)).toEqual({kind:'BLOCKED'});
  });
  it('honors the configured destination field and requires matching queue labels',()=>{
    expect(plan({...human,destino:undefined,fila_destino:'SUPORTE'})).toMatchObject({kind:'HANDOFF'});
    expect(plan({...human,fila_destino:'OTHER'})).toEqual({kind:'BLOCKED'});
    expect(plan({...human,destino:undefined})).toEqual({kind:'BLOCKED'});
  });
  it('builds context without relaying arbitrary URLs, contact, credentials or raw payload',()=>{
    const result=plan({...human,url:'https://example.invalid',telefone:'discard',cnpj:'discard',handoff_data_json:'discard',queueId:'discard'});
    expect(result).toMatchObject({kind:'HANDOFF',profileId:'profile-a',queueId:'queue-1',
      context:{destination:'SUPORTE',data:{resumo:'Resumo de teste',handoff_request_id:'r1',conversation_id:'chat',message_id:'turn-01'}}});
    expect(JSON.stringify(result)).not.toContain('discard');
  });
  it('uses the summary fallbacks and isolates the review from profile mutation',()=>{
    const mutable={...route};
    const t=createN8nFlowReview(scope,[mutable]);
    mutable.queueId='wrong';
    expect(t.review({...human,resumo_handoff:undefined,resumo_sdr:'SDR'})).toMatchObject({kind:'HANDOFF',queueId:'queue-1',context:{data:{resumo:'SDR'}}});
    expect(plan({...human,resumo_handoff:undefined,resumo_conversa:'Teste'})).toMatchObject({context:{data:{resumo:'Teste'}}});
  });
  it('rehearses queue, acceptance, status and closure via the existing broker session',async()=>{
    const turn=createN8nFlowReview(scope,[route]), decision=turn.review(human);
    if(decision.kind!=='HANDOFF')throw Error('expected handoff');
    const calls:string[]=[];
    const s=createOmnichannelSession(scope,[{...route,queueId:decision.queueId,profileId:decision.profileId}],async(p,c)=>{
      calls.push(c.operation);
      if(c.operation==='queues')return [{_id:p.queueId,name:'Teste'}];
      if(c.operation==='availability')return c.serviceObjectId===p.queueId;
      if(c.operation==='start')return {accepted:true,sessionId:'session'};
      return 'ACK';
    });
    expect(await s.start('whatsapp','FICTICIO',[])).toBe('QUEUED');
    expect(turn.review(human)).toEqual({kind:'DUPLICATE'});
    expect(s.agent('session','early','Teste')).toBeNull();
    expect(s.accept('session')).toBe('HUMAN_CONFIRMED');
    expect(await s.client('session','client','Teste')).toBe('ACK');
    expect(s.agent('session','agent','Teste')).not.toBeNull();
    expect(await s.receipt('session','agent','delivered')).toBe('ACK');
    expect(s.finish('session')).toBe('RESUME_BOT');
    expect(s.finish('session')).toBe('IGNORE');
    expect(calls).toEqual(['queues','availability','start','message','status']);
  });
});
