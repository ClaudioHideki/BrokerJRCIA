import {z} from 'zod';
import {ReviewProgram,runReview} from './flow-review.js';

const name=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/).refine(v=>!['constructor','prototype'].includes(v));
const label=z.string().min(1).max(250);
const address=z.tuple([label,label]);
const template=z.string().min(1).max(1000).refine(value=>{
 const slots=value.match(/\{\{([a-zA-Z][a-zA-Z0-9_]{0,63})\}\}|[{}]/g)??[];
 return !!value.trim()&&slots.length<=32&&slots.every(slot=>slot.length>4&&name.safeParse(slot.slice(2,-2)).success);
});
const scripts=[
 z.strictObject({op:z.literal('template'),variable:name,template,transform:z.enum(['none','upper','lower','trim'])}),
 z.strictObject({op:z.literal('set'),variable:name,value:label}),
 z.strictObject({op:z.literal('translate'),variable:name,values:z.array(label).min(1).max(50)}),
 z.strictObject({op:z.literal('context'),variable:name}),
] as const;
export const FlowScriptSchema=z.discriminatedUnion('op',scripts);
export function runFlowScript(script:z.infer<typeof FlowScriptSchema>,last:string,destination:string,contact:string,lookup?:(key:string)=>string|undefined){
 switch(script.op){
  case 'template':{
   let failed=false;
   const rendered=script.template.replace(/\{\{(\w+)\}\}/g,(_,key:string)=>{
    const v=key==='message'?last:lookup?.(key);
    if(v===undefined||v.length>4096){failed=true;return ''}
    return v;
   });
   if(failed||rendered.length>4096)return undefined;
   const result=script.transform==='upper'?rendered.toUpperCase():script.transform==='lower'?rendered.toLowerCase():script.transform==='trim'?rendered.trim():rendered;
   return result.length<=4096?result:undefined;
  }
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
const fieldFormat=z.enum(['text','email','phone']);
const question=z.strictObject({prompt:label,variable:name,format:fieldFormat,invalid:address.optional()});
function accepts(format:z.infer<typeof fieldFormat>,value:string){
 if(format==='email')return z.email().safeParse(value).success;
 if(format==='phone')return /^\+?[\d\s().-]+$/.test(value)&&/^\d{10,15}$/.test(value.replace(/\D/g,''));
 return value.length>0;
}
const rule=z.discriminatedUnion('op',[
 z.object({op:z.enum(['next','end','group','email','media','blocked'])}),
 z.object({op:z.literal('handoff'),checkOnline:z.boolean().optional(),offline:address.optional()}),
 z.object({op:z.literal('form'),fields:z.array(question).min(1).max(16).refine(fields=>new Set(fields.map(f=>f.variable)).size===fields.length)}),
 z.object({op:z.literal('capture'),variable:name,format:fieldFormat.optional()}),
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
const branches=z.strictObject({
 cases:z.array(z.tuple([name,z.enum(['==','!=','>','contains']),label,label])).min(1).max(32),
 otherwise:label
});
export function readRule(data:Record<string,unknown>){
 if(data.reviewBranches!==undefined){
  if(data.reviewProgram!==undefined||data.forwardService!==undefined||data.scriptV1!==undefined||
    data.sourceType!=='Conditional'||!z.strictObject({op:z.literal('blocked')}).safeParse(data.trial).success)return;
  const parsed=branches.safeParse(data.reviewBranches).data;
  return parsed?{op:'branches' as const,...parsed}:undefined;
 }
 if(data.reviewProgram!==undefined){
  if(data.forwardService!==undefined||data.scriptV1!==undefined||
     !z.strictObject({op:z.literal('blocked')}).safeParse(data.trial).success)return undefined;
  const program=ReviewProgram.safeParse(data.reviewProgram).data;
  if(data.sourceType==='Text'){
   if(program?.steps.length!==1||program.steps[0]?.[0]!=='render')return undefined;
  }else if(data.sourceType!=='Script')return undefined;
  return program?{op:'review' as const,program}:undefined;
 }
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
const words=z.array(z.string().trim().min(1).max(100)).min(1).max(30);
const message=z.string().min(1).max(1000);
export const FlowBehaviorSchema=z.strictObject({
 triggers:z.array(z.union([z.strictObject({words,to:address}),z.strictObject({words,message})])).max(64),
 expire:z.int().min(1).max(1440),
 idle:z.array(z.strictObject({minute:z.int().min(1).max(1439),message})).max(24),
 week:z.array(z.strictObject({day:z.int().min(1).max(7),open:z.int().min(0).max(1439),close:z.int().min(1).max(1440)})).max(70)
}).refine(b=>{
 const keys=b.triggers.flatMap(t=>t.words);
 return new Set(keys).size===keys.length&&b.week.every(w=>w.open<w.close)
  &&b.idle.every((v,i)=>v.minute<b.expire&&v.minute>(b.idle[i-1]?.minute??0));
});
export const PreviewTimeSchema=z.strictObject({day:z.int().min(1).max(7),minute:z.int().min(0).max(1439)});
type Options={agentsOnline?:boolean|undefined;localTime?:z.infer<typeof PreviewTimeSchema>|undefined;idleMinutes?:number|undefined;start?:[string,string];hours?:boolean;outcome?:'ok'|'error'|'timeout'|'unknown'};
const menu=z.array(z.object({label})).min(1).max(50);
type Status='expired'|'waiting'|'blocked'|'invalid'|'handoff'|'end'|'limit'|'error'|'timeout'|'unknown';
type Diagnostic='detached'|'empty'|'email'|'phone'|'text';
export type GroupResult={diagnostic?:Diagnostic;status:Status;trace:{root:string;id:string;title:string;text:string;detail:string}[];vars:Record<string,string>;choices:string[];attempts:number;provisional:boolean};
export function* walkGroupedDraft(sheets:Sheet[],answers:string[],options:Options={}):Generator<GroupPost,GroupResult,GroupOutcome>{
 const vars:Record<string,string>=Object.create(null);
 const trace:{root:string;id:string;title:string;text:string;detail:string}[]=[];
 let root=options.start?.[0]??sheets[0]?.root??'',id=options.start?.[1]??root;
 let cursor=0,last='',provisional=false;
 const config=sheets[0]?.nodes.find(n=>n.id===sheets[0]?.root)?.data.behaviorV1;
 const behavior=FlowBehaviorSchema.safeParse(config).data;
 const time=options.localTime;
 const hours=time&&behavior?behavior.week.some(w=>w.day===time.day&&w.open<=time.minute&&time.minute<w.close):options.hours??true;
 const stop=(status:Status,choices:string[]=[],attempts=0,diagnostic?:Diagnostic)=>{
  if(status==='waiting'&&behavior&&options.idleMinutes){
   for(const rule of behavior.idle)if(rule.minute<=options.idleMinutes){
    trace.push({root,id,title:'Inatividade',text:rule.message,detail:rule.minute+' min'});
   }
   if(options.idleMinutes>=behavior.expire){status='expired';choices=[];attempts=0}
  }
  return {status,trace,vars,choices,attempts,provisional,...(diagnostic&&status!=='expired'?{diagnostic}:{})};
 };
 if(config!==undefined&&!behavior)return stop('blocked');
 // A message shortcut keeps the current question open. A jump consumes the answer exactly once.
 function answer():string|undefined|null{
  while(cursor<answers.length){
   const raw=answers[cursor++]!.trim();
   const hit=behavior?.triggers.find(t=>t.words.includes(raw));
   if(!hit)return raw;
   if('to' in hit){
    last=raw;
    [root,id]=hit.to;
    return null;
   }
   trace.push({root,id,title:'Rota de fuga',text:hit.message,detail:raw});
  }
  return undefined;
 }
 const index=new Map(sheets.map(s=>[s.root,s]));
 const consumed=new Set<Sheet['nodes'][number]>();
 if(index.size!==sheets.length)return stop('blocked');
 walk: for(let step=0;step<240;step++){
  const sheet=index.get(root);
  const nodes=sheet?.nodes.filter(n=>n.id===id);
  const n=nodes?.[0];
  if(!sheet||!n||nodes?.length!==1)return stop('blocked');
  const r=readRule(n.data);
  const text=typeof n.data.text==='string'?n.data.text.slice(0,1500).replace(/\{(\w+)\}/g,(m,k)=>vars[k]??m).slice(0,2000):'';
  const event={root,id,title:n.label,text,detail:''};
  trace.push(event);
  if(!r)return stop('blocked');
  if(n.data.labProjection===true){
   provisional=true;
   if(n.data.labSingle===true){
    if(consumed.has(n))return stop('blocked');
    consumed.add(n);
   }
  }
  const edges=sheet.edges.filter(e=>e.source===id);
  let port='next';
  switch(r.op){
   case 'branches':{
    provisional=true;
    port=r.otherwise;
    for(const [key,operator,expected,target] of r.cases){
     const value=vars[key];
     if(value===undefined||value.includes('$$'))return stop('blocked');
     if(operator==='>'&&![value,expected].every(v=>/^\d{1,15}$/.test(v)))return stop('blocked');
     const match=operator==='=='?value===expected:operator==='!='?value!==expected:
      operator==='contains'?value.includes(expected):Number(value)>Number(expected);
     if(match){port=target;break}
    }
    break;
   }
   case 'review':{
    provisional=true;
    const result=runReview(r.program,vars,{event:'lab'+trace.length,stamp:'20000101000000',hours,contact:'LAB'});
    if(!result)return stop('blocked');
    Object.assign(vars,result.vars);
    event.detail='Simulação com dados fictícios';
    event.text=result.text;
    if(n.data.labProjection===true&&n.data.labSelection===true&&result.vars.cobranca_escolha_valida!=='true')return stop('invalid');
    break;
   }
   case 'group':root=id;continue;
   case 'jump':[root,id]=r.to;continue;
   case 'condition':{
    if(r.field==='reply'&&!last){
     const reply=answer();
     if(reply===null)continue walk;
     if(!reply)return stop('waiting',r.cases.map(pair=>pair[0]));
     last=r.cases[Number(reply)-1]?.[0]??reply;
     event.detail=last;
    }
    const value=r.field==='hours'?String(hours):last;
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
     const raw=answer();
     if(raw===null)continue walk;
     if(!raw)return stop('waiting',choices,attempts);
     const pos=choices.findIndex((v,i)=>String(i+1)===raw||v===raw);
     if(pos>=0){
      last=String(pos+1);port='option-'+last;event.detail=last+' · '+choices[pos];break;
     }
     if(++attempts===3)return stop('invalid');
    }
    break;
   }
   case 'handoff':{
    if(!r.checkOnline||options.agentsOnline!==false)return stop('handoff');
    event.detail='Nenhum atendente online';
    if(!r.offline)return stop('blocked');
    [root,id]=r.offline;
    continue;
   }
   case 'form':case 'capture':{
    const fields=r.op==='form'?r.fields:[{variable:r.variable,prompt:text,format:r.format??'text',invalid:undefined}];
    for(const [position,field] of fields.entries()){
     const current=position===0?event:{...event,detail:''};
     if(position>0)trace.push(current);
     current.text=field.prompt;
     if(n.data.labProjection===true){
      let missing=false;
      current.text=field.prompt.replace(/\{(\w+)\}/g,(_,k:string)=>{
       const v=vars[k];
       if(!v?.trim()||v.includes('$$'))missing=true;
       return v??'';
      });
      if(missing||current.text.length>2000||/[{}]/.test(current.text)){
       current.text='';return stop('blocked');
      }
     }
     for(let attempt=0;attempt<3;attempt++){
      const raw=answer();
      if(raw===null)continue walk;
      if(!raw)return stop('waiting',[],attempt,attempt?field.format:undefined);
      const value=raw.slice(0,100);
      if(n.data.labProjection===true&&Array.isArray(n.data.labFormats)){
       const format=n.data.labFormats[position];
       if((format==='cpf'||format==='cnpj')&&value!=='LAB_'+format.toUpperCase())return stop('blocked');
      }
      if(accepts(field.format,value)){
       vars[field.variable]=last=value;
       current.detail=value;
       break;
      }
      if(attempt===2){
       current.detail='Limite de tentativas atingido';
       if(!field.invalid)return stop('invalid');
       [root,id]=field.invalid;
       continue walk;
      }
     }
    }
    break;
   }
   case 'template':case 'set':case 'translate':case 'context':{
    const value=runFlowScript(r,last,vars.destino??'','LAB',key=>vars[key]);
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
   case 'blocked':
    if(root===id&&!edges.length)return stop('blocked',[],0,sheet.nodes.length===1?'empty':'detached');
    return stop('blocked');
   case 'end':return stop('end');
  }
  const links=edges.filter(e=>e.port===port);
  if(links.length!==1)return stop('blocked');
  id=links[0]!.target;
 }
 return stop('limit');
}
