import {describe,expect,it,vi} from 'vitest';
import {issueAccessToken} from '@jrc/security';
import {buildApp} from '../../src/app.js';
import type {AutomationService,createExecutionService} from '../../src/modules/automations/service.js';
import type {FlowAuthors} from '../../src/modules/automations/flow-authors.js';
const org='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const secret='synthetic-flow-test-secret-32-characters-min';
describe('Acesso de autoria no console',()=>{
 it('o papel atual prevalece sobre o JWT e publicar não autoriza operar caixas',async()=>{
  let role:'OPERATOR'|'VIEWER'|'ADMIN'='OPERATOR',grant:'READ'|'EDIT'|'PUBLISH'='EDIT';
  const service={status:vi.fn(async()=>({canEdit:true,canPublish:true,canSimulate:true,enabled:true})),publish:vi.fn(async()=>({version:2})),simulate:vi.fn(async()=>({})),setArchived:vi.fn()} as unknown as AutomationService;
  const authors={list:vi.fn(async()=>({data:[]})),get:vi.fn(async()=>grant),scoped:vi.fn(()=>service),set:vi.fn()} as unknown as FlowAuthors;
  const app=buildApp({nodeEnv:'test',passwordVerifierInitializer:async()=>({verifyPasswordOrDummy:async()=>false}),automations:{
   jwtSecret:secret,authenticateApiKey:async()=>null,resolveCurrentRole:async()=>role,service,authors,executions:{} as ReturnType<typeof createExecutionService>}});
  try{
   const headers={authorization:'Bearer '+await issueAccessToken({organizationId:org,userId:actor,role:'OWNER'},secret),'idempotency-key':id};
   const list=()=>app.inject({method:'GET',url:'/v1/automations/authors',headers});
   const getStatus=()=>app.inject({method:'GET',url:'/v1/automations/status',headers});
   const post=(path:string,payload:object)=>app.inject({method:'POST',url:'/v1/automations/'+id+'/'+path,headers,payload});
   expect((await list()).statusCode).toBe(403);
   expect((await getStatus()).json()).toMatchObject({canEdit:true,canPublish:false,authorPermission:'EDIT'});
   expect((await post('simulate',{text:'Teste'})).statusCode).toBe(200);
   expect(authors.scoped).toHaveBeenCalledWith(org,actor,'EDIT');
   expect((await post('publish',{revision:1})).statusCode).toBe(403);
   grant='PUBLISH';
   expect((await post('publish',{revision:1})).statusCode).toBe(200);
   expect(authors.scoped).toHaveBeenCalledWith(org,actor,'PUBLISH');
   expect((await post('archive',{archived:true})).statusCode).toBe(403);
   expect((await post('bindings',{expectedOwnerRevision:0,channelId:id})).statusCode).toBe(403);
   grant='READ';
   expect((await post('simulate',{text:'Teste'})).statusCode).toBe(403);
   role='VIEWER';grant='PUBLISH';
   expect((await post('publish',{revision:1})).statusCode).toBe(403);
   role='ADMIN';
   expect((await list()).statusCode).toBe(200);
   expect(authors.list).toHaveBeenCalledWith(org,actor);
   expect(service.publish).toHaveBeenCalledTimes(1);
  }finally{await app.close()}
 });
});
