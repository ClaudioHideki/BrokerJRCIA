import {describe,expect,it,vi} from 'vitest';
import {issueAccessToken} from '@jrc/security';
import {buildApp} from '../../src/app.js';
import type {AutomationService,createExecutionService} from '../../src/modules/automations/service.js';
import type {FlowAuthors} from '../../src/modules/automations/flow-authors.js';
import {AutomationError} from '../../src/modules/automations/service.js';
const org='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const secret='synthetic-flow-test-secret-32-characters-min';
describe('Acesso de autoria no console',()=>{
 it('oculta bases nas três leituras sem alterar a versão ou o rascunho para quem edita',async()=>{
  let role:'VIEWER'|'OPERATOR'|'OWNER'|'ADMIN'='VIEWER';
  let grant:'READ'|'EDIT'|'PUBLISH'='READ';
  const graph={nodes:[
   {id:'a',type:'ai-generate',data:{content:'{{message}}',knowledge:{text:'Referência exclusiva',personality:'Sintética'}}},
   {id:'b',type:'message',data:{text:'Olá'}},
  ],edges:[{source:'a',target:'b'}]};
  const draft={id,name:'Bot',draft:{revision:2,graph}};
  const service={list:async()=>({data:[draft],nextCursor:'page2'}),get:async()=>draft,
   versions:async()=>({data:[{version:1,graph}]})} as unknown as AutomationService;
  const authors={get:async()=>grant} as unknown as FlowAuthors;
  const app=buildApp({nodeEnv:'test',passwordVerifierInitializer:async()=>({verifyPasswordOrDummy:async()=>false}),automations:{
   jwtSecret:secret,authenticateApiKey:async()=>null,resolveCurrentRole:async()=>role,service,authors,executions:{} as ReturnType<typeof createExecutionService>}});
  try{
   const headers={authorization:'Bearer '+await issueAccessToken({organizationId:org,userId:actor,role:'OWNER'},secret)};
   const get=async(path:string)=>{
    const response=await app.inject({method:'GET',url:'/v1/automations'+path,headers});
    expect(response.statusCode).toBe(200);
    return response.json();
   };
   for(const [current,level,access] of [
    ['VIEWER','PUBLISH',false],['OPERATOR','READ',false],['OPERATOR','EDIT',true],
    ['OPERATOR','PUBLISH',true],['ADMIN','READ',true],['OWNER','READ',true],
   ] as const){
    role=current;grant=level;
    const page=await get(''),one=await get('/'+id),history=await get('/'+id+'/versions');
    expect(page.nextCursor).toBe('page2');
    expect(one.draft.revision).toBe(2);
    expect(history.data[0].version).toBe(1);
    for(const value of [page.data[0].draft.graph,one.draft.graph,history.data[0].graph]){
     expect(value.nodes[0].data.content).toBe('{{message}}');
     expect(value.nodes[1].data.text).toBe('Olá');
     if(access)expect(value.nodes[0].data.knowledge.text).toBe('Referência exclusiva');
     else expect(value.nodes[0].data).not.toHaveProperty('knowledge');
    }
   }
   expect(graph.nodes[0]!.data.knowledge).toBeDefined();
  }finally{await app.close()}
 });
 it.each(['OWNER','ADMIN'] as const)('respeita revogação no serviço transacional para %s',async role=>{
  const service={publish:async()=>({version:2})} as unknown as AutomationService;
  const authors={scoped:(tenant:string,user:string,permission:string)=>{
    if(tenant!==org||user!==actor||permission!=='PUBLISH')throw Error('unexpected scope');
    return {publish:async()=>{throw new AutomationError('FORBIDDEN',403)}};
  }} as unknown as FlowAuthors;
  const app=buildApp({nodeEnv:'test',passwordVerifierInitializer:async()=>({verifyPasswordOrDummy:async()=>false}),automations:{
   jwtSecret:secret,authenticateApiKey:async()=>null,resolveCurrentRole:async()=>role,service,authors,executions:{} as ReturnType<typeof createExecutionService>}});
  try{
   const headers={authorization:'Bearer '+await issueAccessToken({organizationId:org,userId:actor,role},secret),'idempotency-key':id};
   const response=await app.inject({method:'POST',url:'/v1/automations/'+id+'/publish',headers,payload:{revision:1}});
   expect(response.statusCode).toBe(403);
  }finally{await app.close()}
 });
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
