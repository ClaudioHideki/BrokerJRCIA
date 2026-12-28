import {expect,it} from 'vitest';
import {HttpQueryNodeConfigSchema} from '@jrc/contracts';
import {blankBlockDraft,getDraftDefinition,readBlockDraft} from './block-draft.js';
import {references} from './ligo-palette.js';
import {connectorExample,connectorIntentPort,planConnector} from './connector-contract.js';

const ids=references.map(([id])=>id).filter(getDraftDefinition);
function edited(id:string,patch:Record<string,string>={}){
 const data=connectorExample(id);
 const draft=readBlockDraft(data)!;
 Object.assign(draft.values,patch);
 return {data,draft};
}
function blocked(data:Record<string,unknown>){
 const plan=planConnector(data);
 if(plan){
  expect(plan.errors.length).toBeGreaterThan(0);
  expect(plan.body).toEqual({});
 }
}
it('plans the complete non-native catalog with deterministic examples, exact modes and HTTP-compatible JSON',()=>{
 expect(ids).toHaveLength(63);
 const actions=new Set<string>();
 let remote=0;
 for(const id of ids){
  const first=connectorExample(id);
  expect(connectorExample(id)).toEqual(first);
  const plan=planConnector(first)!;
  expect(plan.errors,id).toEqual([]);
  expect(plan.family).toBe(plan.operation.split('.')[0]);
  expect(plan.operation).toMatch(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9_-]*)+$/);
  expect(plan.target).toBe('resultado');
  actions.add(plan.operation);
  expect(planConnector(blankBlockDraft(id))?.errors.length,id).toBeGreaterThan(0);
  if(['JRC-025','JRC-032'].includes(id)){expect(plan.mode).toBe('deferred');expect(plan.body).toEqual({});continue}
  if(['JRC-005','JRC-006','JRC-008','JRC-062'].includes(id)){expect(plan.mode).toBe('local');continue}
  expect(['read','write']).toContain(plan.mode);
  remote++;
  expect(plan.body).toMatchObject({blockId:id,schemaVersion:1,operation:plan.operation,inputs:expect.any(Object)});
  const bodyJson=JSON.stringify(plan.body);
  expect(bodyJson).not.toMatch(/https?:|@|\{\{|resultado|credential|accessToken|webhook|draft-/i);
  expect(HttpQueryNodeConfigSchema.safeParse({
   httpConfigVersion:2,method:'POST',headers:{},url:'https://example.invalid/lab',
   credentialId:'00000000-0000-4000-8000-000000000000',credentialRevision:1,
   target:plan.target,queryParameters:{},bodyJson,timeoutMs:15000,maxResponseBytes:32768,retryAttempts:0
  }).success,id).toBe(true);
 }
 expect(actions.size).toBe(63);
 expect(remote).toBe(57);
});
it('returns null on invalid structure and never executes getters or accepts arbitrary capabilities',()=>{
 expect(planConnector({})).toBeNull();
 expect(planConnector({blockDraftV1:{id:'JRC-999'}})).toBeNull();
 expect(planConnector({...connectorExample('JRC-064'),trial:{op:'next'}})).toBeNull();
 const bad=connectorExample('JRC-064');
 Object.defineProperty(bad,'secret',{get(){throw Error('getter')}});
 expect(planConnector(bad)).toBeNull();
 expect(planConnector({...connectorExample('JRC-064'),forwardService:'A'})).toBeNull();
});
it('constrains the plan by action, requires scope and accepts alternative search keys',()=>{
 const {data,draft}=edited('JRC-064',{subject:'Consultar {{pedido}}',description:'{{ alerta.valor }}'});
 draft.groups.inputs=[{id:'a',values:{key:'ramo',value:'{{ramo}}'}}];
 draft.groups.outputs=[{id:'b',values:{path:'data.status',target:'situacao'}}];
 expect(planConnector(data)).toMatchObject({operation:'glpi.ticket.create',mode:'write',errors:[],
  body:{inputs:{subject:'Consultar {{pedido}}',description:'{{ alerta.valor }}'},extra:{ramo:'{{ramo}}'}},
  mappings:[{path:'data.status',target:'situacao'}]});
 expect(JSON.stringify(planConnector(data)!.body)).not.toContain('situacao');
 draft.values.entity='   ';
 blocked(data);
 const search=edited('JRC-043',{sku:'',product:'',query:''});
 blocked(search.data);
 search.draft.values.query='{{item}}';
 expect(planConnector(search.data)).toMatchObject({mode:'read',errors:[]});
 search.draft.values.query='';
 search.draft.values.sku='ITEM';
 expect(planConnector(search.data)?.errors).toEqual([]);
 const index=edited('JRC-017',{operation:'Indexar',file:''});
 blocked(index.data);
 index.draft.values.file='{{arquivo}}';
 expect(planConnector(index.data)).toMatchObject({operation:'ai.files.index',mode:'write',errors:[]});
});
it('keeps a symbolic menu port bound to the captured revision without sending graph identifiers',()=>{
 const {data,draft}=edited('JRC-003');
 const row=draft.groups.intents![1]!;
 row.id='confidential-local-reference';
 const plan=planConnector(data)!;
 expect(JSON.stringify(plan.body)).not.toContain(row.id);
 expect(plan.body.options).toContainEqual(expect.objectContaining({key:'intent_2',name:row.values.name}));
 expect(connectorIntentPort(data,'intent_2')).toBe('draft-'+row.id);
 for(const key of ['intent_0','intent_02','intent_3','intent_2\\n','other'])expect(connectorIntentPort(data,key)).toBeNull();
 expect(connectorIntentPort(connectorExample('JRC-020'),'intent_1')).toBeNull();
 row.values.name=draft.groups.intents![0]!.values.name!;
 blocked(data);expect(connectorIntentPort(data,'intent_1')).toBeNull();
});
it('rejects ambiguous or unsafe keys, templates, destinations and oversized bodies',()=>{
 for(const subject of ['{{}}','{{ pedido','{{user..id}}','{{__proto__.nome}}','{{secret}}','{{foo[0]}}','{{usuario.token}}','https://example.invalid/','{"authorization":"exemplo"}']){
  blocked(edited('JRC-064',{subject}).data);
 }
 for(const key of ['entity','url','headers','scope','organizationId','__proto__','foo.bar','operation','accountId','toString','callbackUrl','proxy_host','requestUri']){
  const {data,draft}=edited('JRC-064');
  draft.groups.inputs=[{id:'a',values:{key,value:'LAB'}}];
  blocked(data);
 }
 const {data,draft}=edited('JRC-064');
 draft.groups.outputs=[{id:'a',values:{path:'data',target:'resultado'}}];
 blocked(data);
 draft.groups.outputs=[{id:'b',values:{path:'data..status',target:'situacao'}}];
 blocked(data);
 draft.groups.outputs=[{id:'b',values:{path:'data',target:'estado'}},{id:'c',values:{path:'detail',target:'estado'}}];
 blocked(data);
 draft.groups.outputs=[{id:'b',values:{path:'data',target:'estado'}},{id:'c',values:{path:'data',target:'outro'}}];
 blocked(data);
 draft.groups.outputs=[];
 draft.values.description='😀 '.repeat(1350);
 draft.groups.inputs=Array.from({length:20},(_,i)=>({id:'k'+i,values:{key:'x'+i,value:'中 '.repeat(250)}}));
 expect(readBlockDraft(data)).not.toBeNull();
 // Check UTF-8 bytes independently of JS code units.
 draft.values.description='中'.repeat(4096);
 for(const r of draft.groups.inputs)r.values.value='中'.repeat(500);
 expect(readBlockDraft(data)).not.toBeNull();
 blocked(data);
});
it('requires bounded integers for quantities and pages, but allows whole variable references',()=>{
 for(const quantity of ['0','-1','1.5','1{{total}}','1e8'])blocked(edited('JRC-036',{quantity}).data);
 expect(planConnector(edited('JRC-036',{quantity:'{{qtd}}'}).data)?.errors).toEqual([]);
 expect(planConnector(edited('JRC-036',{quantity:'2'}).data)?.body.inputs).toMatchObject({quantity:2});
 expect(planConnector(edited('JRC-037',{item:'0'}).data)?.body.inputs).toMatchObject({item:0});
});
