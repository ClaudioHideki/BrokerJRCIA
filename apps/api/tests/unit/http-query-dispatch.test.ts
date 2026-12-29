import {describe,it,expect,vi} from 'vitest';
import {createAutomationHttpEffectDispatcher} from '../../src/modules/automations/http-effect.js';
import {AutomationHttpError} from '../../src/modules/automation-integrations/safe-http.js';
import type {OutboxRow} from '../../src/modules/automations/repository.js';
const org='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const config={httpConfigVersion:1,method:'GET',url:'https://api.example.test/lookup',credentialId:id,credentialRevision:3,queryParameters:{search:'{{message}}'},target:'result',timeoutMs:5000,maxResponseBytes:32768,retryAttempts:1};
const item=(payload:Record<string,unknown>)=>({id:'outbox',organizationId:org,payload} as OutboxRow);
const credential={type:'BEARER' as const,secret:{token:'private-test-token'},revision:3,metadata:{allowedOrigins:['https://api.example.test']}};
const fixture=()=>({request:vi.fn().mockResolvedValue({status:200,headers:{},body:'ok',bytes:2,outcome:'success'}),audit:vi.fn().mockResolvedValue(undefined),resolveCredential:vi.fn().mockResolvedValue(credential)});
describe('bounded HTTP query dispatch through the canonical adapter',()=>{
 it.each(['GET','POST'])('renders scalar ERP query parameters once without changing the JSON types for %s',async method=>{
  const options=fixture(),secret='synthetic-http-header';
  options.resolveCredential.mockResolvedValue({...credential,type:'HTTP_HEADER',secret:{name:'token',value:secret}});
  const body=JSON.stringify({pedido:{status:'ok',detalhe:'private'}});
  options.request.mockResolvedValue({outcome:'success',status:200,headers:{},body,bytes:body.length});
  const variables={codigo:42,ativo:false,pagina:0,serie:'0007'};
  const payload={...config,runtimeStateVersion:2,nodeType:'http',retryAttempts:0,variables,
   queryParameters:{codigo:'{{codigo}}',ativo:'{{ativo}}',pagina:'{{pagina}}',serie:'{{serie}}'},
   responseMode:'selected',responseFields:[{path:'pedido.status',target:'situacao'}],
   ...(method==='POST'?{method,httpConfigVersion:2,headers:{},bodyJson:'{"codigo":"{{codigo}}","ativo":"{{ativo}}"}'}:{})};
  const result=await createAutomationHttpEffectDispatcher(options).dispatch(item(payload));
  expect(result).toMatchObject({kind:'SENT',resumePayload:{output:{fields:{situacao:'ok'}}}});
  expect(options.request).toHaveBeenCalledTimes(1);
  const request=options.request.mock.calls[0]![0];
  expect(Object.fromEntries(new URL(request.url).searchParams)).toEqual({codigo:'42',ativo:'false',pagina:'0',serie:'0007'});
  expect(request.headers.token).toBe(secret);
  if(method==='POST')expect(JSON.parse(request.body)).toEqual({codigo:42,ativo:false});
  expect(JSON.stringify([result,options.audit.mock.calls])).not.toContain(secret);
  expect(JSON.stringify(result)).not.toContain('private');
 });
 it.each([{message:[1,2]},{message:{id:42}},{message:null}])('rejects non-scalar query references before reading the credential %j',async variables=>{
  const options=fixture();
  const result=await createAutomationHttpEffectDispatcher(options).dispatch(item({...config,runtimeStateVersion:2,variables}));
  expect(result.kind).toBe('FAILED');
  expect(options.resolveCredential).not.toHaveBeenCalled();
  expect(options.request).not.toHaveBeenCalled();
 });
 it('encodes only query values and pins destination, revision, response and redirect policy',async()=>{
  const options=fixture(),value='a&admin=true#x https://other.test {{other}}';
  const result=await createAutomationHttpEffectDispatcher(options).dispatch(item({...config,variables:{message:value},runtimeStateVersion:2,nodeType:'http'}));
  expect(result.kind).toBe('SENT');expect(options.resolveCredential).toHaveBeenCalledWith(org,id);
  const request=options.request.mock.calls[0]![0],url=new URL(request.url);expect(url.origin+url.pathname).toBe(config.url);expect(url.searchParams.get('search')).toBe(value);expect([...url.searchParams.keys()]).toEqual(['search']);
  expect(request).toMatchObject({method:'GET',headers:{authorization:'Bearer private-test-token'},allowedOrigins:credential.metadata.allowedOrigins,redirectLimit:0,maxResponseBytes:32768,timeoutMs:5000,retryAttempts:1});expect(request.body).toBeUndefined();
 });
 it.each([
  {revision:4}, {type:'POSTGRES'}, {metadata:{}}, {metadata:{allowedOrigins:['https://other.test']}},
 ])('fails closed before network for an unsuitable current credential %j',async changes=>{
  const options=fixture();options.resolveCredential.mockResolvedValue({...credential,...changes});
  expect((await createAutomationHttpEffectDispatcher(options).dispatch(item(config))).kind).toBe('FAILED');expect(options.request).not.toHaveBeenCalled();expect(JSON.stringify(options.audit.mock.calls)).not.toContain('private-test-token');
 });
 it.each([{method:'POST'},{httpConfigVersion:2},{headers:{authorization:'inline'}},{body:'mutation'},{url:'https://{{message}}/x'}])('does not downgrade invalid new marker %j to historical IO',async changes=>{
  const options=fixture();expect((await createAutomationHttpEffectDispatcher(options).dispatch(item({...config,...changes}))).kind).toBe('FAILED');expect(options.request).not.toHaveBeenCalled();
 });
 it.each([{type:'BEARER',secret:{token:''}},{type:'BASIC',secret:{username:'user',password:''}},{type:'HTTP_HEADER',secret:{name:'',value:'secret'}}])('refuses an empty new-profile authentication field before network %j',async invalid=>{
  const options=fixture();options.resolveCredential.mockResolvedValue({...credential,...invalid});expect((await createAutomationHttpEffectDispatcher(options).dispatch(item(config))).kind).toBe('FAILED');expect(options.request).not.toHaveBeenCalled();
 });
 it('preserves unmarked mutation payload and UNKNOWN after a lost transport receipt',async()=>{
  const options=fixture();options.request.mockRejectedValue(new AutomationHttpError('AUTOMATION_HTTP_TRANSPORT_FAILED',true));
  const result=await createAutomationHttpEffectDispatcher(options).dispatch(item({method:'POST',url:config.url,credentialId:id,body:{name:'original'}}));
  expect(result.kind).toBe('UNKNOWN');expect(result).not.toHaveProperty('resumePayload');expect(options.request.mock.calls[0]![0]).toMatchObject({method:'POST',body:'{"name":"original"}'});expect(options.request).toHaveBeenCalledTimes(1);
 });
});

