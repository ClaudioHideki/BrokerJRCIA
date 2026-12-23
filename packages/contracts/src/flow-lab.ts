import {z} from 'zod';
import {readRule,type Sheet} from './grouped-flow.js';

// This module is for the isolated operator harness only. Do not import it in
// the sender, an HTTP handler or a worker. No fixture is a publishable graph.
const key=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,54}$/)
 .refine(k=>!/^(constructor|prototype)$|password|token|secret|authorization|credential/i.test(k));
const text=z.string().min(1).max(500).refine(v=>!/https?:|@|\$\$|\d{8}/i.test(v));
const id=z.string().min(1).max(250);
const question=z.strictObject({prompt:text.max(250),format:z.enum(['text','email','phone','cpf','cnpj']),variable:key});
const fixture=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('fields'),fields:z.array(question).min(1).max(12)}),
 z.strictObject({kind:z.literal('omit')}),
 z.strictObject({kind:z.literal('masked'),preview:text}),
 z.strictObject({kind:z.literal('lookup'),set:z.array(z.tuple([key,text])).min(1).max(5)}),
 z.strictObject({kind:z.literal('agent'),prefix:key,encoded:z.boolean()}),
 z.strictObject({kind:z.literal('receipt')}),
 z.strictObject({kind:z.literal('decision'),cases:z.array(z.tuple([key,z.enum(['==','!=']),text,id])).min(1).max(25),otherwise:id})
]);
const point=z.strictObject({enabled:z.literal(false),alias:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),
 operation:z.enum(['AGENT','CONFIRM','CANCEL'])});
export type LabReceipt={root:string;id:string;alias:string;kind:'REPLY'|'HUMAN_ACTIVE'|'BOT_ACTIVE'};
function check(ok:unknown):asserts ok{if(!ok)throw Error('FLOW_LAB_INVALID')}
const address=(root:string,node:string)=>JSON.stringify([root,node]);

/** Each invocation receives sheets of exactly one tenant. The caller validates
 * the manifest and network result before supplying any acknowledgements. */
