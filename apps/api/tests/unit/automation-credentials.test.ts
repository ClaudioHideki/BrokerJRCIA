import { describe,expect,it,vi } from 'vitest';
import {createCredentialTester} from '../../src/modules/automation-integrations/credential-tester.js';
import type { TenantTransaction } from '../../src/db/tenant-transaction.js';
import { CredentialError,createCredentialService,createCredentialVault,createPostgresCredentialRepository,type CredentialRepository,type CredentialRow } from '../../src/modules/automation-integrations/credentials.js';
import {assertAiCredentialPolicy} from '../../src/modules/automations/ai-policy.js';

const org='92776cb0-bcba-45c0-98a3-2937fefdfdaf',key=Buffer.alloc(32,7).toString('base64');
function fixture(testBudget?:Parameters<typeof createCredentialService>[0]['testBudget']){const rows=new Map<string,CredentialRow>();const repository:CredentialRepository={
 list:async()=>[...rows.values()],get:async(_tx,_org,id)=>rows.get(id)??null,
 insert:async(_tx,value)=>{const row={id:value.id,organizationId:value.org,name:value.name,type:value.type,encryptedSecret:value.encrypted,keyVersion:value.keyVersion,fingerprint:value.fingerprint,metadata:value.metadata,status:'ACTIVE' as const,revision:1,lastTestedAt:null,createdAt:new Date('2026-09-21T12:00:00Z'),updatedAt:new Date('2026-09-21T12:00:00Z')};rows.set(row.id,row);return row;},
 rotate:async(_tx,value)=>{const row=rows.get(value.id);if(!row||row.revision!==value.revision)return null;const next={...row,encryptedSecret:value.encrypted,keyVersion:value.keyVersion,fingerprint:value.fingerprint,revision:row.revision+1};rows.set(row.id,next);return next;},
 revoke:async(_tx,_org,id,revision)=>{const row=rows.get(id);if(!row||row.revision!==revision)return null;const next={...row,encryptedSecret:null,status:'REVOKED' as const,revision:row.revision+1};rows.set(id,next);return next;},
 tested:async(_tx,_org,id)=>{const row=rows.get(id)!;const next={...row,lastTestedAt:new Date()};rows.set(id,next);return next;},
 };let transactions=0;const tester={test:vi.fn(async():Promise<void>=>undefined)},service=createCredentialService({transact:async(_org,work)=>{transactions++;try{return await work({} as TenantTransaction);}finally{transactions--;}},vault:createCredentialVault(JSON.stringify({1:key})),repository,tester,...(testBudget?{testBudget}:{})});return {service,rows,tester,get transactions(){return transactions;}};}