const write={...config,httpConfigVersion:2,method:'POST',retryAttempts:0,headers:{'accept-language':'pt-BR','x-request-id':'{{ref}}'},bodyJson:'{"value":"{{message}}"}',runtimeStateVersion:2,variables:{ref:'abc',message:'a","other":"x'}};
it.each(['POST','PUT','PATCH'])('renders JSON as data for %s and never replays ambiguous actions',async method=>{
 const options=fixture(),dispatcher=createAutomationHttpEffectDispatcher(options)
 options.request.mockRejectedValueOnce(new AutomationHttpError('AUTOMATION_HTTP_TRANSPORT_FAILED',true))
 expect((await dispatcher.dispatch(item({...write,method}))).kind).toBe('UNKNOWN')
 expect(options.request).toHaveBeenCalledTimes(1)
 const request=options.request.mock.calls[0]![0]
 expect(request).toMatchObject({method,headers:{'content-type':'application/json','x-request-id':'abc','accept-language':'pt-BR'},retryAttempts:0,redirectLimit:0})
 expect(JSON.parse(request.body)).toEqual({value:write.variables.message})
 expect((await dispatcher.dispatch(item({...write,method}))).kind).toBe('SENT')
})
it.each([{bodyJson:'{'},{bodyJson:'{"password":"test"}'},{bodyJson:'{"__proto__":true}'},{headers:{authorization:'inline'}},{retryAttempts:1},{variables:{ref:'bad\nheader',message:'x'}},{headers:{host:'other'}}])('blocks unsafe API v2 changes before dispatch %j',async values=>{
 const options=fixture()
 expect((await createAutomationHttpEffectDispatcher(options).dispatch(item({...write,...values}))).kind).toBe('FAILED')
 expect(options.request).not.toHaveBeenCalled()
})

it('validates the rendered body before resolving any credential for reviewed POSTs',async()=>{
 const common={codigoCliente:17,telefone:'1100000000'}
 const calls=[
 ['RECENT',{...common,opcaoConsulta:1},true],
 ['OPEN',{...common,opcaoConsulta:2},true],
 ['BY_ORDER',{...common,opcaoConsulta:3,os:'00012'},true],
 ['RECENT',{...common,opcaoConsulta:1,os:'12'},false],
 ['OPEN',{...common,opcaoConsulta:1},false],
 ['OPEN',{...common,opcaoConsulta:2,codigoCliente:'17'},false],
 ['BY_ORDER',{...common,opcaoConsulta:3},false],
 ['DOCUMENT',{cpf:'000.000.000-00'},false],
 ['DOCUMENT',{cpf:'529.982.247-25',usuario:'teste',TenantId:'demo'},true]
 ] as const
 for(const [requestProfile,value,ok] of calls){
 const options=fixture()
 const bodyJson=JSON.stringify(Object.fromEntries(Object.keys(value).map(k=>[k,'{{'+k+'}}'])))
 const result=await createAutomationHttpEffectDispatcher(options).dispatch(item({...write,requestProfile,bodyJson,variables:{...value,ref:'abc'}}))
 expect(result.kind).toBe(ok?'SENT':'FAILED')
 expect(options.resolveCredential).toHaveBeenCalledTimes(ok?1:0)
 expect(options.request).toHaveBeenCalledTimes(ok?1:0)
 if(ok)expect(JSON.parse(options.request.mock.calls[0]![0].body)).toEqual(value)
 }
})
