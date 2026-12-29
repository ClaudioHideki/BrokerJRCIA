import {createJadeErpHttp} from '../../src/modules/jade-identity/erp.js';
import {randomBytes,randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {BtvConfigSchema,prepareBtv,verifyBtvDocument} from '../../src/modules/jade-identity/btv.js';
import type {JadeErpHttpOptions} from '../../src/modules/jade-identity/erp.js';
import type {AutomationHttpRequest} from '../../src/modules/automation-integrations/safe-http.js';

const organizationId=randomUUID(),credentialId=randomUUID();
const origin='https://erp.example.test',documentOrigin='https://files.example.test';
const cfg={organizationId,credentialId,credentialRevision:4,origin,documentOrigin,mode:'EXECUTE' as const,
  phoneField:'celular',documentField:'cadastro',billingField:'permiteFinanceiro'};
const sender='5511'+'9'.repeat(9),document='11222333'+'000181';
const customerRef='28',chargeRef='92',reference='A'.repeat(43);
const client={codcliente:28,celular:'(11) 99999-9999',cadastro:document,permiteFinanceiro:true};
const charge={cod_cliente:'28',codcobranca:92,aberta:true};
const url=documentOrigin+'/fatura/test';
const file={codcliente:28,codcobranca:92,link_boleto:url,pix:'ignored'};
const write={kind:'BTV_SECOND_COPY' as const,confirmationId:randomUUID(),chargeRef};
function mock(...results:unknown[]){
  const sent:AutomationHttpRequest[]=[];
  const transport:JadeErpHttpOptions={
    async resolveCredential(org,id){
      if(org!==organizationId||id!==credentialId)throw new Error('missing');
      return {type:'HTTP_HEADER',revision:4,secret:{name:'x-access',value:'synthetic'},metadata:{allowedOrigins:[origin]}};
    },
    async request(req){
      sent.push(req);
      const data=results.shift();
      if(data instanceof Error)throw data;
      const body=JSON.stringify(data??{});
      return {outcome:'success',status:200,headers:{},bytes:Buffer.byteLength(body),body};
    },
  };
  return {organizationId,sender,customerRef,transport,sent,authorize:vi.fn(async()=>true),
    saveDocument:vi.fn(async(_url:string):Promise<string|null>=>reference),idempotencyKey:randomBytes(32).toString('hex')};
}

it('BTV identifica por CNPJ válido normalizado e reconhece telefone sem conceder acesso',async()=>{
  const ctx=mock({data:{clientes:[client]}},[{...client,permiteFinanceiro:'true'}]);
  expect(await verifyBtvDocument(cfg,ctx,'11.222.333/0001-81')).toEqual({organizationId,customerRef,sender,document,recognizedContact:true,billingAuthorized:true});
  expect(ctx.sent[0]).toMatchObject({method:'GET',url:origin+'/cliente?cpfcnpj='+document,retryAttempts:0,redirectLimit:0});
  expect(ctx.sent[0]?.body).toBeUndefined();
  expect(await verifyBtvDocument(cfg,ctx,document)).toMatchObject({recognizedContact:true,billingAuthorized:false});
});
it('BTV aceita empresa única sem telefone, sem permissão ou com um remetente internacional',async()=>{
  for(const celular of ['5599999999999',[sender],null,undefined]){
    const context=mock({codcliente:28,cadastro:'11.222.333/0001-81',celular});
    expect(await verifyBtvDocument(cfg,context,document)).toMatchObject({customerRef,document,recognizedContact:false,billingAuthorized:false});
  }
  const minimal={...cfg,phoneField:undefined,billingField:undefined};
  expect(await verifyBtvDocument(minimal,mock(client),document)).toMatchObject({customerRef,recognizedContact:false,billingAuthorized:false});
  const foreign='14155550100';
  expect(await verifyBtvDocument(cfg,{...mock(client),sender:foreign},document)).toMatchObject({customerRef,recognizedContact:false});
  const ctx={...mock({...client,celular:'+1 (415) 555-0100',permiteFinanceiro:false}),sender:foreign};
  expect(await verifyBtvDocument(cfg,ctx,document)).toMatchObject({customerRef,recognizedContact:true,billingAuthorized:false});
  expect(await prepareBtv(minimal,ctx,{kind:'BTV_GET_CLIENT_CONTEXT'})).toBeNull();
  expect(await prepareBtv(minimal,ctx,write)).toBeNull();
  expect(ctx.sent).toHaveLength(1);
});
it('BTV bloqueia CNPJ ambíguo, divergente, com erro ou chave de cliente inválida',async()=>{
  for(const body of [[client,client],{data:[client],ok:false},{status:0,data:[client]},{...client,cadastro:'12345678000195'},
    {...client,cadastro:'00000000000'},{...client,codcliente:sender},{...client,codcliente:document},
    {...client,cod_cliente:12},{...client,codcliente:null},{...client,cadastro:null},{...client,codcliente:'12345678909'},
    {data:[client],clientes:[client]},{data:[client],error:'erro'},{data:[client],total:2},
    {data:[client],next_page:2},{data:[client],pagination:{has_more:true}},new Error('offline')]){
    expect(await verifyBtvDocument(cfg,mock(body),document)).toBeNull();
  }
});
it('BTV valida escopo, mapeamento, origem, cofre e revisão antes de qualquer GET',async()=>{
  const ctx=mock(client);
  for(const change of [{organizationId:randomUUID()},{phoneField:'constructor'},{documentField:undefined},
    {credentialId:randomUUID()},{credentialRevision:2},{origin:'https://other.example.test'},{origin:origin+'/path'}]){
    expect(await verifyBtvDocument({...cfg,...change},ctx,document)).toBeNull();
  }
  expect(await verifyBtvDocument(cfg,ctx,'123')).toBeNull();
  for(const invalid of ['12345678909','123.456.789-09','11.222.333/0001-80','00000000000000']){
    expect(await verifyBtvDocument(cfg,ctx,invalid)).toBeNull();
  }
  expect(await verifyBtvDocument(cfg,{...ctx,sender:'9'},document)).toBeNull();
  expect(ctx.sent).toHaveLength(0);
});
it('BTV minimiza o retorno e só expõe códigos de cobranças abertas do titular',async()=>{
  const ctx=mock({cliente:client},[client],{data:{cobrancas:[charge,{codcobranca:'96',codcliente:28}]}});
  const find=await prepareBtv(cfg,ctx,{kind:'BTV_FIND_CLIENT'});
  expect(ctx.sent).toHaveLength(0);
  expect(await find!()).toEqual({organizationId,customerRef});
  const read=await prepareBtv(cfg,ctx,{kind:'BTV_GET_CLIENT_CONTEXT'});
  expect(await read!()).toEqual({organizationId,customerRef,billingAuthorized:true,chargeRefs:['92','96']});
  expect(ctx.sent.map(req=>req.url)).toEqual([origin+'/cliente?codcliente=28',origin+'/cliente?codcliente=28',
    origin+'/cobrancas?codcliente=28&abertas=1']);
});
it('BTV não prepara escrita se a consulta atual não provar a titularidade e o acesso financeiro',async()=>{
  for(const [who,rows] of [
    [{...client,permiteFinanceiro:false},[charge]],[{...client,codcliente:7},[charge]],[client,[]],[client,[charge,charge]],
    [client,[{...charge,cod_cliente:5}]],[client,[{...charge,aberta:false}]],[client,[{...charge,status:'PAGA'}]],
    [client,[{...charge,aberta:'n'}]],[client,[{...charge,pago:'SIM'}]],[client,{codcliente:3,data:[charge]}],
    [client,[{codcobranca:92}]],[client,{status:0,data:[charge]}],[client,[{...charge,codcobranca:55}]],
    [client,{data:Array.from({length:101},(_,index)=>({...charge,codcobranca:index+1}))}],[client,new Error('offline')],
  ]){
    const ctx=mock(who,rows,file);
    expect(await prepareBtv(cfg,ctx,write)).toBeNull();
    expect(ctx.sent.every(req=>req.method==='GET')).toBe(true);
    expect(ctx.saveDocument).not.toHaveBeenCalled();
  }
});
it('BTV não escreve por padrão nem aceita operação, revisão, confirmação ou contexto inválidos',async()=>{
  const ctx=mock(client,[charge],file);
  const readOnly=BtvConfigSchema.parse({...cfg,mode:undefined});
  expect(readOnly.mode).toBe('READ_ONLY');
  expect(await prepareBtv(readOnly,ctx,write)).toBeNull();
  expect(await prepareBtv({...cfg,documentOrigin:undefined},ctx,write)).toBeNull();
  expect(await prepareBtv(cfg,ctx,{...write,confirmationId:'1'})).toBeNull();
  expect(await prepareBtv(cfg,ctx,{...write,chargeRef:'1&2'})).toBeNull();
  expect(await prepareBtv(cfg,ctx,{kind:'KSYS_FIND_CLIENT'})).toBeNull();
  for(const changes of [{organizationId:randomUUID()},{customerRef:'010'},{customerRef:'9'.repeat(18)},
    {idempotencyKey:'bad'},{saveDocument:undefined},{authorize:undefined}]){
    expect(await prepareBtv(cfg,{...ctx,...changes},write)).toBeNull();
  }
  expect(ctx.sent).toHaveLength(0);
});
it('BTV revalida antes do POST, protege a URL e nunca repete a emissão',async()=>{
  const ctx=mock(client,[charge],{data:file});
  const dispatch=await prepareBtv(cfg,ctx,write);
  expect(ctx.sent.map(req=>req.method)).toEqual(['GET','GET']);
  const reply=await dispatch!();
  expect(reply).toEqual({organizationId,customerRef,chargeRef,reference,confirmed:true});
  expect(ctx.saveDocument).toHaveBeenCalledWith(url);
  expect(ctx.authorize).toHaveBeenCalled();
  expect(ctx.sent[2]).toMatchObject({method:'POST',url:origin+'/cobranca/segundaVia',
    headers:{'idempotency-key':ctx.idempotencyKey},retryAttempts:0,redirectLimit:0});
  expect(JSON.parse(ctx.sent[2]!.body!)).toEqual({codcliente:28,codcobranca:92});
  expect(await dispatch!()).toBeNull();
  expect(ctx.sent).toHaveLength(3);
});
it('BTV recusa perda de autorização entre leitura e emissão',async()=>{
  const ctx=mock(client,[charge],file);
  const dispatch=await prepareBtv(cfg,ctx,write);
  ctx.authorize.mockResolvedValue(false);
  expect(await dispatch!()).toBeNull();
  expect(ctx.sent.every(req=>req.method==='GET')).toBe(true);
  expect(ctx.saveDocument).not.toHaveBeenCalled();
});
it('BTV não publica documento duvidoso, falha, código bruto nem URL fora da origem',async()=>{
  for(const invalid of [new Error('timeout'),{...file,success:false},{...file,status:0},{...file,codcliente:'8'},
    {codcliente:'10',data:file},{...file,cod_cobranca:'7'},{...file,url:url+'2'},{pix:'ignored'},
    {...file,meta:{codcliente:7}},{...file,extra:{link:url+'2'}},
    ...['http://files.example.test/f','https://files.example.test.evil.test/f','https://user@files.example.test/f',
      documentOrigin+'/f#frag','https://other.example.test/f',documentOrigin+'/pay?pix=raw'].map(link_boleto=>({...file,link_boleto}))]){
    const ctx=mock(client,[charge],invalid);
    const dispatch=await prepareBtv(cfg,ctx,write);
    expect(await dispatch!()).toBeNull();
    expect(await dispatch!()).toBeNull();
    expect(ctx.sent).toHaveLength(3);
    expect(ctx.saveDocument).not.toHaveBeenCalled();
  }
});
it('BTV não confirma se a custódia falhar ou devolver uma URL em vez da referência opaca',async()=>{
  for(const result of [null,url,'9'.repeat(44),'raw','X'.repeat(43)]){
    const ctx=mock(client,[charge],file);
    ctx.saveDocument.mockResolvedValue(result);
    const dispatch=await prepareBtv(cfg,ctx,write);
    expect(await dispatch!()).toBeNull();
    expect(ctx.sent).toHaveLength(3);
  }
});

it('aceita o formato de cadastro e cabeçalho do conector Bem-te-vi da central somente no perfil direto',async()=>{
  const row={cli_clientes_codcliente:28,cpfcnpj:document};
  const ctx=mock(row,{...row,cod_cliente:29});
  const value=randomBytes(16).toString('hex');
  ctx.transport.resolveCredential=async()=>({type:'HTTP_HEADER',revision:4,secret:{name:'token',value},metadata:{allowedOrigins:[origin]}});
  const btv={...cfg,documentField:'cpfcnpj',phoneField:undefined};
  expect(await verifyBtvDocument(btv,ctx,document)).toMatchObject({customerRef,recognizedContact:false});
  expect(ctx.sent[0]?.headers?.token).toBe(value);
  expect(ctx.sent[0]?.url).not.toContain(value);
  expect(await verifyBtvDocument(btv,ctx,document)).toBeNull();
  const generic=await createJadeErpHttp(ctx.transport)(organizationId,{organizationId,credentialId,credentialRevision:4,
   url:origin+'/cliente',encode:()=>({}),decode:()=>true},{});
  expect(generic).toBeNull();
  expect(ctx.sent).toHaveLength(2);
});
