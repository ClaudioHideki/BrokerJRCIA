import {randomBytes,randomUUID} from 'node:crypto';
import {afterEach,describe,expect,it,vi} from 'vitest';
import type {AutomationHttpRequest} from '../../src/modules/automation-integrations/safe-http.js';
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
