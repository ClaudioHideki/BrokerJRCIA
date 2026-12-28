import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import {serializerCompiler,validatorCompiler} from 'fastify-type-provider-zod';
import {expect,it} from 'vitest';
import {welcomeFlow} from '@jrc/contracts';
import {issueAccessToken} from '@jrc/security';
import {serviceFixture} from '../unit/flow-native-service-fixture.js';
import {registerFlowDelegationRoutes} from '../../src/http/routes/flow-delegation.js';
import {registerFlowRoutes} from '../../src/http/routes/flows.js';
import {createFlowService} from '../../src/modules/flows/service.js';

const secret='synthetic-flow-knowledge-local-fixture-key';
function appForTest(){
  const app=Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  return app;
}
function draft(organizationId:string,automationId:string){
  const graph=welcomeFlow();
  graph.nodes[1]={...graph.nodes[1]!,type:'ai-generate',data:{
    operation:'generate',aiConfigVersion:1,content:'{{message}}',
    knowledge:{version:1,organizationId,automationId,text:'Apenas para editores',personality:'Cordial',
      faq:[],restrictions:'Sem dados pessoais',fallback:'Pode esclarecer a pergunta?'},
  }};
  return graph;
}
it('a rota legada aceita rascunhos com base e preserva o conteúdo apenas para o editor',async()=>{
 const org=randomUUID(),id=randomUUID(),graph=draft(org,id),app=appForTest();
 let role:'OWNER'|'VIEWER'='OWNER';
 const service=createFlowService({transact:async()=>{throw Error('unexpected database access')}});
 const row={id,name:'Rascunho',graph,revision:1,publishedVersion:null,updatedAt:new Date().toISOString()};
 service.create=async(_org,input)=>({...row,graph:input.graph});
 service.get=async()=>row;
 service.list=async()=>({data:[row]});
 try{
  await app.register(async scope=>registerFlowRoutes(scope,{jwtSecret:secret,authenticateApiKey:async()=>null,
    service,resolveCurrentRole:async()=>role}));
  const headers={authorization:'Bearer '+await issueAccessToken({organizationId:org,userId:randomUUID(),role},secret)};
  const created=await app.inject({method:'POST',url:'/v1/flows',headers,payload:{name:'Teste',graph}});
  expect(created.statusCode).toBe(201);
  expect(created.json().graph.nodes[1].data.knowledge.text).toBe('Apenas para editores');
  for(const current of ['VIEWER','OWNER'] as const){
    role=current;
    const page=await app.inject({url:'/v1/flows',headers});
    const one=await app.inject({url:'/v1/flows/'+id,headers});
    for(const result of [one.json(),page.json().data[0]]){
      expect(result.graph.nodes[1].data.content).toBe('{{message}}');
      expect(result.graph.nodes[1].data.knowledge?.text).toEqual(role==='OWNER'?'Apenas para editores':undefined);
    }
  }
 }finally{await app.close()}
});

it.each([false,true])('protege a base nas quatro leituras delegadas (edição=%s)',async canEdit=>{
 const f=serviceFixture(),id=randomUUID(),app=appForTest(),graph=draft(f.org,id);
 const base=f.query.getMockImplementation()!;
 const row={id,organizationId:f.org,name:'Flow',lifecycleStatus:'DRAFT',draftGraph:graph,draftRevision:1,
   activeVersion:1,updatedAt:new Date()};
 const version={automationId:id,organizationId:f.org,version:1,graph,checksum:'a'.repeat(64),publishedAt:new Date()};
 if(canEdit){f.credential.scopes.push('flow:edit');f.mapping.scopes.push('flow:edit');}
 let admin=true;
 f.adapter.introspect.mockImplementation(async request=>({...request,member:true,accountActive:true,featureEnabled:true,role:admin?'administrator':'agent'}));
 f.query.mockImplementation(async(sql,values=[])=>{
  if(sql.startsWith('SELECT delegation_scope_revision'))return{rows:[{delegation_scope_revision:1}],rowCount:1};
  if(sql.startsWith('SELECT * FROM automation_definition_scopes'))return{rows:[f.mapping],rowCount:1};
  if(/from automation_definitions/i.test(sql))return{rows:[row],rowCount:1};
  if(/from automation_versions/i.test(sql))return{rows:[version],rowCount:1};
  return base(sql,values);
 });
 try{
  const issued=await f.service.issueNativeSession(f.access,{...f.input,scopes:[...f.mapping.scopes]});
  await app.register(async scope=>registerFlowDelegationRoutes(scope,{jwtSecret:secret,authenticateApiKey:async()=>null,
   resolveCurrentRole:async()=>null,resolveFlowSession:async()=>f.org,service:f.service}));
  const get=async(path:string)=>{
   const result=await app.inject({url:'/v1/delegated-flows'+path,headers:{authorization:'Bearer '+issued.token}});
   expect(result.statusCode,result.body).toBe(200);
   return result.json();
  };
  for(const isAdmin of [true,false]){
   admin=isAdmin;
   const page=await get(''),one=await get('/'+id),history=await get('/'+id+'/versions'),recent=await get('/'+id+'/versions-page');
   for(const view of [page.data[0].draft.graph,one.draft.graph,history.data[0].graph,recent.data[0].graph]){
    expect(view.nodes[1].data.content).toBe('{{message}}');
    expect(view.nodes[1].data.knowledge?.text).toEqual(canEdit&&isAdmin?'Apenas para editores':undefined);
   }
  }
  expect(graph.nodes[1]!.data.knowledge).toBeDefined();
 }finally{await app.close()}
});
