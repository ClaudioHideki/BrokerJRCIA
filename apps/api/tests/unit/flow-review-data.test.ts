import {expect,it} from 'vitest';
import {runReview} from '../../../../packages/contracts/src/flow-review.js';

const ctx={event:'lab',stamp:'20000101000000',hours:true,contact:'LAB'};
const test=(step:string[],vars:Record<string,string>)=>runReview({steps:[step]},vars,ctx);
it('protects human ownership and refuses inferred or negative campaign intent',()=>{
  const step=['campaign','route','original','message','first','agent','state','event','origin','SITE','A','B','trial'];
  const run=(message:string,state='BOT_ACTIVE')=>test(step,{message,state})?.vars.route;
  expect(run('Quero conhecer Trial')).toBe('B');
  for(const msg of ['Não quero Trial','Quero falar com uma pessoa sobre Trial','{"message":"Quero Trial"}','Especialista'])
    expect(run(msg)).toBe('A');
  for(const state of ['HANDOFF_PENDING','HUMAN_ACTIVE'])expect(run('Quero Trial',state)).toBe('A');
});
it('only accepts a callback from the same campaign, agent and session',()=>{
  const step=['callback','act','payload','session','name','phone','B','X','base','named','both'];
  const run=(id:string)=>test(step,{act:'base',session:'s',payload:encodeURIComponent(JSON.stringify({
    agent:'B',campaign_id:'X',conversation_id:id,nome_cliente:'Teste',telefone_retorno:'55'+'1'.repeat(2)+'9'+'1'.repeat(8)
  }))})?.vars;
  expect(run('s')).toMatchObject({name:'Teste',act:'both'});
  expect(run('other')).toEqual({});
});

it('does not associate a foreign invoice and rejects ambiguous replies',()=>{
  const customer=test(['billing','customer'],{dados_clientes:'{"data":[{"codcliente":3}]}'});
  expect(customer?.vars.cod_cliente).toBe('3');
  const invoice={codcliente:3,codplano:9,codcobranca:10};
  const menu=test(['billing','list'],{...customer?.vars,api_planos_raw:'[{"codplano":9,"nome":"A"}]',
    api_cobrancas_raw:JSON.stringify([invoice,invoice,{...invoice,codcliente:4,codcobranca:99}])});
  expect(menu?.vars.total_cobrancas_planos).toBe('1');
  for(const [choice,expected] of [['1','10'],['2',''],['1.2',''],['0','']] as const){
    expect(test(['billing','choose'],{...menu?.vars,cobranca_escolhida:choice})?.vars.id_cobranca).toBe(expected);
  }
  expect(test(['billing','bill'],{api_segunda_via_raw:'{"link":"http://example.invalid"}'})?.vars.segunda_via_disponivel).toBe('false');
  const msg=test(['billing','bill'],{api_segunda_via_raw:'{"data":[{"link":"https://example.invalid/test"}]}'});
  expect(msg?.vars.segunda_via_disponivel).toBe('true');
  expect(msg?.vars.mensagem_segunda_via).not.toContain('https');
});
it('filters orders, refuses mixed results, limits pages and never returns external links',()=>{
  const step=['orders','http','option','raw','os','error','status','count','message'];
  const run=(raw:string,option='2',http='200')=>test(step,{raw,option,http,os:'X'})?.vars;
  const data=[{os:'X',status:'Entregue'},{os:'B',status:'Em produção'}];
  expect(run(JSON.stringify({data}))).toMatchObject({status:'SUCESSO',count:'1'});
  expect(run(JSON.stringify(data),'3')?.message).toContain('Entregue');
  expect(run('[{"os":"Y"}]','3')?.status).toBe('OS_DIVERGENTE');
  expect(run('[{"os":"X"},{}]')?.status).toBe('RESPOSTA_INVALIDA');
  expect(run('[]')?.status).toBe('SEM_PEDIDOS');
  expect(run('','1','403')?.status).toBe('ERRO_AUTENTICACAO');
  expect(run(JSON.stringify(Array.from({length:41},(_,i)=>({os:String(i+1)}))))?.message).toContain('40 de 41');
});
it('preserves paired synthetic ids and rejects a stale cross-bot context',()=>{
  const ids=test(['start','id','turn','form'],{});
  expect(ids?.vars.turn).toBe('form-lab-start');
  const step=['continue','payload','session','forward','schema','from','to'];
  const payload={schema:'schema',source:'from',destination:'to',tenant_id:'LAB',telefone:'LAB',
    issued_at:'1999-12-31T23:59:00Z',expires_at:'2000-01-01T00:10:00Z',conversation_id:'demo'};
  const run=(v:object)=>test(step,{payload:encodeURIComponent(JSON.stringify({...payload,...v}))})?.vars;
  expect(run({})?.session).toBe('demo');
  for(const v of [{tenant_id:'other'},{telefone:'other'},{expires_at:'1999-12-31T23:59:59Z'},{expires_at:'2000-01-01T00:15:00Z'}]){
    expect(run(v)).toEqual({session:'lab-lab',forward:''});
  }
});
