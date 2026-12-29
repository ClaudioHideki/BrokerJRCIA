import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCredentialTester } from '../../src/modules/automation-integrations/credential-tester.js';

const request=vi.hoisted(()=>vi.fn());
vi.mock('../../src/modules/automation-integrations/safe-http.js',()=>({createAutomationSafeHttp:()=>request}));

describe('OpenAI model access check',()=>{
 const secret={baseUrl:'https://api.openai.com/v1/',apiKey:'canary-test-only'};
 const metadata={openaiModel:'gpt-6.2-sol'};
 const check=()=>createCredentialTester().test('AI_PROVIDER',secret,metadata);
 beforeEach(()=>{request.mockReset()});
 it('lists only the reviewed models available for this project, skipping providers with shutdown dates',async()=>{
  request.mockResolvedValue({status:200,outcome:'success',body:JSON.stringify({data:[
   {id:'gpt-4.1'},{id:'gpt-5.4-mini',shutdown_date:null},{id:'gpt-5.2',shutdown_date:'2027-01-01'},
   {id:'gpt-5.4-mini'},{id:'canary-test-only'},null,
  ]})});
  await expect(createCredentialTester().models!(secret,metadata)).resolves.toEqual(['gpt-5.4-mini']);
  expect(request).toHaveBeenCalledWith(expect.objectContaining({method:'GET',url:'https://api.openai.com/v1/models',redirectLimit:0,retryAttempts:0}));
  request.mockRejectedValue(Error('canary-test-only'));
  await expect(createCredentialTester().models!(secret,metadata)).rejects.toThrow('CREDENTIAL_OPENAI_TEST_FAILED');
 });
 it('makes one read-only request for the exact model without generation or redirects',async()=>{
  request.mockResolvedValue({outcome:'success',status:200,body:JSON.stringify({id:metadata.openaiModel,object:'model'})});
  await expect(check()).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith({
   method:'GET',url:'https://api.openai.com/v1/models/gpt-6.2-sol',allowedOrigins:['https://api.openai.com'],
   headers:{authorization:'Bearer canary-test-only'},timeoutMs:5000,maxResponseBytes:256*1024,redirectLimit:0,retryAttempts:0,
  });
 });
 it('checks shutdown_date and falls back to the reviewed catalog when absent',async()=>{
  const result=(model:string,fields:Record<string,unknown>)=>request.mockResolvedValueOnce({outcome:'success',status:200,body:JSON.stringify({id:model,object:'model',...fields})});
  result(metadata.openaiModel,{shutdown_date:null});
  await expect(check()).resolves.toBeUndefined();
  result(metadata.openaiModel,{shutdown_date:'2027-04-11'});
  await expect(check()).rejects.toThrow('CREDENTIAL_OPENAI_DEPRECATED');
  result('gpt-4.1-mini',{});
  await expect(createCredentialTester().test('AI_PROVIDER',secret,{openaiModel:'gpt-4.1-mini'})).rejects.toThrow('CREDENTIAL_OPENAI_DEPRECATED');
 });
 it('fails closed without exposing response bodies, transport errors or rejected keys',async()=>{
  for(const body of ['canary','{}','null','{"id":"other"}','{"id":"gpt-4.1-mini","error":"canary"}']){
   request.mockResolvedValueOnce({outcome:'success',status:200,body});
   await expect(check()).rejects.toMatchObject({message:'CREDENTIAL_OPENAI_TEST_FAILED',statusCode:422});
  }
  request.mockResolvedValueOnce({outcome:'client_error',status:403,body:'canary'});
  await expect(check()).rejects.toMatchObject({message:'CREDENTIAL_OPENAI_TEST_FAILED',statusCode:422});
  request.mockRejectedValueOnce(new Error('network canary'));
  await expect(check()).rejects.toMatchObject({message:'CREDENTIAL_OPENAI_TEST_FAILED',statusCode:422});
 });
 it('never transmits a token to a custom host or with invalid model metadata',async()=>{
  const tester=createCredentialTester();
  await expect(tester.test('AI_PROVIDER',{...secret,baseUrl:'https://invalid.example'},metadata)).rejects.toThrow('CREDENTIAL_OPENAI_INVALID');
  await expect(tester.test('AI_PROVIDER',secret,{openaiModel:'../generate'})).rejects.toThrow('CREDENTIAL_OPENAI_INVALID');
  expect(request).not.toHaveBeenCalled();
 });
 it('retains the existing legacy provider test',async()=>{
  request.mockResolvedValue({outcome:'success',status:200,body:'{}'});
  await createCredentialTester().test('AI_PROVIDER',{...secret,baseUrl:'https://legacy.invalid'},{aiPolicy:{}});
  expect(request).toHaveBeenCalledWith(expect.objectContaining({method:'GET',url:'https://legacy.invalid/v1/models'}));
 });
});
