import {z} from 'zod';

// One local review per event. No I/O, no effect dispatch, no durable delivery claim.
// The caller must establish identity, ownership and the workflow from trusted
// broker records. Never construct scope or routes from a webhook body.
type Scope = Readonly<{
  organizationId:string;
  inboxId:string;
  conversationId:string;
  messageId:string;
  workflowId:string;
  profileId:string;
  owner:'BOT'|'HUMAN'|'PENDING'|'UNCERTAIN';
  authenticated:boolean;
}>;
type Route = Readonly<Pick<Scope,'organizationId'|'inboxId'|'workflowId'|'profileId'> & {
  contextProfileId:string;
  destination:string;
  botId:string;
  queueId:string;
}>;
type Plan =
  | { kind:'BLOCKED'|'DUPLICATE'|'HOLD'|'REVIEW_ROUTE' }
  | { kind:'REPLY'|'END'; messages:string[] }
  | {
      kind:'HANDOFF';
      queueId:string;
      profileId:string;
      botId:string;
      context:{
        destination:string;
        data:{
          conversation_id:string;
          message_id:string;
          resumo:string;
          handoff_request_id?:string;
        };
      };
    };

const flag=z.enum(['SIM','NAO']);
const id=z.string().min(1).max(180).refine(v=>v===v.trim());
const content=z.string().trim().max(4096);

// These are normalized events supplied by a trusted transport, never raw
// callback bodies. A provider status by itself cannot identify the tenant.
const correlationKeys = [
  'organizationId','inboxId','profileId','workflowId','conversationId','sessionId','requestId',
] as const;
type Receipt = Readonly<Record<(typeof correlationKeys)[number],string> & {
  authenticated:boolean;
  status:string;
}>;
export function createHandoffStatusReview(
  pending:Scope & {sessionId:string;requestId:string},
){
  const expected={...pending};
  let resolved=false;
  return {
    receive(event:Receipt):'IGNORE'|'RECONCILE'|'HUMAN_ACTIVE'|'BOT_ACTIVE'{
      if(resolved || expected.owner!=='PENDING' || expected.authenticated!==true ||
         event.authenticated!==true || correlationKeys.some(k=>
           !id.safeParse(expected[k]).success || event[k]!==expected[k]))return 'IGNORE';
      switch(event.status){
        case 'CONFIRMED':
          resolved=true;
          return 'HUMAN_ACTIVE';
        case 'FAILED':
        case 'CANCELLED':
          resolved=true;
          return 'BOT_ACTIVE';
        default:
          return 'RECONCILE';
      }
    },
  };
}

const response=z.object({
  ok_ligo:z.literal('SIM'),
  ignorar_ligo:flag,
  transferir_ligo:flag,
  encerrar_ligo:flag.optional(),
  acao:z.enum(['CONTINUAR','RESPONDER','IGNORAR','TRANSFERIR_HUMANO','ENCERRAR','TRANSFERIR_BOT','ENTRAR_GRUPO']),
  tenant_id:id.optional(),
  message_id:id.optional(),
  conversation_id:id.optional(),
  mensagem:content.optional(),
  mensagem_2:content.optional(),
  tem_mensagem_2:flag.optional(),
  destino:id.optional(),
  destination_ligo:id.optional(),
  fila_destino:id.optional(),
  resumo_handoff:content.optional(),
  resumo_sdr:content.optional(),
  resumo_conversa:content.optional(),
  handoff_request_id:id.optional(),
});

export function createN8nFlowReview(source:Scope, profiles:readonly Route[]) {
  const scope={...source};
  const routes=profiles.map(p=>({...p}));
  let reviewed=false;
  return {
    review(input:unknown):Plan{
      if(reviewed)return {kind:'DUPLICATE'};
      reviewed=true;
      const {organizationId,inboxId,conversationId,messageId,profileId,workflowId}=scope;
      if(scope.authenticated!==true ||
          ![organizationId,inboxId,conversationId,messageId,profileId,workflowId].every(x=>id.safeParse(x).success)){
        return {kind:'BLOCKED'};
      }
      if(scope.owner!=='BOT')return {kind:'HOLD'};
      const parsed=response.safeParse(input);
      if(!parsed.success)return {kind:'BLOCKED'};
      const r=parsed.data;
      if((r.tenant_id!==undefined && r.tenant_id!==organizationId) ||
         (r.message_id!==undefined && r.message_id!==messageId) ||
         (r.conversation_id!==undefined && r.conversation_id!==conversationId)){
        return {kind:'BLOCKED'};
      }
      if(r.ignorar_ligo==='SIM'||r.acao==='IGNORAR')return {kind:'HOLD'};
      if(r.acao==='TRANSFERIR_BOT'||r.acao==='ENTRAR_GRUPO')return {kind:'REVIEW_ROUTE'};
      if((r.transferir_ligo==='SIM')!==(r.acao==='TRANSFERIR_HUMANO') ||
         (r.encerrar_ligo==='SIM')!==(r.acao==='ENCERRAR'))return {kind:'BLOCKED'};

      if(r.acao==='TRANSFERIR_HUMANO'){
        // The label selects an already authorized queue. It is never an HTTP address.
        const labels=new Set([r.destino,r.destination_ligo,r.fila_destino].filter(v=>v!==undefined));
        if(labels.size!==1)return {kind:'BLOCKED'};
        const matches=routes.filter(p=>p.organizationId===organizationId && p.inboxId===inboxId &&
          p.workflowId===workflowId && p.profileId===profileId && labels.has(p.destination));
        const route=matches[0];
        if(matches.length!==1 || !route || route.contextProfileId!==profileId ||
           ![route.botId,route.queueId].every(x=>id.safeParse(x).success))return {kind:'BLOCKED'};
        // Internal preview only. A vendor transport must source the contact
        // from the originating channel and enforce a per-tenant disclosure policy.
        return {kind:'HANDOFF',profileId,botId:route.botId,queueId:route.queueId,
          context:{destination:route.destination,data:{
            conversation_id:conversationId,message_id:messageId,
            resumo:r.resumo_handoff||r.resumo_sdr||r.resumo_conversa||'',
            ...(r.handoff_request_id?{handoff_request_id:r.handoff_request_id}:{})
          }}};
      }
      const messages=r.mensagem?[r.mensagem]:[];
      if(r.tem_mensagem_2==='SIM'){
        if(!r.mensagem_2||!messages.length)return {kind:'BLOCKED'};
        messages.push(r.mensagem_2);
      }
      if(r.acao==='ENCERRAR')return {kind:'END',messages};
      return messages.length?{kind:'REPLY',messages}:{kind:'BLOCKED'};
    },
  };
}
