import {expect,it,vi} from 'vitest';
import {HttpQueryNodeConfigSchema} from '@jrc/contracts';
import {createAutomationHttpEffectDispatcher} from '../../src/modules/automations/http-effect.js';
import type {OutboxRow} from '../../src/modules/automations/repository.js';
import {executeAutomation} from '../../src/modules/automations/engine.js';
const id='11111111-1111-4111-8111-111111111111';
const mapping=[{path:'pedido.status',target:'situacao'},{path:'pedido.valor',target:'valor'}];
const base={httpConfigVersion:2,method:'POST',url:'https://api.example.test/webhook',credentialId:id,credentialRevision:1,headers:{},
 bodyJson:'{}',responseMode:'selected',responseFields:mapping,queryParameters:{},target:'retorno',timeoutMs:3000,maxResponseBytes:32768,retryAttempts:0};
const item={id,organizationId:id,kind:'IO_HTTP',nodeId:'http',payload:{nodeType:'http',...base,variables:{}}} as unknown as OutboxRow;
const reply=(body:string,status=200)=>{
 const request=vi.fn(async()=>({status,headers:{'x-private':'private header'},outcome:'success' as const,body}));
 const effect=createAutomationHttpEffectDispatcher({audit:async()=>{},request,resolveCredential:async()=>({
  type:'BEARER',secret:{token:'synthetic'},revision:1,metadata:{allowedOrigins:['https://api.example.test']}})});
 return {request,dispatch:()=>effect.dispatch(item)};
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
  edges:[{id:'next',source:'start',target:'http',port:'next'},...['success','timeout','error','unknown'].map(port=>({id:port,source:'http',target:'end',port}))]}};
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
