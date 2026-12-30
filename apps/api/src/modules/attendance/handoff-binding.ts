import { AutomationGraphV1Schema, AutomationHandoffConfigSchema, type AutomationGraphV1 } from '@jrc/contracts';
import type { TenantTransaction } from '../../db/tenant-transaction.js';
import { readChatwootAccount } from '../integrations/chatwoot-context.js';
import { resolveAttendanceScope } from './repository.js';
import { AttendanceError } from './types.js';
import { assertLocalHumanTarget } from './local-directory.js';
import {boxTemplateRoutes} from '@jrc/contracts';
import {postgresBoxProfileStore} from '../automations/box-routing-service.js';
import {AutomationError} from '../automations/errors.js';
import {assertJadeScope} from '../automations/jade-native-runtime.js';
import type {PublishedAutomation} from '../automations/types.js';

/** Common local admission for every native owner path. Remote policy/target
 * readiness belongs to asynchronous publication and, decisively, dispatch. */
export async function assertHandoffBinding(tx:TenantTransaction,org:string,channelId:string,automationId:string,version:number){
  const seen=new Map<string,PublishedAutomation>();let mediaTransportChecked=false;
  const visit=async(id:string,v:number):Promise<PublishedAutomation>=>{
    const key=`${id}:${v}`,existing=seen.get(key);if(existing)return existing;
    const row=(await tx.query<{graph:AutomationGraphV1}>('SELECT graph FROM automation_versions WHERE organization_id=$1 AND automation_id=$2 AND version=$3',[org,id,v])).rows[0];
    if(!row)throw new AttendanceError('AUTOMATION_VERSION_NOT_FOUND',404);
    const parsed=AutomationGraphV1Schema.safeParse(row.graph);if(!parsed.success)throw new AttendanceError('AUTOMATION_PUBLISHED_GRAPH_INVALID',409);
    const published={automationId:id,version:v,graph:parsed.data};
    seen.set(key,published);
    const graph=parsed.data,reachable=new Set<string>(),walk=(nodeId:string)=>{if(reachable.has(nodeId))return;reachable.add(nodeId);for(const edge of graph.edges.filter(e=>e.source===nodeId))walk(edge.target);};
    if(boxTemplateRoutes(graph).length){
      const store=postgresBoxProfileStore(),profile=await store.read(tx,org,automationId,version,channelId,'ACTIVE');
      if(!profile)throw new AttendanceError('FLOW_BOX_PROFILE_REQUIRED',409);
      await store.assertScope(tx,org,channelId,profile.snapshot);
    }
    for(const node of graph.nodes.filter(n=>n.type==='start'))walk(node.id);
    for(const node of graph.nodes.filter(n=>reachable.has(n.id))){
      if(node.type==='input'&&node.data.inputConfigVersion===3&&!mediaTransportChecked){
        const channel=(await tx.query<{transport:string}>('SELECT transport FROM messaging_channels WHERE organization_id=$1 AND id=$2',[org,channelId])).rows[0];
        if(!channel||!['BROKER_TRANSPORT','CENTRAL_TRANSPORT'].includes(channel.transport))throw new AttendanceError('AUTOMATION_INPUT_MEDIA_TRANSPORT_UNSUPPORTED',409);
        mediaTransportChecked=true;
      }
      if(node.type==='handoff'){
        if(node.data.handoffVersion===3)continue;
        const configured=AutomationHandoffConfigSchema.safeParse(node.data);
        if(!configured.success)throw new AttendanceError('ATTENDANCE_HANDOFF_DESTINATION_REQUIRED',409);
        if(configured.data.handoffVersion===2){
          if(configured.data.destination.organizationId!==org||configured.data.destination.channelId!==channelId)throw new AttendanceError('ATTENDANCE_HANDOFF_CONTEXT_CHANGED',409);
          await assertLocalHumanTarget(tx,org,channelId,configured.data.target);continue;
        }
        const scope=await resolveAttendanceScope(tx,org,channelId),account=await readChatwootAccount(tx,org),d=configured.data.destination;
        if(!scope||!account||scope.integrationId!==d.integrationId||scope.destinationRevision!==d.destinationRevision||scope.accountId!==d.accountId||scope.inboxId!==d.inboxId||account.credential_version!==d.credentialRevision)
          throw new AttendanceError('ATTENDANCE_HANDOFF_CONTEXT_CHANGED',409);
      }
      if(node.type==='subflow')await visit(String(node.data.automationId),Number(node.data.version));
    }
    return published;
  };
  const root=await visit(automationId,version);
  try{
    assertJadeScope(org,{root,versions:[...seen.values()]},version,channelId);
  }catch(error){
    if(error instanceof AutomationError&&error.code==='JADE_NATIVE_SCOPE_REQUIRED')throw new AttendanceError(error.code,409);
    throw error;
  }
}
