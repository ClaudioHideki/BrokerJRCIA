import {randomBytes,randomUUID} from 'node:crypto';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createAutomationSafeHttp,type AutomationHttpRequest} from '../../src/modules/automation-integrations/safe-http.js';
import type {JadeOperation} from '../../src/modules/jade-identity/operations.js';
import {prepareKsys,KsysConfigSchema,type KsysContext} from '../../src/modules/jade-identity/ksys.js';

const organizationId=randomUUID();
const origin='https://suporte.example.test';
const configuration={organizationId,baseUrl:origin+'/php-helpdesk',credentialId:randomUUID(),credentialRevision:1,
  clientPages:{'17':2},targetCompanyId:91,requesterId:22,typeId:4,itemId:6,serviceId:8,statusId:1,priorityId:2,writeEnabled:true};
const check={kind:'KSYS_CHECK_TICKET_DUPLICATE',subject:'Áudio sem retorno'} as const;
const create={...check,kind:'KSYS_CREATE_TICKET',description:'Áudio sem retorno no ramal',confirmationId:randomUUID()} as const;
function row(id:number,customer=17){
  return {COD_SOLICITACAO:id,COD_EMPRESA:91,COD_STATUS:1,NOM_ASSUNTO:'Audio sem retorno - EMPRESA-'+customer,
    DES_SOLICITACAO:'COD_EMPRESA_CLIENTE: '+customer+'\nSem retorno do áudio'};
}
function fixture(){
  const calls:AutomationHttpRequest[]=[];
  const state={calls,revision:1,permitted:true,transportLost:false,post:false,pages:1,allowOrigin:origin,status:1,
    clients:[{COD_EMPRESA:'17'}],before:[] as unknown[],second:[] as unknown[],newTicket:{} as Record<string,unknown>,
    multiple:false,missing:false,payload:null as Record<string,unknown>|null};
  const context:KsysContext={organizationId,customerRef:'17',authorize:async()=>state.permitted,idempotencyKey:randomBytes(32).toString('hex'),
    transport:{
      async resolveCredential(org,id){
        if(org!==organizationId||id!==configuration.credentialId)throw Error('wrong credential');
        return {type:'HTTP_HEADER',secret:{name:'X-Api-Key',value:randomUUID()},revision:state.revision,metadata:{allowedOrigins:[state.allowOrigin]}};
      },
      async request(request){
        calls.push(request);
        const url=new URL(request.url);
        const page=Number(url.searchParams.get('page'));
        let data:unknown;
        if(request.method==='POST'){
          state.post=true;
          state.payload=JSON.parse(request.body!).solicitacao;
          if(state.transportLost)throw Error('timeout');
          data={COD_SOLICITACAO:67};
        }else if(url.pathname.endsWith('/clientes.php'))data={clientes:state.clients,page,totalPages:3};
        else{
          const tickets=page===2?[...state.second]:[...state.before];
          if(state.post&&!state.missing){
            const ticket={...state.payload,COD_SOLICITACAO:67,COD_GRUPO:2,DAT_VENCIMENTO_ATENDIMENTO:'2030-01-01 10:00:00',...state.newTicket};
            tickets.push(ticket);
            if(state.multiple)tickets.push({...ticket,COD_SOLICITACAO:68});
          }
          data={tickets,page,totalPages:state.pages};
        }
        const body=JSON.stringify({status:state.status,data});
        return {status:200,headers:{},body,bytes:Buffer.byteLength(body),outcome:'success'};
      },
    }};
  const run=async(op:JadeOperation,config:unknown=configuration)=>{
    const dispatch=await prepareKsys(config,context,op);
    return dispatch?dispatch():null;
  };
  return {state,context,run};
}
async function settle<T>(work:Promise<T>){
  await vi.advanceTimersByTimeAsync(2500);
  return work;
}
afterEach(()=>vi.useRealTimers());

