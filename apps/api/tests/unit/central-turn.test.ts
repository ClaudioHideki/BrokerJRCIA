import {describe,it,expect,vi} from 'vitest';
import {centralTurn,centralTurnTenants} from '../../src/modules/messaging/central-turn.js';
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
