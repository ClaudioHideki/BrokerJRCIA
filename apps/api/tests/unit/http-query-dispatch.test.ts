import {describe,it,expect,vi} from 'vitest';
import {createAutomationHttpEffectDispatcher} from '../../src/modules/automations/http-effect.js';
import {AutomationHttpError,createAutomationSafeHttp} from '../../src/modules/automation-integrations/safe-http.js';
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
describe('base path and private credentials',()=>{
 const bounded={...credential,metadata:{...credential.metadata,baseUrl:config.url}};
 it.each([{...config,url:config.url+'Other'}, {...config,url:config.url+'/../other'},
  {url:config.url,credentialId:id,method:'POST'}])('blocks an invalid or unversioned request before dispatch',async data=>{
  const opts=fixture();opts.resolveCredential.mockResolvedValue(bounded);
  expect((await createAutomationHttpEffectDispatcher(opts).dispatch(item(data))).kind).toBe('FAILED');
  expect(opts.request).not.toHaveBeenCalled();
 });
 it.each([
  {type:'BEARER',secret:{token:'secret-value'}},
  {type:'BASIC',secret:{username:'someone',password:'secret-value'}},
  {type:'HTTP_HEADER',secret:{name:'token',value:'secret-value'}},
 ])('prevents a reflected $type secret entering state or audit',async auth=>{
  const opts=fixture();opts.resolveCredential.mockResolvedValue({...bounded,...auth});
  opts.request.mockResolvedValue({status:200,headers:{},body:'{"field":"secret-value"}',bytes:24,outcome:'success'});
  const result=await createAutomationHttpEffectDispatcher(opts).dispatch(item({...write,url:config.url}));
  expect(result.kind).toBe('UNKNOWN');
  expect(opts.request).toHaveBeenCalledOnce();
  expect(JSON.stringify([result,opts.audit.mock.calls])).not.toContain('secret-value');
 });
});
describe('custom JSON auth from the company vault',()=>{
 const origin='https://api.ksys.net.br';
 const pair={authorization:'Bearer synthetic-api-only','authorization-bemtevi':'Bearer synthetic-company-only'};
 const custom={...credential,type:'HTTP_HEADER',secret:{headers:pair},metadata:{allowedOrigins:[origin],customAuth:true}};
 const query={...config,url:origin+'/php-helpdesk/clientes.php',queryParameters:{page:'1'}};
 const action={...write,url:origin+'/php-helpdesk/criar_solicitacao.php'};
 const customFixture=()=>{
  const options=fixture();
  options.resolveCredential.mockResolvedValue(custom);
  return options;
 };
 it.each([query,action])('injects both tokens on the $method transport only',async payload=>{
  const options=customFixture();
  const result=await createAutomationHttpEffectDispatcher(options).dispatch(item(payload));
  expect(result.kind).toBe('SENT');
  expect(options.resolveCredential).toHaveBeenCalledWith(org,id);
  expect(options.request).toHaveBeenCalledTimes(1);
  const request=options.request.mock.calls[0]![0];
  expect(request).toMatchObject({method:payload.method,headers:pair,allowedOrigins:[origin],redirectLimit:0});
  if(payload.method==='POST')expect(request.headers).toMatchObject({'content-type':'application/json','x-request-id':'abc'});
  expect(JSON.stringify([result,options.audit.mock.calls,request.url,request.body])).not.toContain('synthetic-');
 });
 it('uses the same JSON credential shape for independent ERP origins, including response mapping',async()=>{
  const options=fixture();
  options.resolveCredential.mockResolvedValue({...custom,metadata:{...credential.metadata,customAuth:true},
   secret:{headers:{Authorization:'Bearer synthetic-erp-only','X-API-Key':'synthetic-alt-key'}}});
  options.request.mockResolvedValue({status:200,headers:{},body:'{"payload":{"status":"ok"}}',bytes:27,outcome:'success'});
  const result=await createAutomationHttpEffectDispatcher(options).dispatch(item({...config,
   responseMode:'selected',responseFields:[{path:'payload.status',target:'situacao'}]}));
  expect(options.request).toHaveBeenCalledWith(expect.objectContaining({headers:{authorization:'Bearer synthetic-erp-only','x-api-key':'synthetic-alt-key'}}));
  expect(result).toMatchObject({kind:'SENT',resumePayload:{output:{fields:{situacao:'ok'}}}});
 });
 it('does not treat a single digit tenant selector inside a date as a reflected secret',async()=>{
  const options=fixture();
  options.resolveCredential.mockResolvedValue({...custom,metadata:{...credential.metadata,customAuth:true},
   secret:{headers:{'X-API-Key':'synthetic-alt-key','X-Tenant-ID':'1'}}});
  options.request.mockResolvedValue({status:200,headers:{'content-length':'21'},body:'{"date":"2026-01-11"}',bytes:21,outcome:'success'});
  const d=createAutomationHttpEffectDispatcher(options);
  expect((await d.dispatch(item(config))).kind).toBe('SENT');
  options.request.mockResolvedValue({status:200,headers:{'x-tenant-id':'1'},body:'{}',bytes:2,outcome:'success'});
  expect((await d.dispatch(item(config))).kind).toBe('FAILED');
  options.request.mockResolvedValue({status:200,headers:{},body:'{"x-tenant-id":"1"}',bytes:19,outcome:'success'});
  expect((await d.dispatch(item(config))).kind).toBe('FAILED');
 });
 it.each([
  {method:'GET',url:query.url,credentialId:id},
  {...query,credentialRevision:1},
  {...query,url:'https://other.example.test/php-helpdesk/clientes.php'},
  ...['/outro/clientes.php','/php-helpdesk/../php-helpdesk/clientes.php','/php-helpdesk/%63lientes.php',
   '/php-helpdesk//clientes.php','/php-helpdesk/lista/clientes.php','/php-helpdesk/clientes.php/','/php-helpdesk/'].map(path=>({...query,url:origin+path}))
 ])('requires a versioned request to a direct allowed KSYS endpoint ($url)',async payload=>{
  const options=customFixture();
  expect((await createAutomationHttpEffectDispatcher(options).dispatch(item(payload))).kind).toBe('FAILED');
  expect(options.request).not.toHaveBeenCalled();
 });
 it.each([
  {secret:{headers:{authorization:pair.authorization}}},
  {secret:{headers:{...pair,'idempotency-key':'fake'}}},
  {secret:{name:'Authorization',value:pair.authorization}},
  {type:'BEARER',secret:{token:'synthetic-test'}},
  {metadata:{allowedOrigins:[origin]}},
  {metadata:{customAuth:true,allowedOrigins:[origin,'https://other.example.test']}}
 ])('rejects mismatched vault metadata and incomplete or unsafe pairs before sending',async override=>{
  const options=customFixture();
  options.resolveCredential.mockResolvedValue({...custom,...override});
  expect((await createAutomationHttpEffectDispatcher(options).dispatch(item(action))).kind).toBe('FAILED');
  expect(options.request).not.toHaveBeenCalled();
  expect(JSON.stringify(options.audit.mock.calls)).not.toContain('synthetic-');
 });
 it.each(['X-Request-Id','Accept','Content-Type','Idempotency-Key'])('cannot overwrite %s',async name=>{
  const options=fixture();
  options.resolveCredential.mockResolvedValue({...custom,metadata:{...credential.metadata,customAuth:true},
   secret:{headers:{[name]:'synthetic-conflict'}}});
  expect((await createAutomationHttpEffectDispatcher(options).dispatch(item(write))).kind).toBe('FAILED');
  expect(options.request).not.toHaveBeenCalled();
 });
 it('does not carry a custom secret through a same-origin redirect',async()=>{
  const options=customFixture(),connect=vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location:'/other'}}));
  const result=await createAutomationHttpEffectDispatcher({...options,request:createAutomationSafeHttp({
   resolve:async()=>['8.8.8.8'],connect
  })}).dispatch(item(query));
  expect(result).toMatchObject({kind:'FAILED',error:'AUTOMATION_HTTP_REDIRECT_LIMIT'});
  expect(connect).toHaveBeenCalledTimes(1);
 });
 it.each([
  {headers:{'x-trace':'synthetic-company-only'},body:'ok'},
  {headers:{'Authorization-Bemtevi':'different-secret'},body:'ok'},
  {headers:{},body:'Invalid Bearer synthetic-api-only'},
  {headers:{},body:'{"ok":"synthetic-\\u0063ompany-only"}'},
 ])('does not put reflected values in an audit, full body or projected receipt',async fields=>{
  const options=customFixture();
  options.request.mockResolvedValue({status:200,bytes:fields.body.length,outcome:'success',...fields});
  const dispatcher=createAutomationHttpEffectDispatcher(options);
  const read=await dispatcher.dispatch(item(query));
  expect(read).toMatchObject({kind:'FAILED',error:'AUTOMATION_HTTP_RESPONSE_INVALID'});
  const post=await dispatcher.dispatch(item({...action,responseMode:'selected',responseFields:[{path:'ok',target:'okResult'}]}));
  expect(post).toEqual({kind:'UNKNOWN',error:'AUTOMATION_HTTP_RESPONSE_INVALID'});
  expect(options.request).toHaveBeenCalledTimes(2);
  expect(JSON.stringify([read,post,options.audit.mock.calls])).not.toMatch(/synthetic-|different-secret/);
 });
});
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