describe('KSYS oficial | autorização da API e seleção da empresa',()=>{
  const endpoint='https://api.ksys.net.br';
  const profile={organizationId,baseUrl:endpoint+'/php-helpdesk',credentialId:randomUUID(),credentialRevision:2,
    bemteviCredentialId:randomUUID(),bemteviCredentialRevision:4};
  const primary=randomUUID(),selector=randomUUID();
  const combined={organizationId,baseUrl:profile.baseUrl,credentialId:profile.credentialId,
    credentialRevision:profile.credentialRevision,authMode:'CUSTOM_AUTH'} as const;
  const headers={authorization:'Bearer '+primary,'authorization-bemtevi':'Bearer '+selector};
  const custom={type:'HTTP_HEADER' as const,revision:2,secret:{headers},metadata:{allowedOrigins:[endpoint],customAuth:true}};
  const bearer=(revision:number,token:string)=>({type:'BEARER' as const,revision,secret:{token},metadata:{allowedOrigins:[endpoint]}});
  function paired(){
    const f=fixture();
    type Credential=Awaited<ReturnType<KsysContext['transport']['resolveCredential']>>;
    const credentials=new Map<string,Credential>([[profile.credentialId,bearer(2,primary)],[profile.bemteviCredentialId,bearer(4,selector)]]);
    f.context.transport.resolveCredential=async(org,id)=>{
      if(org!==organizationId||!credentials.has(id))throw Error('missing credential');
      return credentials.get(id)!;
    };
    return {...f,credentials};
  }
  it('requires the exact base and two different credential references with their revisions',()=>{
    expect(KsysConfigSchema.parse(profile).writeEnabled).toBe(false);
    expect(KsysConfigSchema.safeParse({...profile,baseUrl:profile.baseUrl+'/'}).success).toBe(true);
    for(const patch of [{bemteviCredentialId:undefined},{bemteviCredentialRevision:undefined},
      {bemteviCredentialId:undefined,bemteviCredentialRevision:undefined},{bemteviCredentialRevision:0},
      {bemteviCredentialId:profile.credentialId.toUpperCase()},{baseUrl:origin+'/php-helpdesk'},
      {baseUrl:endpoint+'/extra/php-helpdesk'},{baseUrl:endpoint+':8443/php-helpdesk'}]){
      expect(KsysConfigSchema.safeParse({...profile,...patch}).success).toBe(false);
    }
    expect(KsysConfigSchema.safeParse({...configuration,baseUrl:profile.baseUrl}).success).toBe(false);
    expect(KsysConfigSchema.safeParse(configuration).success).toBe(true);
  });
  it('permite uma única referência explícita para Custom Auth apenas no KSYS oficial',()=>{
    expect(KsysConfigSchema.parse(combined).writeEnabled).toBe(false);
    for(const patch of [{authMode:undefined},{authMode:'unknown'},{credentialRevision:0},
      {bemteviCredentialId:profile.bemteviCredentialId},{bemteviCredentialRevision:4},profile,
      {baseUrl:configuration.baseUrl},{baseUrl:endpoint+'/extra/php-helpdesk'}]){
      expect(KsysConfigSchema.safeParse({...combined,...patch}).success).toBe(false);
    }
  });
  it('envia o par de cabeçalhos do JSON no transporte protegido, sem chamar uma segunda credencial',async()=>{
    const {context,run,credentials}=paired();
    credentials.clear();
    credentials.set(combined.credentialId,custom);
    const seen:string[]=[];
    context.transport.request=createAutomationSafeHttp({
      resolve:async()=>['8.8.8.8'],
      connect:async req=>{
        expect(req.target.origin).toBe(endpoint);
        expect(req.headers).toMatchObject(headers);
        expect(req.target.href).not.toContain(primary);
        expect(req.target.href).not.toContain(selector);
        expect(req.body).toBeUndefined();
        seen.push(req.target.pathname);
        const data=seen.length===1?{clientes:[{COD_EMPRESA:17}],page:1}:{tickets:[],page:1,totalPages:1};
        return Response.json({status:1,data});
      },
    });
    expect(await run(check,combined)).toEqual({organizationId,customerRef:'17',duplicate:false});
    expect(await run(create,combined)).toBeNull();
    expect(seen).toEqual(['/php-helpdesk/clientes.php','/php-helpdesk/tickets.php']);
  });
  it('rejeita JSON com origem, revisão, modo ou cabeçalhos incompatíveis antes de qualquer chamada',async()=>{
    for(const invalid of [
      bearer(2,primary),{...custom,revision:3},{...custom,metadata:{allowedOrigins:[endpoint]}},
      {...custom,metadata:{...custom.metadata,allowedOrigins:[endpoint,origin]}},
      {...custom,metadata:{...custom.metadata,allowedOrigins:[origin]}},
      ...[{authorization:headers.authorization},{...headers,extra:'unexpected'},{...headers,authorization:primary},
        {...headers,authorization:headers['authorization-bemtevi']},{...headers,'authorization-bemtevi':'Basic '+selector},
        {...headers,authorization:'Bearer invalid\r\nInjected: yes'}].map(value=>({...custom,secret:{headers:value}})),
    ]){
      const f=paired();
      f.credentials.set(combined.credentialId,invalid);
      expect(await f.run(check,combined)).toBeNull();
      expect(f.state.calls).toHaveLength(0);
    }
  });
  it('reconfere a revisão na escrita e mantém um só POST simulado com o par do cofre',async()=>{
    vi.useFakeTimers();
    const config={...configuration,...combined};
    const expired=paired();
    expired.credentials.set(combined.credentialId,custom);
    expired.context.authorize=async()=>{expired.credentials.set(combined.credentialId,{...custom,revision:3});return true;};
    expect(await settle(expired.run(create,config))).toBeNull();
    expect(expired.state.calls.map(call=>call.method)).toEqual(['GET','GET']);
    const f=paired();
    f.credentials.set(combined.credentialId,custom);
    expect(await settle(f.run(create,config))).toMatchObject({confirmed:true,reference:'67'});
    expect(f.state.calls.map(call=>call.method)).toEqual(['GET','GET','POST','GET']);
    for(const call of f.state.calls){
      expect(call.headers).toMatchObject(headers);
      expect(call.body??'').not.toContain(primary);
      expect(call.body??'').not.toContain(selector);
    }
  });
  it('delivers exactly two scoped headers through the real transport with simulated DNS and sockets',async()=>{
    const {context,run}=paired();
    const seen:string[]=[];
    context.transport.request=createAutomationSafeHttp({
      resolve:async()=>['8.8.8.8'],
      connect:async({target,method,headers,body})=>{
        expect(target.origin).toBe(endpoint);
        expect(method).toBe('GET');
        expect(body).toBeUndefined();
        expect(target.href).not.toContain(primary);
        expect(target.href).not.toContain(selector);
        expect(headers.authorization).toBe('Bearer '+primary);
        expect(headers['authorization-bemtevi']).toBe('Bearer '+selector);
        seen.push(target.pathname);
        const data=seen.length===1?{clientes:[{COD_EMPRESA:17}],page:1}:{tickets:[],page:1,totalPages:1};
        return Response.json({status:1,data});
      },
    });
    expect(await run(check,profile)).toEqual({organizationId,customerRef:'17',duplicate:false});
    expect(await run(create,profile)).toBeNull();
    expect(seen).toEqual(['/php-helpdesk/clientes.php','/php-helpdesk/tickets.php']);
  });
  it.each(['primary','selector'])('prevents any request for a wrong, missing, stale or unsafe %s credential',async role=>{
    const isApi=role==='primary',id=isApi?profile.credentialId:profile.bemteviCredentialId;
    const revision=isApi?2:4;
    const correct=bearer(revision,isApi?primary:selector);
    for(const changed of [
      null,{...correct,revision:revision+1},{...correct,metadata:{}},
      {...correct,metadata:{allowedOrigins:[origin]}},{...correct,metadata:{allowedOrigins:[endpoint,origin]}},
      {...correct,type:'HTTP_HEADER' as const,secret:{name:'token',value:randomUUID()}},
      ...['','Bearer '+randomUUID(),'bad\r\nx-test: injected','bad\n','bad\u0000',isApi?selector:primary].map(token=>bearer(revision,token)),
    ]){
      const {run,state,credentials}=paired();
      if(changed)credentials.set(id,changed);else credentials.delete(id);
      expect(await run(check,profile)).toBeNull();
      expect(state.calls).toHaveLength(0);
    }
  });
  it('rechecks the second credential before the next request and never follows redirects',async()=>{
    const f=paired();
    const request=f.context.transport.request!;
    f.context.transport.request=async req=>{
      const response=await request(req);
      f.credentials.set(profile.bemteviCredentialId,bearer(5,randomUUID()));
      return response;
    };
    expect(await f.run(check,profile)).toBeNull();
    expect(f.state.calls).toHaveLength(1);
    const other=paired();
    const connect=vi.fn(async()=>Response.redirect(origin+'/other'));
    other.context.transport.request=createAutomationSafeHttp({resolve:async()=>['8.8.8.8'],connect});
    expect(await other.run(check,profile)).toBeNull();
    expect(connect).toHaveBeenCalledTimes(1);
  });
  it('rejects a credential revoked between preparation and the first read',async()=>{
    const f=paired();
    const dispatch=await prepareKsys(profile,f.context,check);
    expect(dispatch).not.toBeNull();
    f.credentials.delete(profile.credentialId);
    expect(await dispatch!()).toBeNull();
    expect(f.state.calls).toHaveLength(0);
  });
  it('blocks the simulated write if the selector expires after the final authorization check',async()=>{
    vi.useFakeTimers();
    const f=paired();
    f.context.authorize=async()=>{f.credentials.delete(profile.bemteviCredentialId);return true;};
    expect(await settle(f.run(create,{...configuration,...profile}))).toBeNull();
    expect(f.state.calls.map(call=>call.method)).toEqual(['GET','GET']);
    expect(f.state.post).toBe(false);
  });
  it('uses the same two authorizations on a single mocked submission and its confirmation read',async()=>{
    vi.useFakeTimers();
    const f=paired();
    expect(await settle(f.run(create,{...configuration,...profile}))).toMatchObject({confirmed:true,reference:'67'});
    expect(f.state.calls.map(call=>call.method)).toEqual(['GET','GET','POST','GET']);
    for(const call of f.state.calls){
      expect(call.headers).toMatchObject({authorization:'Bearer '+primary,'authorization-bemtevi':'Bearer '+selector});
      expect(call.body??'').not.toContain(primary);
      expect(call.body??'').not.toContain(selector);
    }
  });
});

