import {z} from 'zod';

const name=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/).refine(v=>!['constructor','prototype'].includes(v));
const label=z.string().min(1).max(250);
const address=z.tuple([label,label]);
const scripts=[
 z.strictObject({op:z.literal('set'),variable:name,value:label}),
 z.strictObject({op:z.literal('translate'),variable:name,values:z.array(label).min(1).max(50)}),
 z.strictObject({op:z.literal('context'),variable:name}),
] as const;
export const FlowScriptSchema=z.discriminatedUnion('op',scripts);
export function runFlowScript(script:z.infer<typeof FlowScriptSchema>,last:string,destination:string,contact:string){
 switch(script.op){
  case 'set':return script.value;
  case 'translate':
   if(!last)return undefined;
   return /^[1-9]\d?$/.test(last)?script.values[Number(last)-1]??last:last;
  case 'context':
   if(!destination.trim()||!contact.trim()||destination.length>250||contact.length>100)return undefined;
   return JSON.stringify({destination,contact});
 }
}
export type GroupPost={nodeId:string;service:'A'|'B';destination:string;contact:string};
export type GroupOutcome='ok'|'error'|'timeout'|'unknown';
const rule=z.discriminatedUnion('op',[
 z.object({op:z.enum(['next','end','group','handoff','email','media','blocked'])}),
 z.object({op:z.literal('capture'),variable:name}),
 ...scripts,
 z.object({op:z.literal('post'),variable:name,service:z.enum(['A','B'])}),
 z.object({op:z.literal('jump'),to:address}),
 z.object({op:z.literal('menu'),provisional:z.boolean().optional()}),
 z.object({op:z.literal('condition'),field:z.enum(['hours','reply']),cases:z.array(z.tuple([label,label])).max(30),fallback:address.optional()}),
]);
const NativeContact=z.strictObject({destination:z.literal('{{destino}}'),contact:z.literal('{{contact}}')});
export function isForwardBody(body:unknown){
 if(typeof body!=='string'||body.length>32768)return false;
 try{return NativeContact.safeParse(JSON.parse(body)).success}catch{return false}
}
export function readRule(data:Record<string,unknown>){
 if(data.forwardService!==undefined){
  if(data.httpConfigVersion!==2||data.requestProfile!=='FORWARD_CONTACT'||data.method!=='POST'||data.retryAttempts!==0||!isForwardBody(data.bodyJson))return undefined;
  return rule.safeParse({op:'post',service:data.forwardService,variable:data.contextVariable}).data;
 }
 return data.scriptV1!==undefined?FlowScriptSchema.safeParse(data.scriptV1).data:rule.safeParse(data.trial).data;
}
export interface Sheet {
 root:string;
 nodes:{id:string;label:string;data:Record<string,unknown>}[];
 edges:{source:string;target:string;port:string}[];
}
type Options={start?:[string,string];hours?:boolean;outcome?:'ok'|'error'|'timeout'|'unknown'};
const menu=z.array(z.object({label})).min(1).max(50);
type Status='waiting'|'blocked'|'invalid'|'handoff'|'end'|'limit'|'error'|'timeout'|'unknown';
export type GroupResult={status:Status;trace:{root:string;id:string;title:string;text:string;detail:string}[];vars:Record<string,string>;choices:string[];attempts:number;provisional:boolean};
export function* walkGroupedDraft(sheets:Sheet[],answers:string[],options:Options={}):Generator<GroupPost,GroupResult,GroupOutcome>{
 const vars:Record<string,string>=Object.create(null);
 const trace:{root:string;id:string;title:string;text:string;detail:string}[]=[];
 let root=options.start?.[0]??sheets[0]?.root??'',id=options.start?.[1]??root;
 let cursor=0,last='',provisional=false;
 const stop=(status:Status,choices:string[]=[],attempts=0)=>({status,trace,vars,choices,attempts,provisional});
 const index=new Map(sheets.map(s=>[s.root,s]));
 if(index.size!==sheets.length)return stop('blocked');
 for(let step=0;step<240;step++){
  const sheet=index.get(root);
  const nodes=sheet?.nodes.filter(n=>n.id===id);
  const n=nodes?.[0];
  if(!sheet||!n||nodes?.length!==1)return stop('blocked');
  const r=readRule(n.data);
  const text=typeof n.data.text==='string'?n.data.text.slice(0,1500).replace(/\{(\w+)\}/g,(m,k)=>vars[k]??m).slice(0,2000):'';
  const event={root,id,title:n.label,text,detail:''};
  trace.push(event);
  if(!r)return stop('blocked');
  const edges=sheet.edges.filter(e=>e.source===id);
  let port='next';
  switch(r.op){
   case 'group':root=id;continue;
   case 'jump':[root,id]=r.to;continue;
   case 'condition':{
    if(r.field==='reply'&&!last){
     const answer=answers[cursor++]?.trim();
     if(!answer)return stop('waiting',r.cases.map(pair=>pair[0]));
     last=r.cases[Number(answer)-1]?.[0]??answer;
     event.detail=last;
    }
    const value=r.field==='hours'?String(options.hours??true):last;
    const matched=r.cases.find(([v])=>v===value);
    if(matched){port=matched[1];break}
    if(!r.fallback)return stop('blocked');
    if(edges.some(e=>e.port==='default')&&(r.fallback[0]!==root||!edges.some(e=>e.port==='default'&&e.target===r.fallback?.[1])))return stop('blocked');
    [root,id]=r.fallback;continue;
   }
   case 'menu':{
    const choices=menu.safeParse(n.data.options).data?.map(o=>o.label);
    if(!choices||edges.length!==choices.length)return stop('blocked');
    provisional ||= !!r.provisional;
    let attempts=0;
    for(;;){
     const raw=answers[cursor++]?.trim();
     if(!raw)return stop('waiting',choices,attempts);
     const pos=choices.findIndex((v,i)=>String(i+1)===raw||v===raw);
     if(pos>=0){
      last=String(pos+1);port='option-'+last;event.detail=last+' · '+choices[pos];break;
     }
     if(++attempts===3)return stop('invalid');
    }
    break;
   }
   case 'capture':{
    const input=answers[cursor++]?.trim().slice(0,100);
    if(!input)return stop('waiting');
    vars[r.variable]=last=input;event.detail=input;break;
   }
   case 'set':case 'translate':case 'context':{
    const value=runFlowScript(r,last,vars.destino??'','LAB');
    if(value===undefined)return stop('blocked');
    vars[r.variable]=value;break;
   }
   case 'post':{
    if(!vars.destino||vars[r.variable]!==JSON.stringify({destination:vars.destino,contact:'LAB'}))return stop('blocked');
    const outcome=yield {nodeId:id,service:r.service,destination:vars.destino,contact:'LAB'};
    event.detail='POST '+r.service+' · '+outcome;
    if(outcome!=='ok')return stop(outcome);
    if(n.data.forwardService!==undefined)port='success';
    break;
   }
   case 'media':event.detail='Mídia omitida';break;
   case 'email':event.detail='E-mail simulado';break;
   case 'handoff':case 'end':case 'blocked':return stop(r.op);
  }
  const links=edges.filter(e=>e.port===port);
  if(links.length!==1)return stop('blocked');
  id=links[0]!.target;
 }
 return stop('limit');
}
