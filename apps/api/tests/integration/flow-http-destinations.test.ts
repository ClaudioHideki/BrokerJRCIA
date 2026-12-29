import {randomBytes,randomUUID} from 'node:crypto';
import {it,expect,vi} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createCredentialService,createCredentialVault} from '../../src/modules/automation-integrations/credentials.js';
import {createCredentialTester} from '../../src/modules/automation-integrations/credential-tester.js';
import {createAutomationHttpEffectDispatcher} from '../../src/modules/automations/http-effect.js';
import {assertHttpQueryPolicies,readHttpCredentialCatalog} from '../../src/modules/automations/http-query-policy.js';

it('restricts all four HTTP authentication profiles to the tenant, revision and base path in PostgreSQL',async()=>{
 const lab=await attendanceDatabase();
 try{
  const {org,automation}=await seedAttendanceTenant(lab.database);
  const other=await seedAttendanceTenant(lab.database);
  const service=createCredentialService({transact:lab.transact,vault:createCredentialVault(JSON.stringify({1:randomBytes(32).toString('base64')})),tester:createCredentialTester()});
  const origin='https://erp.example.com',baseUrl=origin+'/api/v2';
  const profiles=[
   {type:'HTTP_HEADER',secret:{name:'X-API-Key',value:'synthetic-sample'}},
   {type:'BEARER',secret:{token:'synthetic-sample'}},
   {type:'BASIC',secret:{username:'sample',password:'synthetic-sample'}},
   {type:'HTTP_HEADER',secret:{headers:{'X-Client-ID':'synthetic-id','X-Client-Secret':'synthetic-sample'}}},
  ] as const;
  const request=vi.fn(async()=>({status:200,headers:{},body:'{"ok":true}',bytes:11,outcome:'success' as const})),audit=vi.fn();
  const exec=createAutomationHttpEffectDispatcher({resolveCredential:service.resolve,request,audit});
  for(const {type,secret} of profiles){
   const metadata={allowedOrigins:[origin],baseUrl,...('headers' in secret?{customAuth:true}:{})};
   const created=await service.create(org,{name:'API '+randomUUID(),type,secret,metadata});
   const read=(includeBaseUrl:boolean)=>lab.transact(org,tx=>readHttpCredentialCatalog(tx,org,automation,{includeBaseUrl}));
   const page=await read(true);
   expect(page.data.find(r=>r.id===created.id)).toMatchObject({baseUrl});
   expect((await read(false)).data.find(r=>r.id===created.id)).not.toHaveProperty('baseUrl');
   await expect(service.resolve(other.org,created.id)).rejects.toMatchObject({code:'CREDENTIAL_NOT_FOUND'});
   const policy={httpConfigVersion:1,method:'GET',credentialId:created.id,credentialRevision:1,target:'result',url:baseUrl+'/items',timeoutMs:3000,maxResponseBytes:16384,retryAttempts:0,queryParameters:{page:'1'}};
   const publish=()=>lab.transact(org,tx=>assertHttpQueryPolicies(tx,org,{root:{automationId:automation,version:1,graph:{nodes:[{id:'example',type:'http',data:policy}]}}} as any));
   const dispatch=()=>exec.dispatch({id:randomUUID(),organizationId:org,payload:policy} as any);
   await publish();
   expect((await dispatch()).kind).toBe('SENT');
   policy.url=baseUrl+'-unrelated/items';
   await expect(publish()).rejects.toThrow();
   expect((await dispatch()).kind).toBe('FAILED');
   policy.url=baseUrl+'/items';
   await service.rotate(org,created.id,{revision:1,secret});
   await expect(publish()).rejects.toThrow();
   expect((await dispatch()).kind).toBe('FAILED');
   expect(JSON.stringify([created,page,audit.mock.calls])).not.toContain('synthetic-sample');
  }
  expect(request).toHaveBeenCalledTimes(profiles.length);
  const tester={models:vi.fn(async()=>['gpt-5.4-mini']),test:vi.fn(async()=>{})};
  const managed=createCredentialService({transact:lab.transact,vault:createCredentialVault(JSON.stringify({1:randomBytes(32).toString('base64')})),tester});
  const selected=await managed.create(org,{name:'OpenAI · gpt-6-luna',type:'AI_PROVIDER',metadata:{openaiModel:'gpt-6-luna'},secret:{apiKey:'synthetic-sample',baseUrl:'https://api.openai.com'}});
  const id=selected.id,revision=1,model='gpt-5.4-mini';
  const sealed=async()=> (await lab.database.pool.query('select encrypted_secret from automation_credentials where id=$1',[id])).rows[0].encrypted_secret;
  const original=await sealed();
  await expect(managed.listOpenAIModels(other.org,id)).rejects.toMatchObject({code:'CREDENTIAL_NOT_FOUND'});
  expect(await managed.listOpenAIModels(org,id)).toEqual({models:[model],revision});
  tester.test.mockRejectedValueOnce(Error('synthetic-sample'));
  await expect(managed.changeOpenAIModel(org,id,{revision,model})).rejects.toThrow('CREDENTIAL_OPENAI_TEST_FAILED');
  const changed=await managed.changeOpenAIModel(org,id,{revision,model});
  expect(changed).toMatchObject({revision:2,name:'OpenAI · gpt-5.4-mini',metadata:{openaiModel:model}});
  expect(changed.lastTestedAt).toBeTruthy();
  expect(await sealed()).toBe(original);
  expect(JSON.stringify(changed)).not.toContain('synthetic');
  await expect(managed.changeOpenAIModel(org,id,{revision,model})).rejects.toMatchObject({code:'CREDENTIAL_CHANGED'});
  expect(tester.test).toHaveBeenCalledTimes(2);
  expect(tester.models).toHaveBeenCalledTimes(1);
 }finally{await lab.dispose()}
},120000);
