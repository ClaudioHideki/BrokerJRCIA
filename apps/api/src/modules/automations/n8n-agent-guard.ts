import { z } from 'zod';
import type { HttpQueryNodeConfig } from '@jrc/contracts';
import type { TenantTransaction } from '../../db/tenant-transaction.js';
import { lockAttendanceChannelRead, resolveAttendanceScope } from '../attendance/repository.js';
import { runtimeAuthorityAllows } from '../attendance/runtime-authority.js';
import { normalizeJadeResponse, type JadeResponseContext } from './jade-response.js';
import type { OutboxRow } from './repository.js';
import type { SubflowSnapshot } from './subflow-dependencies.js';
import { AutomationError } from './errors.js';

const label = z.string().min(1).max(120).refine(v=>v===v.trim()&&!/[\x00-\x1f\x7f]/u.test(v));
const positive = z.number().int().positive();
const grantSchema = z.strictObject({
  organizationId:z.uuid(), channelId:z.uuid(), conversationId:z.uuid(), automationId:z.uuid(),
  version:positive, nodeId:label, credentialId:z.uuid(), credentialRevision:positive,
  url:z.url().max(2048).refine(v=>{
    const url=new URL(v);
    return url.protocol==='https:' && url.href===v && !url.search && !url.hash && !url.username &&
      !url.password && /^\/webhook-test\/[a-zA-Z0-9_-]+$/.test(url.pathname);
  }),
  integrationId:z.uuid(), accountId:positive, inboxId:positive, destinationRevision:positive,
  tenantId:label, workflowId:label, profileId:label,
  groups:z.array(z.enum(['TRABALHE_CONOSCO','PRIVACIDADE','JRC_CONVERSAS'])).max(3),
  routes:z.array(z.strictObject({destination:z.enum(['SUPORTE','FINANCEIRO']),legacyLabel:label})).max(2),
});
type Grant = z.infer<typeof grantSchema>;
type Check = (item:OutboxRow, grant:Grant, tx?:TenantTransaction)=>Promise<boolean>;
type Transact = <T>(org:string, work:(tx:TenantTransaction)=>Promise<T>)=>Promise<T>;

// No transaction remains open across the webhook. Recheck the same lease, live IO wait,
// channel owner and destination in the transaction that would resume the Flow.
export function createAgentAuthorityCheck(transact:Transact):Check {
  return async (item,g,tx) => {
    async function verify(db:TenantTransaction) {
      await lockAttendanceChannelRead(db,g.organizationId,g.channelId);
      const execution=await db.query(`SELECT 1 FROM automation_executions e
        JOIN automation_bindings b ON b.organization_id=e.organization_id AND b.id=e.binding_id
          AND b.automation_id=e.automation_id AND b.version=e.version AND b.channel_id=e.channel_id
        JOIN automation_outbox o ON o.organization_id=e.organization_id AND o.execution_id=e.id
        JOIN automation_waits w ON w.organization_id=e.organization_id AND w.execution_id=e.id
        WHERE e.organization_id=$1 AND e.id=$2 AND e.channel_id=$3 AND e.conversation_id=$4
          AND e.automation_id=$5 AND e.version=$6 AND e.status='WAITING' AND b.status='ACTIVE'
          AND e.current_node_id=$7 AND w.node_id=$7 AND w.kind='IO' AND w.status='WAITING'
          AND o.node_id=$7 AND o.id=$8 AND o.kind='IO_HTTP' AND o.attempts=1
          AND o.lease_token=$9 AND o.status='UNKNOWN' AND o.lease_expires_at>clock_timestamp()
        FOR NO KEY UPDATE OF e`,
        [g.organizationId,item.executionId,g.channelId,g.conversationId,g.automationId,g.version,g.nodeId,item.id,item.leaseToken]);
      if(execution.rowCount!==1)return false;
      const credential=await db.query(`SELECT 1 FROM automation_credentials WHERE organization_id=$1
        AND id=$2 AND type='BEARER' AND revision=$3 AND status='ACTIVE' FOR SHARE`,
        [g.organizationId,g.credentialId,g.credentialRevision]);
      if(credential.rowCount!==1)return false;
      const scope=await resolveAttendanceScope(db,g.organizationId,g.channelId);
      if(!scope || scope.accountId!==g.accountId || scope.inboxId!==g.inboxId ||
        scope.integrationId!==g.integrationId || scope.destinationRevision!==g.destinationRevision)return false;
      return runtimeAuthorityAllows(db,{organizationId:g.organizationId,channelId:g.channelId,
        conversationId:g.conversationId,automationId:g.automationId,version:g.version,executionId:item.executionId});
    }
    return tx ? verify(tx) : transact(g.organizationId,verify);
  };
}

