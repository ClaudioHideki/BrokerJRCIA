import {createHash} from 'node:crypto';
import {HttpAllowedOriginSchema} from '@jrc/contracts';
import {z} from 'zod';
import {createJadeErpHttp,isKsysHost,ksysHelpdeskBase,type JadeErpHttpOptions} from './erp.js';
import type {JadeOperation,JadeOperationReply} from './operations.js';

const code=z.number().int().positive();
const key=z.string().regex(/^[1-9]\d{0,14}$/);
const baseUrl=z.url().max(1800).refine(value=>{
  try{
    const url=new URL(value);
    return HttpAllowedOriginSchema.safeParse(url.origin).success&&!url.username&&!url.password
      && !/[?#{}\\]/.test(value)&&url.href===value&&/^\/(?:[A-Za-z0-9_-]+\/)*php-helpdesk\/?$/.test(url.pathname);
  }catch{return false}
});
export const KsysConfigSchema=z.strictObject({
  organizationId:z.uuid(),baseUrl,credentialId:z.uuid(),credentialRevision:code,
  authMode:z.literal('CUSTOM_AUTH').optional(),
  bemteviCredentialId:z.uuid().optional(),bemteviCredentialRevision:code.optional(),
  clientPages:z.record(key,code.max(20)).optional(),targetCompanyId:code.optional(),
  writeEnabled:z.boolean().default(false),requesterId:code.optional(),typeId:code.optional(),
  itemId:code.optional(),serviceId:code.optional(),priorityId:code.optional(),statusId:code.optional(),
}).refine(config=>{
  const {bemteviCredentialId:id,bemteviCredentialRevision:revision}=config;
  let url:URL;
  try{url=new URL(config.baseUrl);}catch{return false;}
  if(!isKsysHost(url))return config.authMode===undefined&&id===undefined&&revision===undefined;
  if(config.baseUrl.replace(/\/$/,'')!==ksysHelpdeskBase)return false;
  if(config.authMode==='CUSTOM_AUTH')return id===undefined&&revision===undefined;
  return !!id&&revision!==undefined&&id.toLowerCase()!==config.credentialId.toLowerCase();
},'Confira a origem do KSYS e use uma credencial Custom Auth ou duas credenciais Bearer independentes.');
export type KsysConfig=z.infer<typeof KsysConfigSchema>;
export interface KsysContext{
  organizationId:string;
  /** The authenticated bridge must resolve this to a KSYS company code, never a name or document. */
  customerRef:string;
  transport:JadeErpHttpOptions;
  idempotencyKey?:string;
  authorize?:()=>Promise<boolean>;
}

const positive=z.union([code,key.transform(Number)]);
const status=z.union([z.number().int().nonnegative(),z.string().regex(/^\d{1,10}$/).transform(Number)]);
const response=z.object({status:z.union([z.literal(1),z.literal('1')]),data:z.unknown().optional()});
const clientPage=z.object({page:positive,clientes:z.array(z.object({COD_EMPRESA:positive})).max(200)});
const ticketSchema=z.object({
  COD_SOLICITACAO:positive,COD_EMPRESA:positive,COD_STATUS:status,
  NOM_ASSUNTO:z.string(),DES_SOLICITACAO:z.string().nullish(),DES_DESCRICAO:z.string().nullish(),
  COD_EMPRESA_ORIGEM:positive.nullish(),COD_EMPRESA_CLIENTE:positive.nullish(),
  DAT_ENCERRAMENTO:z.string().nullish(),COD_USUARIO:positive.nullish(),COD_GRUPO:status.nullish(),
  COD_ANALISTA:status.nullish(),DAT_VENCIMENTO_ATENDIMENTO:z.string().nullish(),
  distribuicao:z.array(z.object({COD_GRUPO:status.nullish(),COD_ANALISTA:status.nullish(),
    cod_grupo:status.nullish(),cod_analista:status.nullish()})).nullish(),
});
type Ticket=z.infer<typeof ticketSchema>;
const ticketList=z.array(ticketSchema).max(200);
const ticketPage=z.object({page:positive,totalPages:status,total:status.optional(),tickets:ticketList});

function clean(input:string){
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/<br\s*\/?>|\\r\\n|\\n/gi,'\n').replace(/<[^>]*>|&nbsp;/gi,' ')
    .replace(/&amp;/gi,'&').replace(/&quot;|&#34;/gi,'"').replace(/&#39;|&apos;/gi,"'")
    .replace(/[ \t]+/g,' ').trim();
}
const stop=new Set(['das','dos','para','com','uma','meu','minha','esta','nao']);
function words(value:string){
  return new Set(clean(value).replace(/^ *(?:cod_empresa_(?:origem|cliente)|jrc_ref|cnpj cliente|conversation id):.*$/gm,' ')
    .replace(/ - empresa-\d+\b/g,' ').split(/[^a-z0-9]+/).filter(word=>word.length>2&&!stop.has(word)));
}
function similar(a:Set<string>,b:Set<string>){
  if(!a.size||!b.size)return false;
  let count=0;
  for(const token of a)if(b.has(token))count++;
  return count/Math.max(a.size,b.size)>=0.35;
}
function isOpen(ticket:Ticket){
  const end=ticket.DAT_ENCERRAMENTO?.trim();
  return (!end||end==='0000-00-00 00:00:00')&&![5,6,7,8].includes(ticket.COD_STATUS);
}
function description(ticket:Ticket){return clean(ticket.DES_SOLICITACAO??ticket.DES_DESCRICAO??'')}

/** A shared operator account needs an explicit origin. Ambiguous evidence cannot authorize a write. */
function origin(ticket:Ticket,direct:boolean):number|null{
  const values=new Set<number>();
  for(const n of [ticket.COD_EMPRESA_ORIGEM,ticket.COD_EMPRESA_CLIENTE])if(n)values.add(n);
  const suffix=clean(ticket.NOM_ASSUNTO).match(/ - empresa-(\d+)$/);
  if(suffix)values.add(Number(suffix[1]));
  for(const marker of description(ticket).matchAll(/^ *cod_empresa_(?:origem|cliente): *(\d+) *\r?$/gm))values.add(Number(marker[1]));
  if(values.size>1)return null;
  return values.values().next().value??(direct?ticket.COD_EMPRESA:null);
}

const reserved=/(?:cod_empresa_(?:origem|cliente)|jrc_ref|conversation id|cnpj cliente) *:|empresa-\d+/i;
const issue=z.string().trim().min(1).max(180).refine(v=>!reserved.test(clean(v))&&!/[\r\n]/.test(v));
const allowed=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('KSYS_FIND_CLIENT')}),
  z.strictObject({kind:z.literal('KSYS_CHECK_TICKET_DUPLICATE'),subject:issue}),
  z.strictObject({kind:z.literal('KSYS_CREATE_TICKET'),subject:issue,confirmationId:z.uuid(),
    description:z.string().trim().min(1).max(2500).refine(v=>!reserved.test(clean(v)))}),
]);
function confirmedRouting(ticket:Ticket){
  const routed=ticket.COD_GRUPO||ticket.COD_ANALISTA||ticket.distribuicao?.some(
    d=>!!(d.COD_GRUPO||d.COD_ANALISTA||d.cod_grupo||d.cod_analista));
  const due=ticket.DAT_VENCIMENTO_ATENDIMENTO?.trim();
  return !!routed&&!!due&&!due.startsWith('0000-00-00')&&Number.isFinite(Date.parse(due));
}

