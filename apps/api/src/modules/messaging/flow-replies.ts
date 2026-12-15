import {readFlowReply,type WhatsAppFlowResponse} from "@jrc/contracts"
import type {TenantTransaction} from "../../db/tenant-transaction.js"

type Scope={organizationId:string;channelId:string;sender:string}
type Pending=Scope&{waitId:string;nodeId:string;field:string;token:string;deadlineAt:number}
export type FlowReceiver=(tx:TenantTransaction,scope:Scope,messageId:string,interactive:unknown)=>Promise<void>
type Options={
 lockCurrent:(tx:TenantTransaction,scope:Scope)=>Promise<Pending|null>
 // Must atomically compare and close the locked wait and deduplicate the provider receipt.
 consumeOnce:(tx:TenantTransaction,result:Scope&{messageId:string;event:WhatsAppFlowResponse})=>Promise<void>
 now?:()=>number
}
// Opt-in port. Only call after webhook authentication and asset binding verification.
export function createMetaFlowReceiver(options:Options):FlowReceiver{
 return async(tx,scope,messageId,interactive)=>{
  const pending=await options.lockCurrent(tx,scope)
  if(!pending||pending.organizationId!==scope.organizationId||pending.sender!==scope.sender||pending.channelId!==scope.channelId)return
  if(!Number.isFinite(pending.deadlineAt)||(options.now??Date.now)()>=pending.deadlineAt)return
  const answer=readFlowReply(interactive,pending.token,pending.field)
  if(answer===null)return
  await options.consumeOnce(tx,{...scope,messageId,event:{type:"FLOW_REPLY",nodeId:pending.nodeId,waitId:pending.waitId,fields:{[pending.field]:answer}}})
 }
}
