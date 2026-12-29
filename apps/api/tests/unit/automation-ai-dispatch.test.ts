import {describe,it,expect,vi} from 'vitest';
import {createAutomationAiEffectDispatcher} from '../../src/modules/automations/ai-effect.js';
import {AutomationHttpError,type AutomationHttpRequest} from '../../src/modules/automation-integrations/safe-http.js';
import {assertAiCredentialPolicy,readAiCredentialCatalog} from '../../src/modules/automations/ai-policy.js';
import type {OutboxRow} from '../../src/modules/automations/repository.js';
const org='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const model={name:'approved-model',inputMicrosPerMillion:1000000,outputMicrosPerMillion:2000000};
const config={aiConfigVersion:1,credentialId:id,credentialRevision:2,operation:'generate',model:model.name,content:'{{message}}',target:'ai.result',timeoutMs:15000,maxOutputTokens:256,maxResponseBytes:32768,maxCostMicros:100000};
const row={id,organizationId:org,type:'AI_PROVIDER',status:'ACTIVE',revision:2,metadata:{aiPolicy:{models:[model],monthlyCostMicros:1000000}}};
const item={id,organizationId:org,executionId:id,nodeId:'ai',kind:'IO_AI',leaseToken:'lease',payload:{...config,nodeType:'ai-generate',runtimeStateVersion:2,variables:{message:'Olá'}}} as unknown as OutboxRow;
function harness(response:any={status:200,outcome:'success',body:JSON.stringify({model:model.name,choices:[{message:{content:'synthetic'}}],usage:{prompt_tokens:10,completion_tokens:2}})}){
 const begin=vi.fn(async()=>({secret:{baseUrl:'https://provider.example.test',apiKey:'synthetic'},model,reservedMicros:10000})),commit=vi.fn(async()=>{}),request=vi.fn(async()=>response),audit=vi.fn(async()=>{});
 const dispatcher=createAutomationAiEffectDispatcher({begin,commit,request,audit});return {dispatcher,begin,commit,request,audit};
}
describe('bounded AI durable dispatcher',()=>{
 it('reserves before one POST and commits observed usage atomically through canonical outbox',async()=>{
  const h=harness(),result=await h.dispatcher.dispatch(item);expect(result.kind).toBe('SENT');expect(h.begin).toHaveBeenCalledBefore(h.request);expect(h.request).toHaveBeenCalledTimes(1);
  expect(h.request.mock.calls[0]![0]).toMatchObject({method:'POST',redirectLimit:0,retryAttempts:0,timeoutMs:15000,maxResponseBytes:32768});const body=JSON.parse(h.request.mock.calls[0]![0].body);expect(body).toMatchObject({model:model.name,max_tokens:256,stream:false});expect(body.tools).toBeUndefined();expect(body.messages[1].content).toBe('Olá');expect(h.commit).not.toHaveBeenCalled();
  if(result.kind==='SENT'){expect(result.resumePayload).toMatchObject({outcome:'success',output:'synthetic',usage:{inputTokens:10,outputTokens:2,costMicros:14}});await result.commit!({} as any);expect(h.commit).toHaveBeenCalledWith(expect.anything(),item,{kind:'OBSERVED',costMicros:14,inputTokens:10,outputTokens:2});}
 });
 it.each(['classify','extract','summarize'])('supports typed %s with no arbitrary schema/tools',async operation=>{
  const data=operation==='classify'?{categories:['Comercial','Suporte']}:operation==='extract'?{fields:[{name:'nome',type:'string'},{name:'ativo',type:'boolean'}]}:{};
  const content=operation==='classify'?JSON.stringify({category:'Suporte'}):operation==='extract'?JSON.stringify({nome:'Sintético',ativo:true}):'Resumo fictício';const h=harness({status:200,outcome:'success',body:JSON.stringify({model:model.name,choices:[{message:{content}}],usage:{prompt_tokens:10,completion_tokens:3}})});
  const result=await h.dispatcher.dispatch({...item,payload:{...item.payload,...data,operation,nodeType:'ai-'+operation}});expect(result.kind).toBe('SENT');
  if(operation==='classify'||operation==='extract')expect(JSON.parse(h.request.mock.calls[0]![0].body).response_format.json_schema.strict).toBe(true);
 });
 it.each([{}, {choices:[{message:{content:'text'}}]}, {model:model.name,choices:[{message:{content:'text'}}],usage:{prompt_tokens:-1,completion_tokens:2}}, {model:'unapproved',choices:[{message:{content:'text'}}],usage:{prompt_tokens:1,completion_tokens:2}}, {model:model.name,choices:[{message:{content:'text',tool_calls:[{}]}}],usage:{prompt_tokens:1,completion_tokens:2}}])('keeps invalid/unknown response and usage reserved',async body=>{const h=harness({status:200,outcome:'success',body:JSON.stringify(body)});expect((await h.dispatcher.dispatch(item)).kind).toBe('UNKNOWN');expect(h.commit).not.toHaveBeenCalled();expect(h.request).toHaveBeenCalledTimes(1);});
 it('keeps post-dispatch timeout UNKNOWN and never retries',async()=>{const h=harness();h.request.mockRejectedValue(new AutomationHttpError('AUTOMATION_HTTP_TIMEOUT',true));expect((await h.dispatcher.dispatch(item)).kind).toBe('UNKNOWN');expect(h.request).toHaveBeenCalledTimes(1);expect(h.commit).not.toHaveBeenCalled();});
 it('releases only proven not-dispatched failure through committing transaction',async()=>{const h=harness();h.request.mockRejectedValue(new AutomationHttpError('AUTOMATION_HTTP_SSRF_REJECTED',false));const result=await h.dispatcher.dispatch(item);expect(result.kind).toBe('FAILED');if(result.kind==='FAILED')await result.commit!({} as any);expect(h.commit).toHaveBeenCalledWith(expect.anything(),item,{kind:'NOT_DISPATCHED'});});
 it('preserves UNKNOWN when audit persistence fails',async()=>{const h=harness();h.audit.mockRejectedValue(Error('storage unavailable'));expect((await h.dispatcher.dispatch(item)).kind).toBe('UNKNOWN');expect(h.commit).not.toHaveBeenCalled();});
 it('does not dispatch an existing UNKNOWN reservation after restart',async()=>{const h=harness();h.begin.mockRejectedValue(Error('AUTOMATION_AI_RESERVATION_EXISTS'));expect((await h.dispatcher.dispatch(item)).kind).toBe('UNKNOWN');expect(h.request).not.toHaveBeenCalled();});
 it('retains UNKNOWN when budget persistence is uncertain before transport',async()=>{const h=harness();h.begin.mockRejectedValue(Error('synthetic connection lost during commit'));expect((await h.dispatcher.dispatch(item))).toEqual({kind:'UNKNOWN',error:'AUTOMATION_AI_RESERVATION_PERSISTENCE_UNKNOWN'});expect(h.request).not.toHaveBeenCalled();expect(h.commit).not.toHaveBeenCalled();});
 it('accepts normal exact-model completion with explicit null tool_calls and null refusal',async()=>{const h=harness({status:200,outcome:'success',body:JSON.stringify({model:model.name,choices:[{finish_reason:'stop',message:{role:'assistant',content:'Resposta fictícia',tool_calls:null,refusal:null}}],usage:{prompt_tokens:10,completion_tokens:2}})});expect((await h.dispatcher.dispatch(item)).kind).toBe('SENT');expect(h.request).toHaveBeenCalledTimes(1);});
 it('rejects operation mismatches, arbitrary tools and rendered byte overflow before I/O',async()=>{for(const payload of [{...item.payload,operation:'extract'},{...item.payload,tools:[]},{...item.payload,variables:{message:'é'.repeat(17000)}}]){const h=harness();expect((await h.dispatcher.dispatch({...item,payload})).kind).toBe('FAILED');expect(h.request).not.toHaveBeenCalled();}});
});
describe('AI administrative policy and metadata-only catalogs',()=>{
 it('checks tenant/revision/status/model/configured maximum estimate',()=>{expect(assertAiCredentialPolicy(org,config as any,row)).toEqual({policy:row.metadata.aiPolicy,model});for(const current of [null,{...row,organizationId:id},{...row,status:'REVOKED'},{...row,revision:3},{...row,metadata:{}},{...row,metadata:{aiPolicy:{models:[{...model,name:'other'}],monthlyCostMicros:1}}}])expect(()=>assertAiCredentialPolicy(org,config as any,current)).toThrow();expect(()=>assertAiCredentialPolicy(org,{...config,maxCostMicros:1} as any,row)).toThrow('AUTOMATION_AI_COST_LIMIT');});
 it('returns only names/revisions/approved policy and scopes pagination to tenant and root',async()=>{const query=vi.fn(async()=>({rows:[{...row,name:'IA da empresa'},{...row,id:'33333333-3333-4333-8333-333333333333',name:'Outro'}]}));const page=await readAiCredentialCatalog({query} as any,org,id,{pageSize:1});expect(page.data[0]).toEqual({id,name:'IA da empresa',revision:2,models:[model],monthlyCostMicros:1000000});expect(query.mock.calls[0]![0]).not.toMatch(/encrypted|secret|fingerprint|key_version/);expect(page.nextCursor).toBeTruthy();await expect(readAiCredentialCatalog({query} as any,id,id,{cursor:page.nextCursor!})).rejects.toThrow('AUTOMATION_AI_CURSOR_INVALID');});
});