/** The caller reserves the durable business intent before invoking this one-shot dispatch. */
export async function prepareKsys(raw:unknown,context:KsysContext,operation:JadeOperation)
  :Promise<null|(()=>Promise<JadeOperationReply|null>)>{
  const parsed=KsysConfigSchema.safeParse(raw),input=allowed.safeParse(operation);
  if(!parsed.success||!input.success||!key.safeParse(context.customerRef).success)return null;
  const config=parsed.data,op=input.data;
  const {organizationId,customerRef,idempotencyKey,authorize}=context;
  if(config.organizationId!==organizationId)return null;
  const create=op.kind==='KSYS_CREATE_TICKET';
  if(create&&(!config.writeEnabled||!config.requesterId||!config.typeId||!config.itemId||!config.serviceId
    ||!authorize||!idempotencyKey||!/^[a-f0-9]{64}$/.test(idempotencyKey)))return null;
  const sender=Number(customerRef),target=config.targetCompanyId??sender;
  const direct=config.targetCompanyId===undefined;
  const page=config.clientPages?.[customerRef]??1;
  const root=config.baseUrl.replace(/\/$/,'');
  const prepare=createJadeErpHttp(context.transport);
  const credential={provider:'KSYS' as const,organizationId,credentialId:config.credentialId,credentialRevision:config.credentialRevision,
    ...(config.authMode?{authMode:config.authMode}:{}),
    ...(config.bemteviCredentialId&&config.bemteviCredentialRevision?
      {bemteviCredentialId:config.bemteviCredentialId,bemteviCredentialRevision:config.bemteviCredentialRevision}:{})};
  const read=(endpoint:'clientes'|'tickets',query:Record<string,string>)=>prepare(organizationId,{
    ...credential,url:root+'/'+endpoint+'.php',method:'GET',query:()=>query,maxResponseBytes:262144,
    encode:()=>({}),decode:raw=>response.parse(raw).data??raw,
  },{});
  const readTickets=(n:number)=>read('tickets',{cod_empresa:String(target),page:String(n),limit:'200'});
  // Validate the request profile before reservation. Official credentials are rechecked at dispatch.
  const client=await read('clientes',{page:String(page),limit:'200'}).catch(()=>null);
  if(!client)return null;
  let used=false;

  return async()=>{
    if(used)return null;
    used=true;
    try{
      const result={organizationId,customerRef};
      const clients=clientPage.parse(await client());
      if(clients.page!==page||clients.clientes.filter(c=>c.COD_EMPRESA===sender).length!==1)return null;
      if(op.kind==='KSYS_FIND_CLIENT')return result;

      const before=new Set<number>();
      const subject=words(op.subject),full=words(op.subject+' '+(op.kind==='KSYS_CREATE_TICKET'?op.description:''));
      if(!subject.size)return null;
      let pages=1,total:number|undefined;
      const deadline=Date.now()+15000;
      for(let n=1;n<=pages;n++){
        if(Date.now()>=deadline)return null;
        const get=await readTickets(n);
        if(!get)return null;
        const data=ticketPage.parse(await get());
        const bound=Math.max(1,data.totalPages);
        if(data.page!==n||bound>50||(!data.totalPages&&data.tickets.length)||
          (n>1&&(pages!==bound||data.total!==total))||(!data.tickets.length&&bound>1))return null;
        total=data.total;
        pages=bound;
        for(const ticket of data.tickets){
          if(ticket.COD_EMPRESA!==target||before.has(ticket.COD_SOLICITACAO))return null;
          before.add(ticket.COD_SOLICITACAO);
          if(!isOpen(ticket))continue;
          const owner=origin(ticket,direct);
          if(owner!==null&&owner!==sender)continue;
          const duplicate=similar(subject,words(ticket.NOM_ASSUNTO))||
            similar(full,words(ticket.NOM_ASSUNTO+'\n'+description(ticket)));
          if(duplicate){
            if(owner===null||create)return null;
            return {...result,duplicate:true,reference:String(ticket.COD_SOLICITACAO)};
          }
        }
      }
      if(total!==undefined&&before.size!==total)return null;
      if(op.kind==='KSYS_CHECK_TICKET_DUPLICATE')return {...result,duplicate:false};
      if(Date.now()>=deadline||!authorize||!idempotencyKey)return null;

      const suffix=' - EMPRESA-'+customerRef;
      const title=op.subject.slice(0,150-suffix.length).trim()+suffix;
      const marker=createHash('sha256').update(idempotencyKey).digest('hex').slice(0,32);
      const request={solicitacao:{
        COD_EMPRESA:target,COD_USUARIO:config.requesterId,COD_TIPO:config.typeId,COD_ITEM:config.itemId,
        COD_SERVICO:config.serviceId,COD_PRIORIDADE:config.priorityId??1,...(config.statusId?{COD_STATUS:config.statusId}:{}),
        NOM_ASSUNTO:title,DES_DESCRICAO:'COD_EMPRESA_ORIGEM: '+customerRef+'\nJRC_REF: '+marker+'\n'+op.description,
      }};
      const send=await prepare(organizationId,{...credential,url:root+'/criar_solicitacao.php',method:'POST',
        encode:()=>request,decode:value=>{
          const body=response.parse(value);
          return z.object({COD_SOLICITACAO:positive}).parse(body.data??value).COD_SOLICITACAO;
        }},{},idempotencyKey);
      if(!send||await authorize()!==true)return null;
      // A timeout may have committed remotely. Never try the POST again.
      const suggested=await send().catch(()=>null);
      await new Promise<void>(resolve=>setTimeout(resolve,2000));
      const get=await readTickets(1);
      if(!get)return null;
      const observed=z.object({tickets:ticketList}).parse(await get());
      const matches=observed.tickets.filter(ticket=>
        ticket.COD_EMPRESA===target&&!before.has(ticket.COD_SOLICITACAO)&&isOpen(ticket)
        &&origin(ticket,false)===sender&&clean(ticket.NOM_ASSUNTO)===clean(title)
        &&description(ticket).split(/\r?\n/).some(line=>line.trim()==='jrc_ref: '+marker));
      const ticket=matches[0];
      if(matches.length!==1||!ticket||(suggested!==null&&ticket.COD_SOLICITACAO!==suggested)
        ||ticket.COD_USUARIO!==config.requesterId||!confirmedRouting(ticket))return null;
      return {...result,confirmed:true,reference:String(ticket.COD_SOLICITACAO)};
    }catch{return null}
  };
}
