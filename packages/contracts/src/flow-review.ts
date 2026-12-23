import {z} from 'zod';
import {reviewBilling,reviewOrders,reviewContinuation} from './flow-review-data.js';

// Deliberately separate from FlowScriptSchema. Only the offline grouped simulator
// consumes this format. Never interpret a source script or expose an HTTP action.
const key=z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)
  .refine(k=>!/^(?:constructor|prototype)$|password|senha|secret|authorization|token|api_?key/i.test(k));
const literal=z.string().max(500).refine(s=>!/\$\$|https?:|@|[\u0000-\u0008]/iu.test(s));
const step=z.union([
  z.tuple([z.literal('campaign'),key,key,key,key,key,key,key,key,key,key,key,literal.min(1)]),
  z.tuple([z.literal('callback'),key,key,key,key,key,key,key,key,key,key]),
  z.tuple([z.literal('billing'),z.enum(['customer','list','choose','bill'])]),
  z.tuple([z.literal('orders'),key,key,key,key,key,key,key,key]),
  z.tuple([z.literal('continue'),key,key,key,literal,key,key]),
  z.tuple([z.literal('start'),key,key,key]),
  z.tuple([z.literal('render'),literal.refine(v=>{
    const matches=v.match(/\{\w+\}|[{}]/g)??[];
    return matches.length>0&&matches.length<=24&&matches.every(m=>key.safeParse(m.slice(1,-1)).success);
  })]),
  z.tuple([z.literal('set'),key,literal]),
  z.tuple([z.enum(['id','protocol']),key,key]),
  z.tuple([z.enum(['copy','event','decode','encode','summary','lines','cpf','clean']),key,key]),
  z.tuple([z.literal('resume'),key,key,key]),
  z.tuple([z.literal('suffix'),key,key,literal,key]),
  z.tuple([z.literal('phone'),key,key]),
  z.tuple([z.literal('hours'),key,literal,literal]),
  z.tuple([z.literal('emit'),key,key,literal]),
  z.tuple([z.literal('emitOpen'),key]),
  z.tuple([z.literal('split'),key,key,literal]),
  z.tuple([z.literal('queue'),key,key,z.array(z.tuple([key,key])).min(1).max(32)]),
  z.tuple([z.literal('turn'),key,key,key,key,literal]),
  z.tuple([z.literal('body'),key,key,key,z.enum(['json','string'])]),
]);
export const ReviewProgram=z.strictObject({steps:z.array(step).min(1).max(100)});
const simulation=z.strictObject({event:key,hours:z.boolean(),contact:z.string().max(64),stamp:z.string().regex(/^\d{14}$/)});
function decode(value:string){try{return decodeURIComponent(value)}catch{return ''}}
function clean(s:string){return s.includes('$$')?'':s.trim()}
export function runReview(source:unknown,inputs:Record<string,string>,context:z.infer<typeof simulation>){
  const program=ReviewProgram.safeParse(source).data;
  if(!program||!simulation.safeParse(context).success)return;
  const vars:Record<string,string>=Object.create(null);
  let text='',size=0;
  function write(k:string,v:string){
    size+=v.length;
    if(Object.hasOwn(vars,k)||v.length>4096||size>16384)throw Error();
    vars[k]=v;
  }
  function read(k:string,required=false){
    if(!Object.hasOwn(inputs,k)){if(required)throw Error();return ''}
    const v=inputs[k];
    if(typeof v!=='string'||v.length>4096)throw Error();
    return v;
  }
  const id=(prefix:string)=>prefix+'-'+context.event;
  try{
    for(const s of program.steps){
      const k=s[1];
      switch(s[0]){
        case 'campaign':{
          const start=read(s[7])==='START';
          const first=read(s[8])===s[9]?s[11]+', quero conhecer '+s[12]:read(s[4]);
          const raw=read(s[3])||(start?first:'');
          const phrase=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
            .replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
          const guard=['HUMAN_ACTIVE','HANDOFF_PENDING'].includes(read(s[6]).trim().toUpperCase())||
            read(s[5]).trim().toUpperCase()===s[11].toUpperCase()||/^\s*[\[{]/.test(raw)||
            /\b(nao quero|nao tenho interesse|pare|parar|cancelar|nao desejo|nao me envie|pessoa|humano|humana|atendente real|sair|encerrar|finalizar)\b/.test(phrase);
          const target=!guard&&(' '+phrase+' ').includes(' '+s[12].toLowerCase()+' ')&&
            (/\b(quero|gostaria|ofertas?|campanha|saber|conhecer)\b/.test(phrase)||phrase.split(' ').includes(s[11].toLowerCase()));
          write(k,target?s[11]:s[10]);write(s[2],target?encodeURIComponent(raw):'');write(s[8],'');break;
        }
        case 'callback':{
          const action=read(k);
          if(![s[8],s[9],s[10]].includes(action))break;
          const payload=decode(read(s[2]));
          let data:Record<string,unknown>={};
          try{data=JSON.parse(payload)??{}}catch{ /* Ignore malformed context. */ }
          const name=typeof data.nome_cliente==='string'?data.nome_cliente.trim():'';
          const phone=typeof data.telefone_retorno==='string'?data.telefone_retorno:'';
          if(!read(s[3])||data.conversation_id!==read(s[3])||data.agent!==s[6]||data.campaign_id!==s[7]||
            name.length<2||name.length>80||!/^\p{L}[\p{L}\p{M} .’'-]*$/u.test(name)){
            if(action!==s[8])write(k,s[8]);break;
          }
          write(s[4],name);
          if(/^55[1-9]\d(?:9\d{8}|[2-5]\d{7})$/.test(phone)){write(s[5],phone);write(k,s[10])}
          else write(k,s[9]);
          break;
        }
        case 'start':write(k,id(s[3]));write(s[2],id(s[3])+'-start');break;
        case 'billing':text=reviewBilling(s[1],read,write);break;
        case 'orders':{
          const r=reviewOrders(read(k),read(s[2]),read(s[3]),read(s[4]),read(s[5]));
          write(s[6],r.status);write(s[7],r.count);write(s[8],r.message);
          text=r.text;break;
        }
        case 'continue':{
          const raw=read(k);
          const prior=reviewContinuation(raw,s[4],s[5],s[6],context.contact,context.stamp);
          write(s[2],prior||id('lab'));write(s[3],prior?raw:'');break;
        }
        case 'render':{
          text=k.replace(/\{(\w+)\}/g,(_,slot:string)=>{
            const value=read(slot,true);
            if(!clean(value))throw Error();
            return value;
          });
          break;
        }
        case 'set':write(k,s[2]);break;
        case 'id':write(k,id(s[2]));break;
        case 'protocol':write(k,s[2]+context.stamp);break;
        case 'copy':write(k,read(s[2],true));break;
        case 'event':write(k,read(s[2]).trim()?'MESSAGE':'START');break;
        case 'hours':write(k,context.hours?s[2]:s[3]);break;
        case 'resume':{
          const existing=clean(read(k));
          write(k,existing&&read(s[2]).trim().toUpperCase()!=='CLOSED'?existing:id(s[3]));break;
        }
        case 'suffix':{
          const session=clean(read(s[2]));
          write(k,session?session+s[3]:id(s[4]));break;
        }
        case 'turn':{
          const again=s[5]?read(s[3]).trim().toUpperCase()===s[5]:!!read(s[3]).trim();
          write(k,again?'MESSAGE':'START');
          write(s[2],s[5]?(again?encodeURIComponent(read(s[4])):read(s[2])):(again?read(s[4]).trim():''));
          break;
        }
        case 'clean':write(k,clean(read(s[2])));break;
        case 'encode':write(k,encodeURIComponent(read(s[2],true)));break;
        case 'decode':write(k,decode(read(s[2])));break;
        case 'cpf':write(k,read(s[2],true).replace(/\D/g,'').replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4'));break;
        case 'phone':{
          const digits=context.contact.replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'');
          const valid=/^[1-9]\d{9,10}$/.test(digits);
          write(k,valid?digits:'');write(s[2],valid?'SIM':'NAO');break;
        }
        case 'lines':write(k,read(s[2]).replace(/\\n/g,'\n').trim());break;
        case 'summary':write(k,read(s[2]).replace(/<br\s*\/?>|\\r\\n|\\n|\r\n?/gi,'\n')
          .replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim());break;
        case 'queue':{
          const requested=read(k).trim(),area=read(s[2]).trim().toUpperCase();
          write(k,s[3].some(([,q])=>q===requested)?requested:s[3].find(([a])=>a===area)?.[1]??'');break;
        }
        case 'body':{
          const destination=read(s[2],true).trim(),raw=read(s[3],true);
          if(!destination||!context.contact)return;
          const data:unknown=s[4]==='json'?JSON.parse(raw):raw;
          write(k,JSON.stringify({destination,contact:context.contact,data}));break;
        }
        case 'emit':{
          const message=decode(read(k));
          if(read(s[2])!==s[3]&&!message.includes('$$'))text=message;
          break;
        }
        case 'emitOpen':if(context.hours)text=decode(read(k));break;
        case 'split':{
          const lines=(clean(decode(read(s[2])))||s[3]).split(/\r?\n/);
          write(k,lines.pop()!.trim());text=lines.join('\n').trimEnd();break;
        }
      }
    }
    if(text.length<=4096)return {vars,text};
  }catch{return undefined}
}
