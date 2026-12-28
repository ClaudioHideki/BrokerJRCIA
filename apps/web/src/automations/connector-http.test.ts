import {expect,it} from 'vitest';
import {
  AutomationGraphV1Schema,HttpQueryNodeConfigSchema,automationNodePorts,
  getDataNodeV2Schema,isDataNodeType,validateAutomationGraph,type FlowGraph,
} from '@jrc/contracts';
import {blankBlockDraft,getDraftDefinition,readBlockDraft} from './block-draft.js';
import {references} from './ligo-palette.js';
import {connectorExample,planConnector} from './connector-contract.js';
import {prepareConnectorHttp} from './connector-http.js';

function sample(id='JRC-046'){
 const data=connectorExample(id);
 const graph:FlowGraph={
  nodes:[
   {id:'start',label:'Início',position:{x:0,y:0},type:'start',data:{}},
   {id:'source',label:'Consulta',position:{x:310,y:0},type:'unsupported',data},
   {id:'done',label:'Fim',position:{x:620,y:0},type:'end',data:{}},
  ],
  edges:[{id:'a',source:'start',target:'source',port:'next'},{id:'b',source:'source',target:'done',port:'success'}]
 };
 return {graph,data,draft:readBlockDraft(data)!,plan:()=>planConnector(data)!};
}
const convert=(s:ReturnType<typeof sample>)=>prepareConnectorHttp(s.graph,'source',s.plan());
const http=(g:FlowGraph)=>g.nodes.find(n=>n.id==='source')!;
const following=(g:FlowGraph,id:string,port:string)=>{
 const edge=g.edges.find(e=>e.source===id&&e.port===port);
 return g.nodes.find(n=>n.id===edge?.target)!;
};
const fill=(g:FlowGraph)=>{
 const node=http(g);
 Object.assign(node.data,{credentialId:'00000000-0000-4000-8000-000000000001',credentialRevision:1,url:'https://example.invalid/query'});
 for(const port of automationNodePorts(node)){
  if(!following(g,node.id,port))g.edges.push({source:node.id,target:'done',id:port,port});
 }
};
it('prepares only explicit read drafts and retains templates without credentials or implicit retry',()=>{
 const s=sample();
 s.draft.values.ticket='{{numero}}';
 const initial=structuredClone(s.graph),plan=s.plan();
 const {next,warnings}=convert(s);
 expect(next).toBeTruthy();
 expect(s.graph).toEqual(initial);
 const g=next!,request=http(g);
 expect(request).toMatchObject({type:'http',label:'Consulta',position:{x:310,y:0},data:{
  httpConfigVersion:2,method:'POST',responseMode:'body',url:'',credentialId:'',retryAttempts:0,headers:{},queryParameters:{}
 }});
 expect(request.data).not.toHaveProperty('blockDraftV1');
 expect(request.data).not.toHaveProperty('credentialRevision');
 expect(JSON.parse(String(request.data.bodyJson))).toEqual(plan.body);
 expect(String(request.data.bodyJson)).toContain('{{numero}}');
 expect(warnings.join(' ')).toMatch(/credencial/i);
 expect(g.edges[0]).toEqual(initial.edges[0]);
 expect(AutomationGraphV1Schema.safeParse(g).success).toBe(true);
 expect(validateAutomationGraph(g).some(d=>d.code==='INVALID_CONFIG')).toBe(true);
 expect(following(g,'source','unknown')?.type).toBe('end');
 expect(following(g,'source','unknown')?.id).not.toBe('done');
 for(const port of ['client_error','server_error','timeout'])expect(following(g,'source',port)).toBeUndefined();
 const parse=following(g,'source','success');
 expect(parse).toMatchObject({type:'json-parse',data:{source:request.data.target,configVersion:2}});
 expect(parse.data.target).not.toBe('resultado');
 const empty=following(g,parse.id,'success'),check=following(g,empty.id,'success');
 expect(empty).toMatchObject({type:'data-set',data:{valueSource:{kind:'LITERAL',value:{}}}});
 expect(check).toMatchObject({type:'data-merge',data:{sources:[empty.data.target,parse.data.target],target:'resultado'}});
 expect(following(g,check.id,'success').id).toBe('done');
 expect(following(g,parse.id,'error').type).toBe('end');
 fill(g);
 expect(HttpQueryNodeConfigSchema.safeParse(request.data).success).toBe(true);
 expect(validateAutomationGraph(g)).toEqual([]);
});
it('guards all requested fields before extracting any, preserving the prior success target',()=>{
 const s=sample();
 s.draft.groups.outputs=[{id:'x',values:{path:'data.status',target:'situacao'}},{id:'y',values:{path:'data.code',target:'codigo'}}];
 const g=convert(s).next!;
 const parse=following(g,'source','success');
 const pick=following(g,parse.id,'success');
 expect(parse.data.target).not.toBe('resultado');
 expect(pick).toMatchObject({type:'data-pick',data:{source:parse.data.target,keys:['data.status','data.code']}});
 const move=following(g,pick.id,'success');
 expect(move).toMatchObject({type:'data-rename',data:{source:parse.data.target,target:'resultado'}});
 const one=following(g,move.id,'success');
 const two=following(g,one.id,'success');
 expect(one).toMatchObject({type:'expression',data:{operation:'FIELD',source:'resultado',field:'data.status',target:'situacao'}});
 expect(two).toMatchObject({type:'expression',data:{operation:'FIELD',source:'resultado',field:'data.code',target:'codigo'}});
 expect(following(g,two.id,'success').id).toBe('done');
 for(const step of [parse,pick,move,one,two]){
  expect(isDataNodeType(step.type)&&getDataNodeV2Schema(step.type).safeParse(step.data).success).toBe(true);
  expect(following(g,step.id,'error')?.id).toBe(following(g,'source','unknown').id);
 }
 expect(new Set(g.nodes.map(n=>n.position.x+'-'+n.position.y)).size).toBe(g.nodes.length);
 fill(g);
 expect(validateAutomationGraph(g)).toEqual([]);
});
it('holds old generic failure links, cycles and residual ports for review without losing targets',()=>{
 const s=sample();
 s.graph.edges.push({id:'c',source:'source',target:'done',port:'error'},{id:'d',source:'source',target:'done',port:'review-1'},
 {id:'e',source:'source',target:'done',port:'unknown'});
 s.graph.edges[1]!.target='source';
 const result=convert(s),g=result.next!;
 for(const old of s.graph.edges.slice(1)){
  const kept=g.edges.find(e=>e.id===old.id)!;
  expect(kept.source).toBe('source');
  expect(kept.target).toBe(old.target);
  expect(kept.port).toMatch(/^review-\d+$/);
 }
 expect(result.warnings.join(' ')).toMatch(/revis/i);
 expect(new Set(g.edges.map(e=>e.source+'|'+e.port)).size).toBe(g.edges.length);
 expect(following(g,'source','unknown').type).toBe('end');
 expect(following(g,g.nodes.find(node=>node.type==='data-merge')!.id,'success')).toBeUndefined();
});
it('blocks every external mutation, local or deferred operation, even with a forged mode',()=>{
 for(const [id] of references.filter(([k])=>getDraftDefinition(k))){
  const s=sample(id),plan=s.plan();
  if(plan.mode==='read'){
   expect(convert(s).next,id).toBeTruthy();
   continue;
  }
  const result=convert(s);
  expect(result.next,id).toBeNull();
  if(plan.mode==='write')expect(result.warnings.join(' '),id).toMatch(/idempot/i);
  expect(prepareConnectorHttp(s.graph,'source',{...plan,mode:'read'}).next).toBeNull();
 }
});
it('rejects stale plans, invalid drafts, collisions, unsupported paths and graph overflow atomically',()=>{
 const s=sample(),old=s.plan();
 s.draft.values.ticket='outra';
 expect(prepareConnectorHttp(s.graph,'source',old).next).toBeNull();
 expect(prepareConnectorHttp(s.graph,'start',s.plan()).next).toBeNull();
 expect(prepareConnectorHttp(s.graph,'source',{...s.plan(),errors:['invalid']}).next).toBeNull();
 expect(prepareConnectorHttp(s.graph,'source',{...s.plan(),body:{injected:true}}).next).toBeNull();
 for(const value of ['__proto__.field','fields.0','fields..key','token']){
  s.draft.groups.outputs=[{id:'p',values:{path:value,target:'codigo'}}];
  expect(convert(s).next,value).toBeNull();
 }
 s.draft.groups.outputs=[{id:'p',values:{path:'a',target:'resultado'}}];
 expect(convert(s).next).toBeNull();
 const draft=sample();
 http(draft.graph).data=blankBlockDraft('JRC-046');
 expect(prepareConnectorHttp(draft.graph,'source',old).next).toBeNull();
 const large=sample();
 while(large.graph.nodes.length<149)large.graph.nodes.push({...large.graph.nodes[2]!,id:'x'+large.graph.nodes.length});
 const before=structuredClone(large.graph);
 expect(convert(large).next).toBeNull();
 expect(large.graph).toEqual(before);
});
