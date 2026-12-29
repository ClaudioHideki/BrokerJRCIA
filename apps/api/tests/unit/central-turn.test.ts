import {describe,it,expect,vi} from 'vitest';
import {centralTurn,centralTurnTenants,centralTurnPolicy} from '../../src/modules/messaging/central-turn.js';
const tenant='12345678-1111-4111-8111-222222222222';
describe('Envio sequencial de mensagens já prontas',()=>{
 it('aceita só a lista explícita inteira e mantém uma tentativa por padrão',async()=>{
  expect(centralTurnTenants(undefined).size).toBe(0);
  expect(centralTurnTenants(tenant+',*').size).toBe(0);
  expect(centralTurnTenants(' '+tenant+','+tenant).size).toBe(1);
  const next=vi.fn(async()=>'CONFIRMED' as const);
  expect(await centralTurn(next)).toBe(true);
  expect(next).toHaveBeenCalledTimes(1);
 });
 it('não faz uma consulta extra em fila vazia nem tenta novamente após resultado incerto',async()=>{
  for(const status of [false,true] as const){
   const next=vi.fn(async()=>status);
   expect(await centralTurn(next,new AbortController().signal)).toBe(status);
   expect(next).toHaveBeenCalledTimes(1);
  }
 });
 it('respeita desligamento, relógio e limite por empresa',async()=>{
  const ctrl=new AbortController();
  let time=0;
  const next=vi.fn(async()=>'CONFIRMED' as const);
  expect(await centralTurn(next,ctrl.signal,()=>time)).toBe(true);
  expect(next).toHaveBeenCalledTimes(4);
  next.mockClear();
  expect(await centralTurn(next,ctrl.signal,()=>time+=950)).toBe(true);
  expect(next).toHaveBeenCalledTimes(1);
  ctrl.abort();
  expect(await centralTurn(next,ctrl.signal)).toBe(false);
  expect(next).toHaveBeenCalledTimes(1);
 });
 it('para no primeiro resultado sem confirmação e aguarda cada tarefa na ordem',async()=>{
  const next=vi.fn().mockResolvedValueOnce('CONFIRMED').mockResolvedValueOnce(true).mockResolvedValue(false);
  expect(await centralTurn(next,new AbortController().signal)).toBe(true);
  expect(next).toHaveBeenCalledTimes(2);
 });
});

describe('Segunda resposta restrita ao turno confirmado',()=>{
 const channel='56780000-1111-4111-8111-222222222222',automation='abcd0000-1111-4111-8111-222222222222';
 const scope={organizationId:tenant,channelId:channel,automationId:automation,version:3};
 const setting=[tenant,channel,automation,'3'].join('/');
 const confirmed={...scope,status:'CONFIRMED' as const,attemptId:'first'};
 it('inicia uma única continuação identificada mesmo com recibo após 1,66 s',async()=>{
  let elapsed=0;
  const calls:unknown[]=[];
  const result=await centralTurn(async continuation=>{
   calls.push(continuation);
   elapsed+=1660;
   return confirmed;
  },{scope,signal:new AbortController().signal},()=>elapsed);
  expect(result).toBe(true);
  expect(calls).toEqual([undefined,{scope,after:'first'}]);
 });
 it('só habilita a empresa em execução contínua com os quatro componentes válidos',()=>{
  const signal=new AbortController().signal;
  const env={FLOW_CENTRAL_PAIR_SCOPE:setting};
  expect(centralTurnPolicy(env,true)(tenant,signal)).toEqual({scope,signal});
  expect(centralTurnPolicy(env,true)(channel,signal)).toBeUndefined();
  expect(centralTurnPolicy(env,false)(tenant,signal)).toBeUndefined();
  expect(centralTurnPolicy({},true)(tenant,signal)).toBeUndefined();
  for(const bad of ['*',tenant,setting+'/1',setting+',*',setting.replace(channel,'*'),setting.replace(automation,'*'),
    ...['','-1','0','01','1.5','1e2','2147483648'].map(version=>setting.slice(0,-1)+version)]){
   expect(centralTurnPolicy({FLOW_CENTRAL_PAIR_SCOPE:bad},true)(tenant,signal)).toBeUndefined();
  }
 });
 it('mantém a lista ampla anterior para as demais empresas e prioriza o escopo na sobreposição',()=>{
  const signal=new AbortController().signal;
  const policy=centralTurnPolicy({FLOW_CENTRAL_PAIR_SCOPE:setting,FLOW_CENTRAL_BURST_ORGS:tenant+','+channel},true);
  expect(policy(tenant,signal)).toEqual({scope,signal});
  expect(policy(channel,signal)).toBe(signal);
  expect(policy(automation,signal)).toBeUndefined();
 });
 it('não continua para outro canal, empresa, automação, versão ou sem confirmação identificada',async()=>{
  for(const result of [false,true,'CONFIRMED',{...confirmed,organizationId:channel},
    {...confirmed,channelId:tenant},{...confirmed,automationId:channel},{...confirmed,version:4}] as const){
   const calls:unknown[]=[];
   await centralTurn(async continuation=>{calls.push(continuation);return result;},{scope,signal:new AbortController().signal});
   expect(calls).toEqual([undefined]);
  }
 });
 it('interrompe antes de reservar se o worker encerrou durante ou antes do primeiro envio',async()=>{
  const ctrl=new AbortController(),mode={scope,signal:ctrl.signal};
  let count=0;
  const next=async()=>{count++;ctrl.abort();return confirmed;};
  expect(await centralTurn(next,mode)).toBe(true);
  expect(await centralTurn(next,mode)).toBe(false);
  expect(count).toBe(1);
 });
});
