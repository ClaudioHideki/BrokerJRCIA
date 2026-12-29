import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCredentialTester } from '../../src/modules/automation-integrations/credential-tester.js';

const request=vi.hoisted(()=>vi.fn());
vi.mock('../../src/modules/automation-integrations/safe-http.js',()=>({createAutomationSafeHttp:()=>request}));

describe('OpenAI model access check',()=>{
 const secret={baseUrl:'https://api.openai.com/v1/',apiKey:'canary-test-only'};
 const metadata={openaiModel:'gpt-4.1-mini'};
 const check=()=>createCredentialTester().test('AI_PROVIDER',secret,metadata);
 beforeEach(()=>request.mockReset());
 it('makes one read-only request for the exact model without generation or redirects',async()=>{
  request.mockResolvedValue({outcome:'success',status:200,body:JSON.stringify({id:metadata.openaiModel,object:'model'})});
  await expect(check()).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith({
   method:'GET',url:'https://api.openai.com/v1/models/gpt-4.1-mini',allowedOrigins:['https://api.openai.com'],
   headers:{authorization:'Bearer canary-test-only'},timeoutMs:5000,maxResponseBytes:256*1024,redirectLimit:0,retryAttempts:0,
  });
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
