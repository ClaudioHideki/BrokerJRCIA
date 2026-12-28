import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {TenantTransaction} from '../../db/tenant-transaction.js';

const digits=/^[1-9]\d{7,14}$/;
const text=(v:unknown):string|undefined=>typeof v==='string'&&!!v.trim()&&!v.includes('\0')&&
  Buffer.from(v).toString()===v&&v.length<=4096?v:undefined;
const row=z.record(z.string(),z.unknown());
const obj=(x:unknown):Record<string,unknown>=>row.safeParse(x).data??{};
const list=(x:unknown):unknown[]=>Array.isArray(x)&&x.length<=100?x:[];
export const digest=(x:string)=>createHash('sha256').update(x).digest('hex');
const id=(x:unknown)=>typeof x==='string'&&/^[!-~]{1,256}$/.test(x)?x:undefined;
function time(x:unknown){
 if(typeof x!=='string'||!/^[1-9]\d{0,11}$/.test(x))return;
 const ms=Number(x)*1000;
 if(ms<=Date.now()+300000)return new Date(ms);
}
function address(phone:unknown,bsuid:unknown,scope:string){
 if(typeof phone==='string'&&digits.test(phone))return phone;
 if(phone!==undefined&&phone!==null)return;
 if(typeof bsuid==='string'&&/^[A-Za-z0-9._:-]{6,200}$/.test(bsuid))
  return 'bsuid_'+digest(scope+'\0'+bsuid);
}
const labels:Record<string,string>={audio:'Áudio',image:'Imagem',video:'Vídeo',document:'Documento',sticker:'Figurinha',
 contacts:'Contatos',location:'Localização',reaction:'Reação',order:'Pedido'};
function body(m:Record<string,unknown>):string|undefined{
 const type=String(m.type),v=obj(m[type]);
 if(type==='text')return text(v.body);
 if(type==='button')return text(v.text);
 if(type==='interactive'){
  if(v.type==='nfm_reply')return '[Formulário recebido]';
  if(v.type==='list_reply'||v.type==='button_reply')return text(obj(v[v.type]).title);
  return text(obj(v.body).text)??(v.type==='flow'?'[Formulário enviado]':undefined);
 }
 if(type==='template'){
  const name=text(v.name);
  if(name&&/^[a-zA-Z0-9_]{1,512}$/.test(name))return '[Modelo] '+name;
 }
 if(Object.hasOwn(labels,type)&&m[type]!==undefined){
  const name=type==='document'?text(v.filename)?.replace(/[\r\n\\/]/g,' ').slice(0,160):undefined;
  const caption=text(type==='reaction'?v.emoji:v.caption);
  return ['['+labels[type]+']',name,caption].filter(Boolean).join(' ').slice(0,4096);
 }
}
type Copy={id:string;from:string;occurredAt:Date;text:string};
export type Delivery='SENT'|'DELIVERED'|'READ';
export function observations(raw:unknown,scope:string,only?:string){
 const v=obj(raw),incoming:Copy[]=[],echoes:Copy[]=[],receipts:{id:string;state:Delivery}[]=[];
 for(const outgoing of [false,true]){
  for(const item of list(outgoing?v.message_echoes:v.messages)){
   const outer=obj(item),m=outgoing?obj(outer.message):outer;
   const key=id(outer.id),occurredAt=time(outer.timestamp),content=body(m);
   const from=outgoing?address(m.to,m.recipient,scope):address(m.from,m.from_user_id,scope);
   if(!from||!key||!occurredAt||!content||(only&&only!==from))continue;
   (outgoing?echoes:incoming).push({id:key,from,text:content,occurredAt});
  }
 }
 for(const item of list(v.statuses)){
  const r=obj(item),key=id(r.id);
  if(!key||!time(r.timestamp)||(only&&r.recipient_id!==only))continue;
  if(r.status==='sent'||r.status==='delivered'||r.status==='read')
   receipts.push({id:key,state:r.status.toUpperCase() as Delivery});
 }
 return {incoming,echoes,receipts};
}

const asset=z.string().regex(/^[1-9]\d{4,63}$/);
const part=z.string().regex(/^[1-9]\d{0,14}$/);
export function target(value?:string){
 if(!value)return;
 const t=z.tuple([z.uuid(),z.uuid(),z.uuid(),part,part,asset,asset]).safeParse(value.split('/'));
 if(!t.success)throw Error('INVALID_META_STANDBY_TARGET');
 return t.data;
}
type Config=Record<string,string|undefined>;
export function observerFilter(env:Config){
 const targets=[target(env.META_OBSERVER_GUARD),target(env.META_STANDBY_TARGET)];
 return (waba:string,value:unknown)=>targets.some(t=>t&&t[5]===waba&&obj(obj(value).metadata).phone_number_id===t[6]);
}
export function observerChannel(org:string,channel:string,env:Config=process.env){
 return [env.META_OBSERVER_GUARD,env.META_STANDBY_TARGET].some(v=>{
  const t=target(v);return t?.[0]===org&&t[1]===channel;
 });
}
export function parseControl(raw:unknown,phone:string,scope:string){
 const m=obj(raw),sender=obj(m.sender),kind=m.type;
 if(m.messaging_product!=='whatsapp'||obj(m.recipient).phone_number_id!==phone||
     (kind!=='control_taken'&&kind!=='control_passed'))return;
 const attrs=obj(m[kind]),role=attrs.new_owner_role,previous=attrs.previous_owner_role;
 const valid=(v:unknown)=>typeof v==='string'&&/^[a-z_]{1,64}$/.test(v);
 const at=time(m.timestamp),from=address(sender.phone_number,sender.user_id,scope);
 if(!valid(role)||!valid(previous)||!at||!from)return;
 return {kind,at,from,role:String(role),previous:String(previous)};
}
export function controlKey(who:string){return 'meta:ownership:'+digest(who)+':';}
export async function canDispatch(tx:TenantTransaction,org:string,channel:string,conversation:string,env:Config=process.env){
 if(observerChannel(org,channel,env))return false;
 const active=target(env.META_HANDOVER_TARGET);
 if(!active||active[0]!==org||active[1]!==channel)return true;
 const contact=(await tx.query<{external_id:string}>(`SELECT c.external_id FROM messaging_conversations v JOIN messaging_contacts c ON c.organization_id=v.organization_id AND c.id=v.contact_id JOIN messaging_channels ch ON ch.organization_id=v.organization_id AND ch.id=v.channel_id WHERE v.organization_id=$1 AND v.channel_id=$2 AND v.id=$3 AND ch.waba_id=$4 AND ch.phone_number_id=$5`,
 [org,channel,conversation,active[5],active[6]])).rows[0];
 if(!contact)return false;
 const prefix=controlKey(contact.external_id);
 const last=await tx.query<{event_key:string}>('SELECT event_key FROM messaging_inbox_events WHERE organization_id=$1 AND channel_id=$2 AND event_key LIKE $3 ORDER BY event_key DESC LIMIT 1',[org,channel,prefix+'%']);
 return last.rows[0]?.event_key.includes(':control_passed:')===true;
}