export function projectFlowLab(input:Sheet[],receipts:readonly LabReceipt[]=[]){
 const waiting=new Map(receipts.map(r=>[address(r.root,r.id),r]));
 check(waiting.size===receipts.length&&new Set(input.map(s=>s.root)).size===input.length);
 const copy=structuredClone(input);
 for(const sheet of copy){
  const ids=new Set(sheet.nodes.map(n=>n.id));
  check(ids.size===sheet.nodes.length);
  for(const node of sheet.nodes){
   const data=node.data;
   check(data.labProjection===undefined);
   if(data.reviewFixture===undefined){
    if(data.reviewProgram===undefined)continue;
    const rule=readRule(data);
    check(rule?.op==='review');
    const first=rule.program.steps[0];
    if(first?.[0]==='billing'&&first[1]==='choose'){
     node.data={...data,labProjection:true,labSelection:true};
    }
    if(data.sourceType==='Text'&&first?.[0]==='render'){
     const outgoing=sheet.edges.filter(e=>e.source===node.id);
     if(outgoing.length===1&&outgoing[0]!.port.startsWith('review-'))outgoing[0]!.port='next';
     const next=sheet.nodes.find(n=>n.id===outgoing[0]?.target);
     const operation=next&&readRule(next.data);
     if(first[1].includes('{cobrancas_planos}')&&operation?.op==='review'&&
        operation.program.steps.some(s=>s[0]==='billing'&&s[1]==='choose')){
      check(outgoing.length===1);
      node.data={labProjection:true,trial:{op:'form',fields:[
       {variable:'cobranca_escolhida',format:'text',prompt:first[1]}
      ]}};
      check(readRule(node.data)?.op==='form');
     }
    }
    continue;
   }
   const f=fixture.parse(data.reviewFixture);
   const type=data.sourceType;
   for(const k of Object.keys(data))check(['sourceGroup','sourceType','trial','text','reviewFixture','n8nReview'].includes(k));
   const capture=type==='Form'&&readRule(data)?.op==='capture';
   check(readRule(data)?.op==='blocked'||(capture&&f.kind==='fields'));
   const outgoing=sheet.edges.filter(e=>e.source===node.id);
   check(outgoing.every(e=>ids.has(e.target)));
   const annotation={labProjection:true};
   if(f.kind==='decision'){
    check(type==='Conditional'&&!data.n8nReview);
    const targets=new Set([...f.cases.map(c=>c[3]),f.otherwise]);
    check([...targets].every(v=>ids.has(v)&&v!==node.id));
    // The panel can specify a fallback with no drawn edge. Keep it and
    // conflicting visual leftovers confined to this ephemeral projection.
    const port=(target:string)=>{
     const exists=sheet.edges.find(e=>e.source===node.id&&e.target===target);
     if(exists)return exists.port;
     const port='lab-'+sheet.edges.length;
     sheet.edges.push({source:node.id,target,port});
     return port;
    };
    const cases=f.cases.map(([k,op,v,dest])=>[k,op,v,port(dest)]);
    node.data={...annotation,sourceType:type,trial:{op:'blocked'},reviewBranches:{cases,otherwise:port(f.otherwise)}};
    check(readRule(node.data)?.op==='branches');
    continue;
   }
   check(outgoing.length<=1);
   if(outgoing[0])outgoing[0].port='next';
   const trial={op:outgoing.length?'next':'end'};
   const program=(steps:string[][],single=false)=>{
    node.data={...annotation,labSingle:single,sourceType:'Script',trial:{op:'blocked'},reviewProgram:{steps}};
    check(readRule(node.data)?.op==='review');
   };
   if(f.kind==='agent'||f.kind==='receipt'){
    check(type==='APIV2');
    const ref=point.parse(data.n8nReview);
    const agent=ref.operation==='AGENT';
    check(agent===(f.kind==='agent'));
    const refKey=address(sheet.root,node.id),result=waiting.get(refKey);
    if(!result)continue;
    check(result.alias===ref.alias&&result.kind===(agent?'REPLY':ref.operation==='CONFIRM'?'HUMAN_ACTIVE':'BOT_ACTIVE'));
    waiting.delete(refKey);
    if(f.kind==='receipt'){
     check(!outgoing.length);
     node.data={...annotation,trial:{op:'end'},text:'Simulação · '+result.kind};
    }else{
     check(outgoing.length===1);
     // createN8nFlowLab accepts exactly one reply, whose content must be OK HML.
     const values={ok_ligo:'SIM',acao:'RESPONDER',mensagem:'OK HML',mensagem_2:'',tem_mensagem_2:'NAO',
      ignorar:'NAO',transferir:'NAO',encerrar:'NAO',destino:'',...(f.encoded?{mensagem_uri:'OK%20HML'}:{})};
     program(Object.entries(values).map(([k,v])=>['set',f.prefix+'_'+k,v]),true);
    }
    continue;
   }
   check(data.n8nReview===undefined);
   if(f.kind==='fields'){
    check(type==='Form'||type==='RdStationInput');
    const fields=f.fields.map(field=>({...field,format:field.format==='cpf'||field.format==='cnpj'?'text':field.format}));
    node.data={...annotation,labFormats:f.fields.map(v=>v.format),trial:{op:'form',fields}};
    check(readRule(node.data)?.op==='form');
   }else if(f.kind==='omit'){
    check(type==='EMAIL'||type==='Image'||type==='Video'||type==='RdStationSubmitLead');
    node.data={...annotation,trial,text:'Simulação · ação externa omitida'};
   }else if(f.kind==='masked'){
    check(type==='Text'&&f.preview.includes('[omitido]'));
    node.data={...annotation,trial,text:f.preview};
   }else{
    check(type==='APIV2');
    program(f.set.map(([name,value])=>['set',name,value]),true);
   }
  }
 }
 check(!waiting.size);
 return copy;
}
