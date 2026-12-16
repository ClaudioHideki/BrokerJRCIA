import {z} from 'zod';

const name=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/).refine(v=>!['constructor','prototype'].includes(v));
const label=z.string().min(1).max(250);
const address=z.tuple([label,label]);
const rule=z.discriminatedUnion('op',[
 z.object({op:z.enum(['next','end','group','handoff','email','media','blocked'])}),
 z.object({op:z.literal('capture'),variable:name}),
 z.object({op:z.literal('set'),variable:name,value:label}),
 z.object({op:z.literal('translate'),variable:name,values:z.array(label).min(1).max(50)}),
 z.object({op:z.literal('context'),variable:name}),
 z.object({op:z.literal('post'),variable:name,service:z.enum(['A','B'])}),
 z.object({op:z.literal('jump'),to:address}),
 z.object({op:z.literal('menu'),provisional:z.boolean().optional()}),
 z.object({op:z.literal('condition'),field:z.enum(['hours','reply']),cases:z.array(z.tuple([label,label])).max(30),fallback:address.optional()}),
]);
export function readRule(data:Record<string,unknown>){
 return rule.safeParse(data.trial).data;
}
export interface Sheet {
 root:string;
 nodes:{id:string;label:string;data:Record<string,unknown>}[];
 edges:{source:string;target:string;port:string}[];
}
type Options={start?:[string,string];hours?:boolean;outcome?:'ok'|'error'|'timeout'|'unknown'};
const menu=z.array(z.object({label})).min(1).max(50);
type Status='waiting'|'blocked'|'invalid'|'handoff'|'end'|'limit'|'error'|'timeout'|'unknown';
export function simulate(sheets:Sheet[],answers:string[],options:Options={}){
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
  const text=typeof n.data.text==='string'?n.data.text.slice(0,1500).replace(/\{(\w+)\}/g,(m,k)=>vars[k]??m):'';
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
   case 'set':vars[r.variable]=r.value;break;
   case 'translate':
    if(!last)return stop('blocked');
    vars[r.variable]=/^[1-9]\d?$/.test(last)?r.values[Number(last)-1]??last:last;break;
   case 'context':
    if(!vars.destino)return stop('blocked');
    vars[r.variable]=JSON.stringify({destination:vars.destino,contact:'LAB'});break;
   case 'post':
    if(!vars.destino||vars[r.variable]!==JSON.stringify({destination:vars.destino,contact:'LAB'}))return stop('blocked');
    event.detail='POST '+r.service+' · simulação local';
    if(options.outcome&&options.outcome!=='ok')return stop(options.outcome);
    break;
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