it('uses the chat model selected in a direct OpenAI credential and never debits a shared budget',()=>{
 const luna={...model,name:'gpt-6-luna'};
 const direct={...row,metadata:{openaiModel:luna.name,aiPolicy:{models:[luna,{...model,name:'gpt-transcribe'}],monthlyCostMicros:Number.MAX_SAFE_INTEGER}}};
 const checked=assertAiCredentialPolicy(org,{...config,operation:'generate',aiConfigVersion:1,model:luna.name,maxCostMicros:1},direct);
 expect(checked.model).toEqual({name:luna.name,inputMicrosPerMillion:0,outputMicrosPerMillion:0});
 expect(()=>assertAiCredentialPolicy(org,{...config,operation:'generate',aiConfigVersion:1,model:'gpt-transcribe'},direct)).toThrow('AUTOMATION_AI_MODEL_NOT_APPROVED');
});

describe('OpenAI Chat Completions in Flow',()=>{
 const official='https://api.openai.com',other='https://provider.example.test';
 async function classify(name:string,returned:unknown,baseUrl=official,directOpenAI=true,completionTokens=1){
  const response=JSON.stringify({model:returned,choices:[{finish_reason:'stop',message:{content:'{"category":"Suporte"}'}}],
   usage:{prompt_tokens:8,completion_tokens:completionTokens}});
  const request=vi.fn(async(_input:AutomationHttpRequest)=>({status:200,headers:{},outcome:'success' as const,
   bytes:Buffer.byteLength(response),body:response}));
  const audit=vi.fn(),commit=vi.fn();
  const dispatcher=createAutomationAiEffectDispatcher({begin:async()=>({secret:{baseUrl,apiKey:'synthetic'},
   model:{...model,name},reservedMicros:10000,directOpenAI}),commit,request,audit});
  const result=await dispatcher.dispatch({...item,payload:{...item.payload,operation:'classify',nodeType:'ai-classify',
   categories:['Suporte','Comercial'],model:name}});
  expect(request).toHaveBeenCalledTimes(1);
  const sent=request.mock.calls[0]![0];
  expect(sent).toMatchObject({url:baseUrl+'/v1/chat/completions',allowedOrigins:[baseUrl],redirectLimit:0,retryAttempts:0});
  return {result,body:JSON.parse(sent.body!),audit,commit};
 }
 it.each([
  ...['gpt-6.3-astra','gpt-6.2-astra','gpt-6-astra','gpt-6.2-sol','gpt-6.1-sol'].map(name=>[name,'low']),
  ...['gpt-6-luna','gpt-6.1-terra','gpt-6-sol','gpt-5.6-sol','gpt-5.6-terra','gpt-5.6-luna',
      'gpt-5.5','gpt-5.4','gpt-5.4-mini','gpt-5.2'].map(name=>[name,'none']),
 ])('uses %s with effort %s, the published token ceiling and strict schema',async(name,effort)=>{
  const {result,body}=await classify(name,name);
  expect(result).toMatchObject({kind:'SENT',resumePayload:{output:'Suporte'}});
  expect(body).toMatchObject({model:name,max_completion_tokens:256,reasoning_effort:effort,store:false,stream:false,
   response_format:{type:'json_schema',json_schema:{strict:true}}});
  expect(body).not.toHaveProperty('max_tokens');
 });
 it.each([
  ['gpt-5.5','gpt-5.5-2026-04-23'],['gpt-5.4','gpt-5.4-2026-03-05'],
  ['gpt-5.4-mini','gpt-5.4-mini-2026-03-17'],['gpt-5.2','gpt-5.2-2025-12-11'],
  ['gpt-4.1','gpt-4.1-2025-04-14'],['gpt-4.1-mini','gpt-4.1-mini-2025-04-14'],
 ])('accepts the documented snapshot of %s only for direct OpenAI credentials',async(name,snapshot)=>{
  expect((await classify(name,snapshot)).result.kind).toBe('SENT');
  expect((await classify(name,snapshot,official,false)).result.kind).toBe('UNKNOWN');
  expect((await classify(name,snapshot,other)).result.kind).toBe('UNKNOWN');
 });
 it('keeps the official request shape with an exact match under a manually managed budget',async()=>{
  const {body,result}=await classify('gpt-6-luna','gpt-6-luna',official,false);
  expect(body).toMatchObject({max_completion_tokens:256,reasoning_effort:'none',store:false});
  expect(result).toMatchObject({kind:'SENT',resumePayload:{usage:{costMicros:10}}});
 });
 it('keeps the existing request shape for a compatible provider even if its model ID matches OpenAI',async()=>{
  const {body,result}=await classify('gpt-6.2-sol','gpt-6.2-sol',other,false);
  expect(result.kind).toBe('SENT');
  expect(body.max_tokens).toBe(256);
  for(const field of ['max_completion_tokens','reasoning_effort','store'])expect(body).not.toHaveProperty(field);
 });
 it.each(['gpt-5.4','gpt-5.4-2026-03-05','gpt-5.4-mini-2099-01-01',null,undefined])(
  'rejects unapproved model %s without settling the reservation',async returned=>{
   const {result,audit,commit}=await classify('gpt-5.4-mini',returned);
   expect(result.kind).toBe('UNKNOWN');expect(audit).not.toHaveBeenCalled();expect(commit).not.toHaveBeenCalled();
  });
 it('enforces the token ceiling including reasoning tokens',async()=>{
  expect((await classify('gpt-6.2-sol','gpt-6.2-sol',official,true,257)).result.kind).toBe('UNKNOWN');
 });
});
