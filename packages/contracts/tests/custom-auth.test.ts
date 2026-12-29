import {describe,expect,it} from 'vitest';
import {parseCustomAuthHeaders,parseCustomAuthJson} from '../src/custom-auth.js';

const ksys=['https://api.ksys.net.br'];
const other=['https://api.example.org'];
const pair={Authorization:'Bearer TEST.api','Authorization-Bemtevi':'Bearer TEST.company'};
describe('custom HTTP authentication',()=>{
 it('reads n8n headers once, canonicalizes their names and preserves the two Bearer values',()=>{
  const expected={authorization:pair.Authorization,'authorization-bemtevi':pair['Authorization-Bemtevi']};
  expect(parseCustomAuthJson(JSON.stringify({headers:pair},null,2),ksys)).toEqual(expected);
  expect(parseCustomAuthHeaders({headers:expected},ksys)).toEqual(expected);
 });
 it('supports unrelated providers and does not mangle the contents',()=>{
  const headers={'X-Api-Key':'abc:123==','App-Token':'key" : yes','X-Tenant-Id':'123',token:'abc'};
  expect(parseCustomAuthJson(JSON.stringify({headers}),other))
   .toEqual({'x-api-key':'abc:123==','app-token':'key" : yes','x-tenant-id':'123',token:'abc'});
 });
 it('accepts common API aliases and normalizes only the scheme of KSYS Bearers',()=>{
  expect(parseCustomAuthHeaders({headers:{ApiToken:'one',AppKey:'two',ClientSecret:'three',TenantId:'123'}},other))
   .toEqual({apitoken:'one',appkey:'two',clientsecret:'three',tenantid:'123'});
  expect(parseCustomAuthHeaders({headers:{Authorization:'bearer A.a','Authorization-Bemtevi':'BEARER B.b'}},ksys))
   .toEqual({authorization:'Bearer A.a','authorization-bemtevi':'Bearer B.b'});
 });
 it('rejects duplicate JSON keys including escaped keys and case variants without quoting secrets',()=>{
  for(const raw of ['{"headers":{"token":"one","token":"two"}}','{"headers":{"token":"one","to\\u006ben":"two"}}',
   '{"headers":{"token":"one","TOKEN":"two"}}','{"headers":{},"headers":{"token":"one"}}','{"headers":{"token":"private"']) {
   expect(()=>parseCustomAuthJson(raw,other)).toThrow(/^CUSTOM_AUTH_INVALID$/);
  }
 });
 it('locks the two KSYS values to their exact host and distinct Bearer tokens',()=>{
  for(const headers of [{...pair,'X-Token':'abc'},{Authorization:'Bearer A'},{...pair,Authorization:'Bearer TEST.company'},
   {...pair,Authorization:'Bearer Bearer a'},{...pair,Authorization:'raw'},{...pair,Authorization:'Bearer '+('x'.repeat(4097))}])
   expect(()=>parseCustomAuthHeaders({headers},ksys)).toThrow();
  for(const origins of [other,[],[...ksys,...other],['https://api.ksys.net.br.'],['https://api.ksys.net.br:444']])
   expect(()=>parseCustomAuthHeaders({headers:pair},origins)).toThrow();
 });
 it('limits scope and rejects embedded credentials outside the header envelope',()=>{
  for(const origins of [[],[...other,...ksys],['https://localhost'],['http://foo.com'],['https://x.org/path'],['https://user:x@api.example.org']])
   expect(()=>parseCustomAuthHeaders({headers:{token:'x'}},origins)).toThrow();
  for(const invalid of [null,{},[],{headers:{}},{headers:[['token','a']]},{headers:{token:'x'},qs:{}},{body:{key:'x'}},
   {headers:{token:null}},{headers:{token:' abc'}},{headers:{token:'{{data}}'}},{headers:{token:'value\nnewline'}},
   {headers:{token:'a'.repeat(8193)}},{headers:Object.fromEntries(Array.from({length:13},(_,i)=>['X-Token-'+i,'v']))}])
   expect(()=>parseCustomAuthHeaders(invalid,other)).toThrow();
 });
 it('forbids transport, routing, browser and prototype headers',()=>{
  for(const name of ['Host','Cookie','Set-Cookie','X-Forwarded-For','X-Real-Ip','X-Original-URL','Content-Type','Idempotency-Key',
   'X-Request-Id','X-HTTP-Method-Override','Forwarded','Proxy-Authorization','Transfer-Encoding','__proto__','constructor','a b'])
   expect(()=>parseCustomAuthHeaders({headers:{[name]:'v'}},other)).toThrow();
 });
});
