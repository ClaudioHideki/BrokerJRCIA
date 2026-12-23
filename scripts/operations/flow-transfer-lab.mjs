import {createN8nFlowReview,createHandoffStatusReview} from '../../apps/api/src/modules/automations/n8n-flow-review.ts';
import {createOmnichannelSession} from '../../apps/api/src/modules/messaging/omnichannel.ts';
import {connectorExample,planConnector} from '../../apps/web/src/automations/connector-contract.ts';
import {readBlockDraft} from '../../apps/web/src/automations/block-draft.ts';

// Separate from the tenant runtime. No transport or credential arguments.
// All names, events and route bindings below belong to this fixed lab only.
export function transferExamples(){
 const external=connectorExample('JRC-025'),bot=connectorExample('JRC-032');
 Object.assign(readBlockDraft(external).values,{service:'HML',queue:'SUPORTE',session:'LAB',timeout:'15',summary:'HML'});
 Object.assign(readBlockDraft(bot).values,{bot:'OTHER',entry:'START'});
 return {external,bot};
}
export const scenarios={
 normal:'Atendimento completo',otherTenant:'Outra empresa',ambiguous:'Destino ambíguo',
 noQueue:'Fila ausente',unavailable:'Sem agente',uncertain:'HTTP 200 sem confirmação',
 timeout:'Tempo esgotado',queued:'Ainda na fila',wrongCallback:'Retorno de outra sessão',
 agentLost:'Falha após o envio ao agente',loop:'Retorno em ciclo',unpublished:'Bot sem versão',missingEntry:'Entrada inexistente'
};
export async function rehearseTransfer(data,fault){
 const trace=[];
 const blocked={outcome:'BLOCKED',trace};
 const plan=planConnector(data);
 if(plan?.mode!=='deferred'||plan.errors.length||!Object.hasOwn(scenarios,fault))return blocked;
 const {values,groups}=readBlockDraft(data);
 if(Object.values(groups).some(r=>r.length))return blocked;
 const source={organizationId:'org-lab',inboxId:'inbox-lab',workflowId:'agent-lab',profileId:'HML',
  conversationId:'LAB',messageId:'msg-lab',authenticated:true,owner:'BOT'};
 const event={ok_ligo:'SIM',ignorar_ligo:'NAO',tenant_id:source.organizationId,
  message_id:source.messageId,conversation_id:source.conversationId};
 const peer=fault==='otherTenant'?'other-org':source.organizationId;
 const candidates=route=>fault==='ambiguous'?[route,route]:[route];
 const botOnly=['loop','unpublished','missingEntry'];
 if(plan.id==='JRC-032'){
  if(![...botOnly,'normal','otherTenant','ambiguous'].includes(fault))return blocked;
  const next=createN8nFlowReview(source,[]).review({...event,acao:'TRANSFERIR_BOT',transferir_ligo:'NAO'});
  if(next.kind!=='REVIEW_ROUTE')return blocked;
  const route={organizationId:peer,inboxId:source.inboxId,bot:'OTHER',
   version:fault==='unpublished'?null:1,entry:fault==='missingEntry'?'RETIRED':'START'};
  const visited=new Set(fault==='loop'?['CURRENT','OTHER']:['CURRENT']);
  const matches=candidates(route).filter(r=>r.organizationId===source.organizationId&&r.inboxId===source.inboxId&&
   r.version&&r.bot===values.bot&&r.entry===values.entry&&!visited.has(r.bot));
  return matches.length===1?{outcome:'BOT_ENTRY',trace,bot:route.bot,entry:route.entry}:blocked;
 }
 const {service,queue,session,timeout}=values;
 if(plan.id!=='JRC-025'||botOnly.includes(fault)||service!==source.profileId||session!==source.conversationId||
  !['SUPORTE','COMERCIAL','FINANCEIRO'].includes(queue)||!/^([1-9]|[1-5][0-9]|60)$/.test(timeout))return blocked;
 const route={organizationId:peer,inboxId:source.inboxId,workflowId:source.workflowId,profileId:'HML',
  contextProfileId:'HML',destination:queue,botId:'bot-lab',queueId:'queue-'+queue};
 const review=createN8nFlowReview(source,candidates(route));
 const handoff=review.review({...event,acao:'TRANSFERIR_HUMANO',transferir_ligo:'SIM',
  destino:queue,resumo_handoff:'HML',handoff_request_id:'request-lab',unknown:'ignore-me'});
 if(handoff.kind!=='HANDOFF'||handoff.queueId!==route.queueId)return blocked;
 const id='external-session';
 const exchange=async(p,c)=>{
  if(p.profileId!==service||p.queueId!==handoff.queueId)throw Error('scope');
  trace.push(c);
  if(c.operation==='queues')return fault==='noQueue'?[]:[{_id:p.queueId,name:'HML'}];
  if(c.operation==='availability')return fault!=='unavailable';
  if(c.operation==='start'){
   if(fault==='timeout')throw Error('timeout');
   return fault==='uncertain'?{status:200}:{accepted:true,sessionId:id};
  }
  if(c.operation==='message'&&fault==='agentLost')throw Error('timeout');
  return 'ACK';
 };
 const bridge=createOmnichannelSession(source,[route],exchange);
 const history=[{id_message:source.messageId,bot:false,message:handoff.context.data.resumo,type:'Text',
  status:'delivered',when:'2030-01-01T00:00:00.000Z'}];
 const start=()=>bridge.start('whatsapp','CONTACT-LAB',history);
 const result=await start().catch(()=>'UNCONFIRMED');
 const duplicateStart=await start();
 const out={trace,duplicateStart,timeoutSeconds:Number(timeout)};
 if(result!=='QUEUED')return {...out,outcome:result==='UNCONFIRMED'?'RECONCILE':result};
 const pending={...source,owner:'PENDING',sessionId:id,requestId:handoff.context.data.handoff_request_id};
 const status=createHandoffStatusReview(pending);
 const accepted=status.receive({...pending,sessionId:fault==='wrongCallback'?'other':id,status:fault==='queued'?'QUEUED':'CONFIRMED'});
 if(accepted!=='HUMAN_ACTIVE')return {...out,outcome:'RECONCILE'};
 const wrongSession=bridge.accept('other');
 const agentAccepted=bridge.accept(id);
 if(agentAccepted!=='HUMAN_CONFIRMED')return {...out,outcome:'RECONCILE'};
 const message=()=>bridge.client(id,'msg2','TEST-CLIENT');
 const sent=await message().catch(()=>'UNCONFIRMED');
 const duplicateClient=await message();
 if(sent!=='ACK')return {...out,duplicateClient,outcome:'RECONCILE'};
 const response=bridge.agent(id,'msg3','TEST-AGENT');
 const duplicateAgent=bridge.agent(id,'msg3','TEST-AGENT')===null;
 if(response?.conversationId!==source.conversationId||response?.inboxId!==source.inboxId||
  response?.organizationId!==source.organizationId||await bridge.receipt(id,'msg3','delivered')!=='ACK')
  return {...out,outcome:'RECONCILE'};
 const outcome=bridge.finish(id);
 const duplicateClose=bridge.finish(id);
 return {...out,wrongSession,agentAccepted,duplicateClient,duplicateAgent,outcome,duplicateClose,
  replayed:trace.filter(t=>t.operation==='start'||t.operation==='message').length-2};
}
