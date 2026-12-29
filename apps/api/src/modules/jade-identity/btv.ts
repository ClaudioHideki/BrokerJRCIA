import {HttpAllowedOriginSchema,parseInputCapture} from '@jrc/contracts';
import {z} from 'zod';
import type {JadeErpMatch} from './contracts.js';
import {createJadeErpHttp,type JadeErpHttpOptions} from './erp.js';
import type {JadeOperation,JadeOperationReply} from './operations.js';

const field=z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/).refine(name=>!Object.hasOwn(Object.prototype,name));
/** Operator-approved fields, scoped to the credential owner. Never configured by the model or a flow input. */
export const BtvConfigSchema=z.strictObject({
  organizationId:z.uuid(),origin:HttpAllowedOriginSchema,credentialId:z.uuid(),credentialRevision:z.int().positive(),
  mode:z.enum(['READ_ONLY','EXECUTE']).default('READ_ONLY'),documentOrigin:HttpAllowedOriginSchema.optional(),
  documentField:field.optional(),phoneField:field.optional(),billingField:field.optional(),
}).refine(config=>{
  const fields=[config.documentField,config.phoneField,config.billingField].filter(Boolean);
  return fields.length===new Set(fields).size&&(config.mode!=='EXECUTE'||!!config.documentOrigin);
});
export type BtvConfig=z.infer<typeof BtvConfigSchema>;
interface Source {organizationId:string;transport:JadeErpHttpOptions}
export interface BtvContext extends Source {
  customerRef:string;
  idempotencyKey?:string;
  authorize?:()=>Promise<boolean>;
  saveDocument?:(url:string)=>Promise<string|null>;
}
type Row=Record<string,unknown>;
type Dispatch=()=>Promise<JadeOperationReply|null>;
const clientKeys=['codcliente','cod_cliente','cli_clientes_codcliente','CODCLIENTE','cliente_codigo','codigo_cliente'];
const chargeKeys=['codcobranca','cod_cobranca','cobranca_codigo','codigo_cobranca'];
const linkKeys=['link','url','boleto_url','url_boleto','boletoUrl','segunda_via_url','segundaViaUrl',
  'pdf_url','url_pdf','download_url','link_boleto','linkPdf'];
