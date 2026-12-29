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
 }finally{await lab.dispose()}
},120000);
