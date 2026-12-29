import {expect,it} from 'vitest';
import {parseHttpCredentialBaseUrl,matchesHttpCredentialBaseUrl} from '../src/automation-http-query.js';
import {isHttpCredentialHeaderName} from '../src/custom-auth.js';

const origin='https://api.example.org:8443',baseUrl=origin+'/erp/v2';
it('normalizes an API path and preserves ports and case-sensitive segments',()=>{
  expect(parseHttpCredentialBaseUrl(' https://API.example.org:8443/erp/v2/ ')).toEqual({origin,baseUrl});
  expect(parseHttpCredentialBaseUrl(origin+'/')).toEqual({origin,baseUrl:origin});
  expect(matchesHttpCredentialBaseUrl(baseUrl,baseUrl)).toBe(true);
  expect(matchesHttpCredentialBaseUrl(baseUrl,baseUrl+'/clientes/42')).toBe(true);
  for(const other of [baseUrl+'0',origin+'/erp/v1',origin+'/ERP/v2',baseUrl+'/%2e%2e/path',baseUrl+'//other',
    baseUrl+'?token=foo',baseUrl+'/../other',baseUrl.replace('8443','8444'),baseUrl+'/x%252fy']){
    expect(matchesHttpCredentialBaseUrl(baseUrl,other)).toBe(false);
  }
});
it.each(['https://user:password@api.example.com/','http://api.example.com','https://localhost','https://[::1]',
  'https://127.0.0.1','https://api.example.org./v2',baseUrl+'/../x',baseUrl+'?x=y',baseUrl+'#test',
  baseUrl+'/%2e%2e',baseUrl+'/a;b',baseUrl+'\\other',baseUrl+'/{{text}}'])('rejects unsafe API URLs %s',value=>{
  expect(()=>parseHttpCredentialBaseUrl(value)).toThrow();
});
it('allows common API token headers and keeps transport control out of the vault',()=>{
  for(const name of ['token','X-API-Key','appKey','Ocp-Apim-Subscription-Key','Authorization','X-Auth-Token'])
    expect(isHttpCredentialHeaderName(name)).toBe(true);
  for(const name of ['Cookie','Host','Proxy-Authorization','X-Forwarded-Token','Authorization-Bemtevi','x\nkey','__proto__'])
    expect(isHttpCredentialHeaderName(name)).toBe(false);
});