const isRow=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value);
const has=(row:Row,keys:string[])=>keys.some(key=>Object.hasOwn(row,key));
function id(value:unknown){
  if(typeof value!=='number'&&typeof value!=='string')return null;
  return /^[1-9]\d{0,14}$/.test(String(value))?String(value):null;
}
function readId(row:Row,keys:string[]){
  const values=keys.filter(k=>Object.hasOwn(row,k)).map(k=>id(row[k]));
  return new Set(values).size===1?values[0]??null:null;
}
function companyDocument(value:unknown){
  if(typeof value!=='string'||value.length>24)return null;
  const result=parseInputCapture('cnpj',value);
  return result.valid?String(result.value):null;
}
const isDocumentKey=(value:string)=>!!companyDocument(value)||parseInputCapture('cpf',value).valid;
function registeredPhone(value:unknown){
  if(typeof value!=='string'||value.length>32||!/^\+?[\d(). -]+$/.test(value))return null;
  const digits=value.replace(/\D/g,'');
  if(value.startsWith('+'))return /^[1-9]\d{7,14}$/.test(digits)?digits:null;
  if(!value.startsWith('+')&&/^\d{10,11}$/.test(digits))return '55'+digits;
  return /^[1-9]\d{7,14}$/.test(digits)?digits:null;
}
function failed(row:Row){
  return row.status===0||row.status==='0'||row.status===false||row.success===false||row.ok===false
    ||!!row.error||!!row.erro||['error','erro','failed','falha'].includes(String(row.status).toLowerCase());
}
function fullPage(row:Row,expected:Set<number>){
  for(const info of [row,row.pagination,row.meta]){
    if(!isRow(info))continue;
    if(info.next||info.next_page||info.has_more||info.hasMore||Number(info.page)>1||Number(info.total_pages)>1)return false;
    if(info.total!=null)expected.add(Number(info.total));
  }
  return true;
}
/** Only known BTV envelopes. Multiple collections, partial results and invalid rows cannot prove ownership. */
function records(body:unknown,kind:'client'|'charge'):Row[]|null{
  const names=kind==='client'?['data','clientes','cliente','items','results']:['data','cobrancas'];
  const expected=new Set<number>();
  const complete=(length:number)=>!expected.size||expected.size===1&&expected.has(length);
  let current=body;
  for(let depth=0;depth<=3;depth++){
    if(Array.isArray(current)){
      if(!complete(current.length)||current.length>(kind==='client'?1:100)||!current.every(isRow)||current.some(failed))return null;
      return current;
    }
    if(!isRow(current)||failed(current))return null;
    const record=current;
    const wrappers=names.filter(key=>Object.hasOwn(record,key));
    if(!wrappers.length)return complete(1)?[current]:null;
    if(wrappers.length!==1||has(current,clientKeys)||has(current,chargeKeys)||!fullPage(current,expected))return null;
    current=current[wrappers[0]!];
  }
  return null;
}
function oneClient(body:unknown){
  const rows=records(body,'client');
  return rows?.length===1?rows[0]??null:null;
}
function charges(body:unknown,customerRef:string){
  const rows=records(body,'charge');
  if(!rows)return null;
  const refs=new Set<string>();
  for(const row of rows){
    const chargeRef=readId(row,chargeKeys);
    if(!chargeRef||refs.has(chargeRef)||readId(row,clientKeys)!==customerRef)return null;
    const yes=(value:unknown)=>/^(true|1|s|sim)$/i.test(String(value).trim());
    if([row.status,row.situacao].some(state=>/pag[ao]|quitad[ao]|cancelad[ao]|baixad[ao]|liquidad[ao]|closed|paid/i.test(String(state)))
      ||(row.aberta!=null&&!yes(row.aberta))||[row.pago,row.paga,row.quitada,row.cancelada].some(yes))return null;
    refs.add(chargeRef);
  }
  return [...refs];
}
function documentLink(body:unknown,origin:string,customerRef:string,chargeRef:string){
  const links=new Set<string>();
  let count=0;
  function inspect(current:unknown,depth:number):boolean{
    if(depth>4||++count>32)return false;
    if(Array.isArray(current))return current.length===1&&inspect(current[0],depth+1);
    if(!isRow(current)||failed(current)
      ||(has(current,clientKeys)&&readId(current,clientKeys)!==customerRef)
      ||(has(current,chargeKeys)&&readId(current,chargeKeys)!==chargeRef))return false;
    for(const [key,value] of Object.entries(current)){
      if(value==null||value==='')continue;
      if(linkKeys.includes(key)||key==='data'&&typeof value==='string'){
        if(typeof value!=='string')return false;
        links.add(value);
      }else if(typeof value==='object'&&!inspect(value,depth+1))return false;
    }
    return true;
  }
  if(typeof body==='string')links.add(body);
  else if(!inspect(body,0))return null;
  const [link]=links;
  if(links.size!==1||!link||link.length>4096||!link.startsWith(origin+'/')||/[\s\\#\u0000-\u001f\u007f]/.test(link))return null;
  const url=new URL(link);
  if(url.origin!==origin||url.username||url.password||url.pathname==='/'||
    [...url.searchParams.keys()].some(key=>/pix|linha.?digitavel|codigo.?barras|redirect|^url$/i.test(key)))return null;
  return url.href;
}
function serverProfile(config:BtvConfig,path:string){
  const {organizationId,credentialId,credentialRevision}=config;
  return {provider:'BTV' as const,organizationId,credentialId,credentialRevision,url:config.origin+path,maxResponseBytes:262144};
}
function read<T>(config:BtvConfig,source:Source,path:'/cliente'|'/cobrancas',query:Record<string,string>,decode:(body:unknown)=>T|null){
  return createJadeErpHttp(source.transport)(source.organizationId,{
    ...serverProfile(config,path),method:'GET',query:()=>query,encode:()=>({}),decode,
  },undefined);
}

/** The provider contract has no lookup by phone. Use only after a protected identity challenge. */
export async function verifyBtvDocument(raw:unknown,context:Source&{sender:string},input:string):Promise<JadeErpMatch|null>{
  try{
    const parsed=BtvConfigSchema.safeParse(raw);
    const document=companyDocument(input);
    const {organizationId,sender}=context;
    if(!parsed.success||parsed.data.organizationId!==organizationId||!document||!/^[1-9]\d{7,14}$/.test(sender))return null;
    const {documentField,phoneField,billingField}=parsed.data;
    if(!documentField)return null;
    const get=await read(parsed.data,context,'/cliente',{cpfcnpj:document},oneClient);
    const row=await get?.();
    if(!row||companyDocument(row[documentField])!==document)return null;
    const customerRef=readId(row,clientKeys);
    if(!customerRef||customerRef===sender||isDocumentKey(customerRef))return null;
    const recognizedContact=!!phoneField&&registeredPhone(row[phoneField])===sender;
    return {organizationId,customerRef,sender,document,recognizedContact,billingAuthorized:!!billingField&&row[billingField]===true};
  }catch{return null}
}

async function prepareRead(config:BtvConfig,context:BtvContext,finance:boolean):Promise<Dispatch|null>{
  const {organizationId,customerRef}=context;
  const {billingField}=config;
  if(finance&&!billingField)return null;
  const get=await read(config,context,'/cliente',{codcliente:customerRef},oneClient);
  if(!get)return null;
  return async()=>{
    try{
      const row=await get();
      if(!row||readId(row,clientKeys)!==customerRef)return null;
      if(!finance)return {organizationId,customerRef};
      if(!billingField||row[billingField]!==true)return null;
      const list=await read(config,context,'/cobrancas',{codcliente:customerRef,abertas:'1'},body=>charges(body,customerRef));
      const chargeRefs=await list?.();
      return chargeRefs?{organizationId,customerRef,billingAuthorized:true,chargeRefs}:null;
    }catch{return null}
  };
}

/** Reserve the durable receipt in createJadeOperations before invoking the one-shot POST. */
export async function prepareBtv(raw:unknown,context:BtvContext,operation:JadeOperation):Promise<Dispatch|null>{
  try{
    const parsed=BtvConfigSchema.safeParse(raw);
    const {organizationId,customerRef,idempotencyKey,authorize,saveDocument}=context;
    if(!parsed.success||parsed.data.organizationId!==organizationId||id(customerRef)!==customerRef||isDocumentKey(customerRef))return null;
    const config=parsed.data;
    if(operation.kind==='BTV_FIND_CLIENT')return await prepareRead(config,context,false);
    if(operation.kind==='BTV_GET_CLIENT_CONTEXT')return await prepareRead(config,context,true);
    const {documentOrigin}=config;
    if(operation.kind!=='BTV_SECOND_COPY'||config.mode!=='EXECUTE'||!documentOrigin||!authorize||!saveDocument
      ||!idempotencyKey||!/^[a-f0-9]{64}$/.test(idempotencyKey)||!z.uuid().safeParse(operation.confirmationId).success
      ||id(operation.chargeRef)!==operation.chargeRef)return null;
    const {chargeRef}=operation;
    const check=await prepareRead(config,context,true);
    const owned=await check?.();
    if(!owned?.chargeRefs?.includes(chargeRef))return null;
    const post=await createJadeErpHttp(context.transport)(organizationId,{
      ...serverProfile(config,'/cobranca/segundaVia'),method:'POST',
      encode:()=>({codcliente:Number(customerRef),codcobranca:Number(chargeRef)}),
      decode:body=>documentLink(body,documentOrigin,customerRef,chargeRef),
    },undefined,idempotencyKey);
    if(!post)return null;
    let used=false;
    return async()=>{
      if(used)return null;
      used=true;
      try{
        if(!await authorize())return null;
        const url=await post();
        if(!url||!await authorize())return null;
        const reference=await saveDocument(url);
        if(!reference||!/^[A-Za-z0-9][A-Za-z0-9_-]{42}$/.test(reference)
          ||Buffer.from(reference,'base64url').toString('base64url')!==reference)return null;
        return {organizationId,customerRef,chargeRef,confirmed:true,reference};
      }catch{return null}
    };
  }catch{return null}
}