describe('credential vault',()=>{
 it('enforces the distributed organization budget before decrypting or opening a connection',async()=>{const consume=vi.fn(async()=>({allowed:false,count:11,remaining:0,retryAfterMs:1000,released:false}));const h=fixture({store:{kind:'redis',consume},secret:'test-secret-with-at-least-32-bytes'});await expect(h.service.test(org,'unknown')).rejects.toMatchObject({code:'CREDENTIAL_TEST_RATE_LIMITED',statusCode:429});expect(consume).toHaveBeenCalledWith(expect.stringMatching(/^identity:[a-f0-9]{64}$/),10,60000);expect(h.tester.test).not.toHaveBeenCalled();});
 it('fails closed when the distributed credential budget is unavailable',async()=>{const consume=vi.fn(async()=>{throw new Error('offline');});const h=fixture({store:{kind:'redis',consume},secret:'test-secret-with-at-least-32-bytes'});await expect(h.service.test(org,'unknown')).rejects.toMatchObject({code:'CREDENTIAL_TEST_UNAVAILABLE',statusCode:503});expect(h.tester.test).not.toHaveBeenCalled();});
 it('releases the tenant database connection during remote testing',async()=>{const h=fixture(),created=await h.service.create(org,{name:'External',type:'BEARER',secret:{token:'fake'},metadata:{}});h.tester.test.mockImplementation(async()=>{expect(h.transactions).toBe(0);});await h.service.test(org,created.id);expect(h.rows.get(created.id)?.lastTestedAt).not.toBeNull();});
 it('does not mark a rotated credential as tested with an old secret',async()=>{const h=fixture(),created=await h.service.create(org,{name:'External',type:'BEARER',secret:{token:'fake'},metadata:{}});h.tester.test.mockImplementation(async()=>{await h.service.rotate(org,created.id,{revision:1,secret:{token:'new'}});});await expect(h.service.test(org,created.id)).rejects.toMatchObject({code:'CREDENTIAL_CHANGED',statusCode:409});expect(h.rows.get(created.id)?.lastTestedAt).toBeNull();});
 it('limits concurrent external tests per organization and releases its slot after completion',async()=>{const h=fixture(),created=await h.service.create(org,{name:'External',type:'BEARER',secret:{token:'fake'},metadata:{}});let finish!:()=>void;let entered!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;});h.tester.test.mockImplementation(()=>{entered();return new Promise<void>(resolve=>{finish=resolve;});});const first=h.service.test(org,created.id);await ready;await expect(h.service.test(org,created.id)).rejects.toMatchObject({code:'CREDENTIAL_TEST_BUSY',statusCode:429});finish();await first;h.tester.test.mockResolvedValue(undefined);await expect(h.service.test(org,created.id)).resolves.toHaveProperty('lastTestedAt');});
 it('returns metadata but never encrypted material or the secret',async()=>{const h=fixture(),created=await h.service.create(org,{name:'Meta',type:'BEARER',secret:{token:'canary-never-return'},metadata:{provider:'meta'}});expect(JSON.stringify(created)).not.toContain('canary');expect(JSON.stringify(created)).not.toContain('encrypted');const row=h.rows.get(created.id)!;expect(row.encryptedSecret).not.toContain('canary');await h.service.test(org,created.id);expect(h.tester.test).toHaveBeenCalledWith('BEARER',{token:'canary-never-return'},{provider:'meta'});});
 it('binds ciphertext to tenant, type and record through AAD',async()=>{const vault=createCredentialVault(JSON.stringify({1:key})),sealed=vault.seal(org,'BEARER','11111111-2222-4333-8444-555555555555',{token:'secret'}),row={organizationId:org,type:'BEARER',id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',keyVersion:1,status:'ACTIVE',encryptedSecret:sealed.encrypted} as CredentialRow;expect(()=>vault.open(row)).toThrow('INTEGRATION_SECRET_UNAVAILABLE');});
 it('deletes ciphertext on revocation',async()=>{const h=fixture(),created=await h.service.create(org,{name:'Banco',type:'POSTGRES',secret:{url:'postgres://example'},metadata:{}});await h.service.revoke(org,created.id,created.revision);expect(h.rows.get(created.id)?.encryptedSecret).toBeNull();});
});

describe('encrypted HTTP custom authentication',()=>{
 const metadata={customAuth:true,allowedOrigins:['https://api.ksys.net.br']};
 const headers={Authorization:'Bearer canary.A','Authorization-Bemtevi':'Bearer canary.B'};
 const input={name:'KSYS Helpdesk',type:'HTTP_HEADER' as const,metadata,secret:{headers}};
 it('stores the pair atomically and resolves only within its owning tenant',async()=>{
  const h=fixture(),created=await h.service.create(org,input);
  expect(created.metadata).toEqual(metadata);
  expect(JSON.stringify([created,await h.service.list(org),h.rows.get(created.id)])).not.toContain('canary');
  await expect(h.service.resolve(org+'x',created.id)).rejects.toMatchObject({code:'CREDENTIAL_NOT_FOUND'});
  const resolved=await h.service.resolve(org,created.id);
  expect(resolved.secret).toEqual({headers:{authorization:'Bearer canary.A','authorization-bemtevi':'Bearer canary.B'}});
  await expect(createCredentialTester().test('HTTP_HEADER',resolved.secret,metadata)).resolves.toBeUndefined();
  const changed=await h.service.rotate(org,created.id,{revision:1,secret:{headers:{...headers,Authorization:'Bearer canary.C'}}});
  expect(changed.revision).toBe(2);
  expect((await h.service.resolve(org,created.id)).secret).toEqual({headers:{authorization:'Bearer canary.C','authorization-bemtevi':'Bearer canary.B'}});
  await expect(h.service.rotate(org,created.id,{revision:1,secret:input.secret})).rejects.toMatchObject({code:'CREDENTIAL_CHANGED'});
  await h.service.revoke(org,created.id,2);
  await expect(h.service.resolve(org,created.id)).rejects.toThrow('CREDENTIAL_REVOKED');
 });
 it('rejects unsafe metadata, mixed types and incomplete pairs before storing secrets',async()=>{
  const h=fixture();
  for(const invalid of [{...input,metadata:{...metadata,authorization:'canary'}},{...input,metadata:{}},
    {...input,metadata:{...metadata,customAuth:false}},{...input,type:'BEARER' as const},
    {...input,secret:{name:'authorization',value:'canary'}},{...input,secret:{headers:{...headers,Host:'foo'}}}]){
   await expect(h.service.create(org,invalid)).rejects.toMatchObject({code:'CREDENTIAL_CUSTOM_AUTH_INVALID'});
  }
  expect(h.rows.size).toBe(0);
  await expect(createCredentialTester().test('HTTP_HEADER',{headers:{Authorization:'Bearer canary'}},metadata))
    .rejects.toMatchObject({code:'CREDENTIAL_CUSTOM_AUTH_INVALID'});
 });
 it('prevents retargeting, partial replacement and changing between legacy and custom via rotation',async()=>{
  const h=fixture(),created=await h.service.create(org,input);
  await expect(h.service.updateHttpPolicy(org,created.id,{revision:1,allowedOrigins:['https://other.example.org']}))
   .rejects.toMatchObject({code:'CREDENTIAL_CUSTOM_AUTH_ORIGIN_FIXED'});
  for(const secret of [{name:'authorization',value:'canary'},{headers:{Authorization:'Bearer canary'}}]){
   await expect(h.service.rotate(org,created.id,{revision:1,secret})).rejects.toMatchObject({code:'CREDENTIAL_CUSTOM_AUTH_INVALID'});
  }
  const legacy=await h.service.create(org,{type:'HTTP_HEADER',name:'Legacy',metadata:{allowedOrigins:metadata.allowedOrigins},secret:{name:'X-Key',value:'original'}});
  await expect(h.service.rotate(org,legacy.id,{revision:1,secret:input.secret})).rejects.toMatchObject({code:'CREDENTIAL_CUSTOM_AUTH_INVALID'});
  expect((await h.service.resolve(org,legacy.id)).secret).toEqual({name:'X-Key',value:'original'});
  expect(await h.service.get(org,created.id)).toEqual(created);
 });
});

describe('tenant HTTP connections with a fixed API base',()=>{
 const origin='https://erp.example.org',baseUrl=origin+'/api/v3';
 const metadata={allowedOrigins:[origin],baseUrl};
 it.each([
  {type:'BEARER',secret:{token:'canary-bearer'}},
  {type:'HTTP_HEADER',secret:{name:'X-API-Key',value:'canary-key'}},
  {type:'BASIC',secret:{username:'user',password:'canary-password'}},
  {type:'HTTP_HEADER',secret:{headers:{'x-api-key':'canary-header'}},customAuth:true},
 ] as const)('keeps secrets private on create, list and rotate for $type',async input=>{
  const h=fixture();
  const props='customAuth' in input?{...metadata,customAuth:true}:metadata;
  const saved=await h.service.create(org,{name:'ERP',type:input.type,secret:input.secret,metadata:props});
  expect(saved.metadata).toEqual(props);
  expect(JSON.stringify(await h.service.list(org))).not.toContain('canary');
  expect((await h.service.resolve(org,saved.id)).secret).toEqual(input.secret);
  await expect(h.service.rotate(org,saved.id,{revision:1,secret:{unrelated:'canary'}})).rejects.toThrow();
  await expect(h.service.updateHttpPolicy(org,saved.id,{revision:1,allowedOrigins:['https://other.test']})).rejects.toThrow();
  await expect(h.service.rotate(org,saved.id,{revision:1,secret:input.secret})).resolves.toMatchObject({revision:2,metadata:props});
 });
 it('rejects ambiguous metadata, unsafe headers and out-of-scope bases',async()=>{
  const h=fixture();
  for(const invalid of [{...metadata,other:'hidden'},{...metadata,baseUrl:origin+'/a/../b'},
     {...metadata,baseUrl:'https://other.test'},{...metadata,allowedOrigins:[origin,'https://other.test']}]){
   await expect(h.service.create(org,{name:'ERP',type:'BEARER',metadata:invalid,secret:{token:'safe'}})).rejects.toThrow();
  }
  for(const name of ['Cookie','Host','Authorization-Bemtevi','Proxy-Authorization','Set-Cookie']){
   await expect(h.service.create(org,{name:'ERP',type:'HTTP_HEADER',metadata,secret:{name,value:'canary'}})).rejects.toThrow();
  }
  expect(h.rows.size).toBe(0);
 });
});

describe('managed OpenAI credentials',()=>{
 const secret={baseUrl:'https://api.openai.com',apiKey:'canary-test-only'};
 const profile={name:'OpenAI',type:'AI_PROVIDER' as const,secret,metadata:{openaiModel:'gpt-6-luna'}};
 const manual={models:[{name:'other',inputMicrosPerMillion:1,outputMicrosPerMillion:1}],monthlyCostMicros:10};
 it.each([
  ['gpt-6-luna',100000,500000],
  ['gpt-6.1-terra',1000000,5000000],
  ['gpt-6.2-sol',2000000,10000000],
  ['gpt-6.3-astra',8000000,40000000],
  ['gpt-6.2-astra',8000000,40000000],
  ['gpt-6.1-sol',2000000,10000000],
  ['gpt-6-astra',10000000,50000000],
  ['gpt-6-sol',2000000,10000000],
  ['gpt-5.6-luna',200000,1200000],
  ['gpt-5.6-terra',2000000,12000000],
  ['gpt-5.6-sol',5000000,30000000],
  ['gpt-5.5',5000000,30000000],
  ['gpt-5.4',2500000,15000000],
  ['gpt-5.4-mini',750000,4500000],
  ['gpt-5.2',1750000,14000000],
 ] as const)('generates only the selected text and audio policies for %s',async(openaiModel,inputMicrosPerMillion,outputMicrosPerMillion)=>{
  const h=fixture(),created=await h.service.create(org,{...profile,metadata:{openaiModel}});
  expect(created.metadata).toEqual({openaiModel,aiPolicy:{monthlyCostMicros:Number.MAX_SAFE_INTEGER,models:[
   {name:openaiModel,inputMicrosPerMillion,outputMicrosPerMillion},
   {name:'gpt-transcribe',inputMicrosPerMillion:0,outputMicrosPerMillion:0},
   {name:'gpt-audio-1.5',inputMicrosPerMillion:0,outputMicrosPerMillion:0},
  ]}});
  expect((await h.service.list(org)).data).toEqual([created]);
  expect(assertAiCredentialPolicy(org,{aiConfigVersion:1,credentialId:created.id,credentialRevision:1,
    operation:'summarize',model:openaiModel,content:'Resumo',target:'resumo',timeoutMs:1000,maxOutputTokens:100,
    maxResponseBytes:2048,maxCostMicros:1},created).model.name).toBe(openaiModel);
  expect(await h.service.resolve(org,created.id)).toMatchObject({secret,metadata:created.metadata});
  expect(JSON.stringify(created)).not.toContain('canary');
  await expect(h.service.updateAiPolicy(org,created.id,{revision:1,...manual})).rejects.toMatchObject({code:'CREDENTIAL_AI_POLICY_MANAGED',statusCode:409});
 });
 it.each(['gpt-4.1-mini','gpt-4.1'])('preserves existing %s but refuses new registrations',async openaiModel=>{
  const h=fixture();
  await expect(h.service.create(org,{...profile,metadata:{openaiModel}})).rejects.toThrow('CREDENTIAL_OPENAI_INVALID');
  const existing=await h.service.create(org,profile);
  h.rows.get(existing.id)!.metadata={openaiModel};
  expect((await h.service.get(org,existing.id)).metadata.openaiModel).toBe(openaiModel);
  expect((await h.service.rotate(org,existing.id,{revision:1,secret})).metadata.openaiModel).toBe(openaiModel);
  expect((await h.service.resolve(org,existing.id)).metadata.openaiModel).toBe(openaiModel);
 });
 it('only propagates a known retirement code, without recording a successful access test',async()=>{
  const h=fixture(),created=await h.service.create(org,profile);
  h.tester.test.mockRejectedValueOnce(new CredentialError('CREDENTIAL_OPENAI_DEPRECATED'));
  await expect(h.service.test(org,created.id)).rejects.toThrow('CREDENTIAL_OPENAI_DEPRECATED');
  expect((await h.service.get(org,created.id)).lastTestedAt).toBeNull();
 });
 it.each(['','/','/v1','/v1/'])('normalizes %s and retains the model on key rotation',async path=>{
  const h=fixture(),input={...secret,baseUrl:secret.baseUrl+path};
  const created=await h.service.create(org,{...profile,secret:input});
  expect((await h.service.resolve(org,created.id)).secret).toEqual(secret);
  const rotated=await h.service.rotate(org,created.id,{revision:1,secret:{...input,apiKey:'canary-rotated'}});
  expect(rotated).toMatchObject({metadata:created.metadata,revision:2});
  expect(JSON.stringify(rotated)).not.toContain('canary');
  expect(await h.service.resolve(org,created.id)).toMatchObject({metadata:created.metadata,secret:{...secret,apiKey:'canary-rotated'}});
  await expect(h.service.rotate('another',created.id,{revision:2,secret})).rejects.toMatchObject({code:'CREDENTIAL_NOT_FOUND'});
  await expect(h.service.resolve('another',created.id)).rejects.toMatchObject({code:'CREDENTIAL_NOT_FOUND'});
  await expect(h.service.rotate(org,created.id,{revision:1,secret})).rejects.toMatchObject({code:'CREDENTIAL_CHANGED'});
 });
 it('rejects unsupported models, ambiguous policy or extraneous metadata instead of downgrading to manual',async()=>{
  const h=fixture();
  for(const metadata of [{openaiModel:'typo'},{openaiModel:null,aiPolicy:manual},{...profile.metadata,aiPolicy:manual},{...profile.metadata,apiKey:'canary'}]){
   await expect(h.service.create(org,{...profile,metadata})).rejects.toMatchObject({code:'CREDENTIAL_OPENAI_INVALID',statusCode:422});
  }
  expect(h.rows.size).toBe(0);
 });
 it('rejects off-scope URLs and invalid keys on both create and rotate',async()=>{
  const h=fixture(),created=await h.service.create(org,profile);
  for(const invalid of [
   ...['http://api.openai.com','https://api.openai.com.invalid','https://other@api.openai.com','https://api.openai.com/v1/other','https://api.openai.com?secret','https://api.openai.com/#v1','https://api.openai.com:8443'].map(baseUrl=>({...secret,baseUrl})),
   ...['','a b',' a','a\n','a\r\nheader','\tb'].map(apiKey=>({...secret,apiKey})),
   {...secret,provider:'uncontrolled'},
  ]){
   await expect(h.service.create(org,{...profile,secret:invalid})).rejects.toMatchObject({code:'CREDENTIAL_OPENAI_INVALID'});
   await expect(h.service.rotate(org,created.id,{secret:invalid,revision:1})).rejects.toMatchObject({code:'CREDENTIAL_OPENAI_INVALID'});
  }
  expect(await h.service.get(org,created.id)).toEqual(created);
 });
 it('does not expose provider failures or mark a failed test as verified',async()=>{
  const h=fixture(),created=await h.service.create(org,profile);
  h.tester.test.mockRejectedValueOnce(new Error('provider canary'));
  await expect(h.service.test(org,created.id)).rejects.toMatchObject({message:'CREDENTIAL_OPENAI_TEST_FAILED',statusCode:422});
  expect((await h.service.get(org,created.id)).lastTestedAt).toBeNull();
  const tested=await h.service.test(org,created.id);
  expect(tested.lastTestedAt).not.toBeNull();
  expect(tested.metadata).toEqual(created.metadata);
  expect(JSON.stringify(tested)).not.toContain('canary');
 });
 it('retains a manual provider with its own endpoint and existing policy',async()=>{
  const h=fixture(),legacy={...secret,baseUrl:'https://legacy.invalid/v1',provider:'legacy'};
  const created=await h.service.create(org,{...profile,metadata:{aiPolicy:manual},secret:legacy});
  expect(created.metadata).toEqual({aiPolicy:manual});
  expect(await h.service.resolve(org,created.id)).toMatchObject({metadata:created.metadata,secret:legacy});
 });
 it('invalidates proof of access to the previous key on managed rotation in PostgreSQL',async()=>{
  const query=vi.fn(async()=>({rows:[]}));
  await createPostgresCredentialRepository().rotate({query} as unknown as TenantTransaction,{org,id:'record',revision:1,keyVersion:1,encrypted:'ciphertext',fingerprint:'digest'});
  expect(query).toHaveBeenCalledWith(expect.stringMatching(/last_tested_at\s*=\s*case when \(type='AI_PROVIDER' and metadata \? 'openaiModel'\) or \(type='HTTP_HEADER' and metadata \? 'customAuth'\) or metadata \? 'baseUrl' then null else last_tested_at end/i),expect.any(Array));
 });
});
