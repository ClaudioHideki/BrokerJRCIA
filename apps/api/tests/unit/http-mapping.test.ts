import {expect,it,vi} from 'vitest';
import {HttpQueryNodeConfigSchema} from '@jrc/contracts';
import {createAutomationHttpEffectDispatcher} from '../../src/modules/automations/http-effect.js';
import type {OutboxRow} from '../../src/modules/automations/repository.js';
import {simulateConversation} from '../../src/modules/automations/simulation.js';
import {executeAutomation} from '../../src/modules/automations/engine.js';
const id='11111111-1111-4111-8111-111111111111';
const mapping=[{path:'pedido.status',target:'situacao'},{path:'pedido.valor',target:'valor'}];
const base={httpConfigVersion:2,method:'POST',url:'https://api.example.test/webhook',credentialId:id,credentialRevision:1,headers:{},
 bodyJson:'{}',responseMode:'selected',responseFields:mapping,queryParameters:{},target:'retorno',timeoutMs:3000,maxResponseBytes:32768,retryAttempts:0};
const item={id,organizationId:id,kind:'IO_HTTP',nodeId:'http',payload:{nodeType:'http',...base,variables:{}}} as unknown as OutboxRow;
const reply=(body:string,status=200,config:Record<string,unknown>=base)=>{
 const outcome=status>=500?'server_error' as const:status>=400?'client_error' as const:'success' as const;
 const request=vi.fn(async()=>({status,headers:{'x-private':'private header'},outcome,body,bytes:Buffer.byteLength(body)}));
 const effect=createAutomationHttpEffectDispatcher({audit:async()=>{},request,resolveCredential:async()=>({
  type:'BEARER',secret:{token:'synthetic'},revision:1,metadata:{allowedOrigins:['https://api.example.test']}})});
 return {request,dispatch:()=>effect.dispatch({...item,payload:{nodeType:'http',...config,variables:{}}})};
};
it('validates names and blocks ambiguous, protected and duplicate projections',()=>{
 expect(HttpQueryNodeConfigSchema.safeParse(base).success).toBe(true);
 for(const responseFields of [[],[mapping[0],mapping[0]],[{path:'pedido',target:'retorno'}],[{path:'pedido.password',target:'resultado'}],
   [{path:'pedido.__proto__',target:'resultado'}],[{path:'nome',target:'message'}],[{path:'nome',target:'destino'}]]){
   expect(HttpQueryNodeConfigSchema.safeParse({...base,responseFields}).success).toBe(false);
 }
 expect(HttpQueryNodeConfigSchema.safeParse({...base,responseMode:'full'}).success).toBe(false);
});
it('delivers only mapped scalar values to the next node, including zero',async()=>{
 const provider=reply('{"pedido":{"status":"pronto","valor":0},"email":"private extra"}');
 const outcome=await provider.dispatch();
 expect(outcome).toMatchObject({kind:'SENT',resumePayload:{outcome:'success',output:{status:200,fields:{situacao:'pronto',valor:0}}}});
 expect(JSON.stringify(outcome)).not.toContain('private');
 if(outcome.kind!=='SENT')throw Error('Expected success');
 const node=(type:string,data:Record<string,unknown>={})=>({id:type,type,label:type,data,position:{x:0,y:0}});
 const root={automationId:id,version:1,runtimeStateVersion:2 as const,graph:{
  nodes:[node('start'),node('http',base),node('end')],
  edges:[{id:'next',source:'start',target:'http',port:'next'},...['success','timeout','client_error','server_error','unknown'].map(port=>({id:port,source:'http',target:'end',port}))]}};
 const first=await executeAutomation(root,{eventType:'MESSAGE',now:new Date(),text:'Teste'},async()=>root);
 const second=await executeAutomation(root,{eventType:'RESUME',now:new Date(),text:'',payload:outcome.resumePayload!},async()=>root,first.state);
 expect(second.state.variables).toMatchObject({situacao:'pronto',valor:0,retorno:200});
});
it.each([[202,'{"pedido":{"status":"ok","valor":1}}'],[200,'malformed'],[200,'{"pedido":{"valor":3}}'],[200,'{"pedido":{"valor":1,"status":{"a":1}}}']] as const)(
 'holds an uncertain write without repeating it (%s)',async(status,body)=>{
  const provider=reply(body,status);
  await expect(provider.dispatch()).resolves.toMatchObject({kind:'UNKNOWN'});
  expect(provider.request).toHaveBeenCalledOnce();
 });
const {headers:_headers,bodyJson:_body,...query}=base;
const get={...query,httpConfigVersion:1,method:'GET'};
it.each([[404,'client_error',base],[429,'client_error',get],[503,'server_error',get]] as const)(
 'routes HTTP %i to the configured port and keeps only its status', async(status,expected,config)=>{
  const provider=reply('{"private":"do not forward"}',status,config);
  const result=await provider.dispatch();
  expect(result).toMatchObject({kind:'SENT',resumePayload:{outcome:expected,output:{status}}});
  expect(JSON.stringify(result)).not.toContain('private');
  if(result.kind!=='SENT')throw Error('Expected a known error');
  const node=(type:string,name:string,data:Record<string,unknown>={})=>({id:name,type,label:name,data,position:{x:0,y:0}});
  const ports=['success','timeout','client_error','server_error','unknown'];
  const root={automationId:id,version:1,runtimeStateVersion:2 as const,graph:{
    nodes:[node('start','start'),node('http','http',config),...ports.map(port=>node('end',port))],
    edges:[{id:'next',source:'start',target:'http',port:'next'},...ports.map(port=>({id:port,source:'http',target:port,port}))]}};
  const first=await executeAutomation(root,{eventType:'MESSAGE',now:new Date(),text:'Teste'},async()=>root);
  first.state.variables.situacao='old';
  const second=await executeAutomation(root,{eventType:'RESUME',now:new Date(),text:'',payload:result.resumePayload!},async()=>root,first.state);
  expect(second.trace.at(-1)?.nodeId).toBe(expected);
  expect(second.state.variables.retorno).toBe(status);
  expect(second.state.variables).not.toHaveProperty('situacao');
 });
it.each([408,500,503])('leaves HTTP %i writes pending and never retries',async status=>{
 const provider=reply('{"private":"do not forward"}',status);
 await expect(provider.dispatch()).resolves.toMatchObject({kind:'UNKNOWN'});
 expect(provider.request).toHaveBeenCalledOnce();
});
it.each([[202,'success'],[200,'success'],[503,'server_error'],[408,'client_error']] as const)(
 'pauses simulation after a write without a conclusive receipt (%i)',async(status,outcome)=>{
  const node=(type:string,data:Record<string,unknown>={})=>({id:type,type,label:type,data,position:{x:0,y:0}});
  const root={automationId:id,version:1,runtimeStateVersion:2 as const,graph:{
   nodes:[node('start'),node('http',base),node('end')],
   edges:[{id:'next',source:'start',target:'http',port:'next'},...['success','timeout','client_error','server_error','unknown'].map(port=>({id:port,source:'http',target:'end',port}))]}};
  const simulated=await simulateConversation(root,{text:'Teste',events:[{type:'HTTP_RESPONSE',nodeId:'http',status,outcome,body:'{}'}]},async()=>root);
  expect(simulated.status).toBe('WAITING');
  expect(simulated.wait).toMatchObject({kind:'IO',nodeId:'http'});
  expect(simulated.effects.filter(effect=>effect.kind==='IO_HTTP')).toHaveLength(1);
  expect(simulated.trace.at(-1)?.output).toMatchObject({outcome:'unknown',pending:true});
 });