describe('KSYS direto | escopo e confirmação real de gravação',()=>{
  it('consulta só a página de origem mapeada e exige uma identificação inequívoca',async()=>{
    const {state,run}=fixture();
    expect(await run({kind:'KSYS_FIND_CLIENT'})).toEqual({organizationId,customerRef:'17'});
    expect(state.calls).toHaveLength(1);
    const request=state.calls[0]!;
    expect(request).toMatchObject({method:'GET',url:origin+'/php-helpdesk/clientes.php?page=2&limit=200',
      retryAttempts:0,redirectLimit:0,allowedOrigins:[origin]});
    expect(request.body).toBeUndefined();
    state.clients=[{COD_EMPRESA:'18'}];
    expect(await run({kind:'KSYS_FIND_CLIENT'})).toBeNull();
    state.clients=[{COD_EMPRESA:'17'},{COD_EMPRESA:'17'}];
    expect(await run({kind:'KSYS_FIND_CLIENT'})).toBeNull();
  });
  it('recusa origem e credencial divergentes, configuração de outro tenant e filtros não comprovados',async()=>{
    const {context,state,run}=fixture();
    for(const baseUrl of ['http://example.test',origin+'?q=1',origin+'#bad','https://localhost','https://other.example.test']){
      expect(await run(check,{...configuration,baseUrl})).toBeNull();
    }
    expect(await run(check,{...configuration,organizationId:randomUUID()})).toBeNull();
    state.revision=3;
    expect(await run(check)).toBeNull();
    context.customerRef='17 OR 1';
    state.revision=1;
    expect(await run(check)).toBeNull();
    expect(state.calls).toHaveLength(0);
  });
  it('ignora encerrados e tickets de outra empresa e localiza duplicata na segunda página',async()=>{
    const {state,run}=fixture();
    state.before=[{...row(11),COD_STATUS:'6'},row(12,18),{...row(13),DAT_ENCERRAMENTO:'2020-12-12'}];
    state.pages=2;state.second=[row(15)];
    expect(await run(check)).toEqual({organizationId,customerRef:'17',duplicate:true,reference:'15'});
    const urls=state.calls.map(req=>new URL(req.url)).filter(url=>url.pathname.endsWith('tickets.php'));
    expect(urls.map(u=>u.searchParams.get('page'))).toEqual(['1','2']);
    expect(urls.every(u=>u.searchParams.get('cod_empresa')==='91')).toBe(true);
  });
  it('não transforma erro ou paginação truncada em autorização para criar',async()=>{
    const {state,run}=fixture();
    expect(await run(check)).toEqual({organizationId,customerRef:'17',duplicate:false});
    state.pages=51;
    expect(await run(create)).toBeNull();
    state.pages=1;state.status=0;
    expect(await run(create)).toBeNull();
    state.status=1;state.before=[row(15)];
    expect(await run(create)).toBeNull();
    expect(state.post).toBe(false);
  });
  it('um chamado semelhante sem origem ou com marcadores conflitantes bloqueia a decisão',async()=>{
    const {state,run}=fixture();
    state.before=[{...row(11),NOM_ASSUNTO:'Audio sem retorno',DES_SOLICITACAO:'sem identificação'}];
    expect(await run(check)).toBeNull();
    state.before=[{...row(11),COD_EMPRESA_ORIGEM:18}];
    expect(await run(check)).toBeNull();
    expect(await run(create)).toBeNull();
    expect(state.post).toBe(false);
  });
  it('revalida a autorização e a revisão da credencial durante a preparação do POST',async()=>{
    const {context,state}=fixture();
    const prepared=await prepareKsys(configuration,context,create);
    state.permitted=false;
    expect(await prepared!()).toBeNull();
    state.permitted=true;
    const rotated=await prepareKsys(configuration,context,create);
    state.revision++;
    expect(await rotated!()).toBeNull();
    delete context.idempotencyKey;
    expect(await prepareKsys(configuration,context,create)).toBeNull();
    expect(state.post).toBe(false);
  });
  it('não divulga protocolo que aparece apenas no POST',async()=>{
    vi.useFakeTimers();
    const {state,run}=fixture();
    state.missing=true;
    expect(await settle(run(create))).toBeNull();
    expect(state.calls.filter(call=>call.method==='POST')).toHaveLength(1);
    expect(state.calls.at(-1)!.method).toBe('GET');
  });
  it('exige escrita explícita, confirmação atual, cliente confirmado e classificação completa',async()=>{
    const {state,run,context}=fixture();
    const {writeEnabled,...disabled}=configuration;
    expect(KsysConfigSchema.parse(disabled).writeEnabled).not.toBe(true);
    for(const config of [disabled,{...configuration,itemId:undefined},{...configuration,requesterId:0}]){
      expect(await run(create,config)).toBeNull();
    }
    expect(await run({...create,description:'COD_EMPRESA_ORIGEM: 18'})).toBeNull();
    expect(await run({...create,confirmationId:''})).toBeNull();
    state.permitted=false;
    expect(await run(create)).toBeNull();
    state.permitted=true;state.clients=[];
    expect(await run(create)).toBeNull();
    state.clients=[{COD_EMPRESA:'17'}];delete context.authorize;
    expect(await run(create)).toBeNull();
    expect(state.post).toBe(false);
  });
  it('executa um único POST e só devolve protocolo existente no GET posterior com roteamento e prazo',async()=>{
    vi.useFakeTimers();
    const {context,state}=fixture();
    const send=await prepareKsys(configuration,context,create);
    expect(send).not.toBeNull();
    const result=await settle(Promise.all([send!(),send!()]));
    expect(result.filter(Boolean)).toEqual([{organizationId,customerRef:'17',confirmed:true,reference:'67'}]);
    expect(state.payload).toMatchObject({COD_EMPRESA:91,COD_USUARIO:22,COD_TIPO:4,COD_ITEM:6,COD_SERVICO:8,
      COD_STATUS:1,COD_PRIORIDADE:2,NOM_ASSUNTO:'Áudio sem retorno - EMPRESA-17'});
    expect(state.payload!.DES_DESCRICAO).toContain('COD_EMPRESA_ORIGEM: 17');
    const posts=state.calls.filter(req=>req.method==='POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url).toBe(origin+'/php-helpdesk/criar_solicitacao.php');
    expect(posts[0]!.headers?.['idempotency-key']).toBe(context.idempotencyKey);
    expect(state.calls.at(-1)?.method).toBe('GET');
  });
  it('reconcilia perda de resposta sem repetir POST e bloqueia resultado ambíguo',async()=>{
    vi.useFakeTimers();
    const {state,run}=fixture();state.transportLost=true;
    expect(await settle(run(create))).toMatchObject({confirmed:true,reference:'67'});
    expect(state.calls.filter(req=>req.method==='POST')).toHaveLength(1);
    const other=fixture();other.state.transportLost=true;other.state.multiple=true;
    expect(await settle(other.run(create))).toBeNull();
  });
  it.each([{COD_USUARIO:42},{COD_EMPRESA:12},{COD_GRUPO:null},{DAT_VENCIMENTO_ATENDIMENTO:null},
    {COD_STATUS:7},{COD_SOLICITACAO:72},{NOM_ASSUNTO:'outro'},{DES_DESCRICAO:'COD_EMPRESA_ORIGEM: 18'}])(
    'recusa GET sem prova coerente %j',async(invalid)=>{
      vi.useFakeTimers();
      const {state,run}=fixture();state.newTicket=invalid;
      expect(await settle(run(create))).toBeNull();
      expect(state.post).toBe(true);
    });
});