// PostgreSQL treats upper-case, braces and optional UUID separators as equivalent.
const keyOf=(id:unknown)=>typeof id==='string'?id.replace(/[{}-]/g,'').toLowerCase():'';
function readGrants(raw:string|undefined){
  let grants:Grant[];
  try {
    grants=raw===undefined?[]:z.array(grantSchema).max(128).parse(JSON.parse(raw));
    if(new Set(grants.map(g=>keyOf(g.credentialId))).size!==grants.length)throw new Error();
  }catch{throw new Error('AUTOMATION_AGENT_POLICY_INVALID');}
  return grants;
}

// A portable draft carries no authorization. A referenced subflow must not
// inherit permission from a different root or reuse a lab credential.
export function assertAgentLabScope(org:string,snapshot:SubflowSnapshot,version:number,channelId?:string){
  const raw=process.env.FLOW_N8N_AGENT_LAB_JSON;
  let grants:Grant[]|undefined;
  for(const flow of snapshot.versions)for(const node of flow.graph.nodes){
    if(node.type!=='http')continue;
    const agent=node.data.requestProfile==='N8N_AGENT_HML';
    if(!agent&&!raw)continue;
    grants??=readGrants(raw);
    const grant=grants.find(g=>keyOf(g.credentialId)===keyOf(node.data.credentialId));
    if(!grant&&!agent)continue;
    if(!agent||!grant||flow.automationId!==snapshot.root.automationId||
      grant.organizationId!==org||grant.automationId!==flow.automationId||grant.version!==version||grant.credentialId!==node.data.credentialId||
      grant.nodeId!==node.id||grant.url!==node.data.url||grant.credentialRevision!==node.data.credentialRevision||
      (channelId!==undefined&&grant.channelId!==channelId))
      throw new AutomationError('AUTOMATION_AGENT_LAB_REQUIRED',409,[{
        nodeId:node.id,field:'data.requestProfile',code:'AUTOMATION_AGENT_LAB_REQUIRED',
        message:'O agente exige uma autorização de laboratório para este fluxo, versão, bloco e canal.',
      }]);
  }
}

export function createN8nAgentGuard(raw:string|undefined,check:Check) {
  const grants=readGrants(raw);
  const reserved=new Set(grants.map(g=>keyOf(g.credentialId)));
  return {
    reserved:(id:unknown)=>reserved.size>0&&reserved.has(keyOf(id)),
    async prepare(item:OutboxRow,config:HttpQueryNodeConfig,body:unknown) {
      const g=grants.find(entry=>entry.credentialId===config.credentialId);
      if(!g || config.httpConfigVersion!==2 || config.requestProfile!=='N8N_AGENT_HML' ||
        item.kind!=='IO_HTTP'||item.attempts!==1 || !z.uuid().safeParse(item.id).success ||
        g.organizationId!==item.organizationId || g.channelId!==item.channelId ||
        g.conversationId!==item.conversationId || g.nodeId!==item.nodeId ||
        g.credentialRevision!==config.credentialRevision || g.url!==config.url || !await check(item,g))return null;
      const scope={authenticated:true,owner:'BOT' as const,organizationId:g.organizationId,
        conversationId:g.conversationId,messageId:item.id,inboxId:String(g.inboxId),
        workflowId:g.workflowId,profileId:g.profileId,botId:g.automationId,queueId:g.integrationId};
      const context:JadeResponseContext={scope,tenantId:g.tenantId,groups:g.groups,
        routes:g.routes.map(r=>({...scope,...r,contextProfileId:g.profileId}))};
      return {
        event:{event_type:'MESSAGE',tenant_id:g.tenantId,conversation_id:scope.conversationId,
          message_id:item.id,mensagem:(body as {texto:string}).texto,origem:'BROKER',canal:'WHATSAPP',
          source_type:'TEXT',human_active:false,environment:'HML'},
        review:(receipt:unknown)=>normalizeJadeResponse(context,receipt),
        commit:async (tx:TenantTransaction)=>{
          if(!await check(item,g,tx))throw new AutomationError('AUTOMATION_AGENT_AUTHORITY_CHANGED',409);
        },
      };
    },
  };
}
export type N8nAgentGuard = ReturnType<typeof createN8nAgentGuard>;
