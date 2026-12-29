import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validateAutomationGraph } from '@jrc/contracts';
import { preparePortablePackage } from '../../src/modules/automation-integrations/portable-package.js';
import { executeAutomation } from '../../src/modules/automations/engine.js';
import type { RuntimeState, PublishedAutomation } from '../../src/modules/automations/types.js';
import { createJadePackage } from '../../src/modules/automations/jade-native-package.js';

function setup(now=new Date('2026-12-29T14:00:00Z')){
 const prepared=preparePortablePackage(createJadePackage(),randomUUID);
 const published=new Map<string,PublishedAutomation>();
 const credentialId=randomUUID(),integrationId=randomUUID();
 for (const flow of prepared.flows){
   for(const node of flow.graph.nodes){
     if(node.type.startsWith('ai-'))Object.assign(node.data,{credentialId,credentialRevision:1});
     if(node.type==='handoff')Object.assign(node.data,{destination:{integrationId,destinationRevision:1,credentialRevision:1,accountId:1,inboxId:7},
        target:{agentId:null,teamId:node.id==='team_billing'?3:node.id==='team_support'?1:2}});
   }
   published.set(flow.id,{automationId:flow.id,version:1,runtimeStateVersion:2,graph:flow.graph});
 }
 let state:RuntimeState|undefined;
 async function turn(text:string,output?:unknown,outcome='success'){
   const result=await executeAutomation(published.get(prepared.rootId)!,{now,eventType:output===undefined?'MESSAGE':'RESUME',text,
    ...(state?.waiting?.waitId?{inputWait:{waitId:state.waiting.waitId,admittedAt:now.getTime()}}:{}),
    ...(output===undefined?{}:{payload:{outcome,output}})},async id=>published.get(id)!,state);
   state=result.state;
   return result;
 }
 return {prepared,published,turn};
}
describe('Jade nativa no Flow',()=>{
 it('gives intent and info one previous public question without assistant, ERP or other session data',async()=>{
   const {turn}=setup();
   const original='Como acesso a plataforma de demonstração?';
   await turn(original);
   await turn('','JRC_CONVERSAS');
   const wait=await turn('','Conteúdo privado de uma resposta anterior');
   Object.assign(wait.state.variables,{pedido:'Dado interno da empresa',comprovante:'protocolo secreto',linkSeguro:'https://example.test/secret'});
   const classifier=await turn('E no celular?');
   const reply=await turn('','INFORMACAO');
   for(const event of [classifier,reply]){
     const job=event.effects.find(e=>e.kind==='IO_AI')!.payload;
     expect(job.content).toContain(original);
     expect(job.content).toContain('E no celular?');
     expect(JSON.stringify(job)).not.toMatch(/privado de uma resposta|Dado interno|protocolo secreto|example\.test/);
   }
   await turn('','Resposta da segunda pergunta');
   const third=await turn('E em um tablet?');
   expect(third.effects[0]!.payload.content).toContain('E no celular?');
   expect(third.effects[0]!.payload.content).not.toContain(original);
   expect((await turn('','PESSOA_COMERCIAL')).state).not.toHaveProperty('jadeQuestions');
   expect(JSON.stringify((await setup().turn('Outra sessão')).effects)).not.toContain(original);
 });
 it.each(['Meu CNPJ é 12.345.678/0001-00','Boleto da fatura XYZ','https://example.test/secret',
   'CPF 123.456.789-00','Protocolo ABCDEF','Senha de acesso: fictícia','{{linkSeguro}}','Contato cliente@example.test'])(
   'excludes protected or templated material from native follow-up context',async question=>{
     const {turn}=setup();
     await turn(question);
     await turn('','INFORMACAO');
     const wait=await turn('','Resposta de teste');
     expect(wait.state).not.toHaveProperty('jadeQuestions');
     const next=await turn('Pode explicar melhor?');
     expect(next.effects[0]!.payload.content).not.toContain(question);
   });
 it('imports editable, versioned subflows without a tenant, webhook or embedded credentials',()=>{
  const {prepared,published}=setup();
  expect(prepared.flows).toHaveLength(6);
  expect(JSON.stringify(createJadePackage())).not.toMatch(/n8n|https?:|credentialId|inboxId|teamId/i);
  expect(prepared.requirements.filter(r=>r.kind==='HANDOFF')).toHaveLength(3);
  for(const flow of published.values())expect(validateAutomationGraph(flow.graph)).toEqual([]);
 });
 it('asks for text on an unintelligible first turn and handles a direct commercial handoff',async()=>{
  const {turn}=setup();
  const first=await turn('');
  expect(first.state.waiting?.kind).toBe('EVENT');
  expect((await turn('quero contratar')).state.waiting?.kind).toBe('IO');
  const handoff=await turn('','COMERCIAL');
  expect(handoff.status).toBe('HANDOFF');
  expect(handoff.effects.filter(e=>e.kind==='HANDOFF')).toHaveLength(1);
 });
 it('keeps legacy shortcuts as input only and preserves the original issue',async()=>{
   const {turn}=setup();
   expect((await turn('1')).state.waiting?.nodeId).toBe('support_detail');
   const issue=await turn('sem sinal');
   expect(issue.state.variables.pedido).toBe('sem sinal');
   expect(issue.state.waiting?.nodeId).toBe('issue_identity');
   const other=setup();
   await other.turn('1');
   expect((await other.turn('SAIR')).status).toBe('COMPLETED');
 });
 it('uses conversational prompts, including recovery and classifier instructions',()=>{
   const nodes=createJadePackage().flows.flatMap(flow=>flow.graph.nodes);
   for(const node of nodes){
     for(const text of [node.label,node.data.text,node.data.errorMessage,node.data.content]){
       if(typeof text==='string')expect(text).not.toMatch(/\bmenu\b|\b(?:1|2|3)\s*(?:para|[.)-])|(?:digit\w+|opção)\s*\d/i);
     }
   }
   expect(nodes.find(n=>n.id==='menu')?.data.text).toContain('Jade');
   expect(nodes.find(n=>n.id==='intent')?.data.categories).toContain('SUPORTE_SEM_RELATO');
 });
 it('lets someone greet Jade, explain an issue in their own words and ask for a human',async()=>{
   const {turn}=setup();
   await turn('Boa tarde');
   const greeting=await turn('','SAUDACAO');
   expect(greeting.state.waiting?.nodeId).toBe('menu');
   expect(greeting.effects[0]?.payload.text).toContain('Jade');
   const first=await turn('Preciso de ajuda técnica');
   expect(first.state.variables.pedido).toBe('Preciso de ajuda técnica');
   expect((await turn('','SUPORTE_SEM_RELATO')).state.waiting?.nodeId).toBe('support_detail');
   const human=await turn('Quero falar com um atendente, por favor');
   expect(human.effects.map(e=>e.nodeId)).toEqual(['team_support']);
 });
 it.each(['error','timeout','unknown'])('keeps a direct path to the finance team after AI %s',async outcome=>{
   const {turn}=setup();
   await turn('Tenho uma dúvida');
   const fallback=await turn('',null,outcome);
   expect(fallback.state.waiting?.nodeId).toBe('clarify');
   expect((await turn('Financeiro')).effects.map(e=>e.nodeId)).toEqual(['team_billing']);
 });
 it.each([
   ['PESSOA_SUPORTE','team_support'],['PESSOA_FINANCEIRO','team_billing'],['PESSOA_COMERCIAL','team_sales'],
 ] as const)('honours %s before starting an identity check or an ERP request',async(intent,team)=>{
   const {turn}=setup();
   await turn('Quero falar com a equipe');
   const result=await turn('',intent);
   expect(result.status).toBe('HANDOFF');
   expect(result.effects.map(e=>e.nodeId)).toEqual([team]);
 });
 it('uses the same human fallback if the knowledge reply fails',async()=>{
   const {turn}=setup();
   await turn('Quero saber mais sobre a empresa');
   expect((await turn('','INFORMACAO')).state.waiting?.nodeId).toBe('info');
   expect((await turn('',null,'error')).state.waiting?.nodeId).toBe('clarify');
   expect((await turn(' comercial ')).effects.map(e=>e.nodeId)).toEqual(['team_sales']);
 });
 it('collects sales context and does not request a document for a commercial enquiry',async()=>{
   const {turn}=setup();
   await turn('Gostaria de saber mais sobre os serviços');
   expect((await turn('','COMERCIAL_SEM_DETALHE')).state.waiting?.nodeId).toBe('sales_detail');
   const sales=await turn('Quero uma proposta para minha empresa');
   expect(sales.state.variables.pedido).toBe('Quero uma proposta para minha empresa');
   expect(sales.effects.map(e=>e.nodeId)).toEqual(['team_sales']);
 });
 it('ends an informational exchange when the customer declines more help',async()=>{
   const {turn}=setup();
   await turn('Qual o horário?');
   await turn('','INFORMACAO');
   expect((await turn('','Confira o horário de atendimento.')).state.waiting?.nodeId).toBe('continue');
   expect((await turn('Não')).status).toBe('COMPLETED');
 });
 it('requires a separate financial confirmation even after understanding the request',async()=>{
   const {turn}=setup();
   await turn('Quero receber a segunda via');
   await turn('','SEGUNDA_VIA');
   await turn('','link seguro');
   expect((await turn('','VERIFIED')).state.waiting?.nodeId).toBe('billing_lookup');
   expect((await turn('','CLEAR')).state.waiting?.nodeId).toBe('billing_confirm');
   expect((await turn('sim')).state.waiting?.nodeId).toBe('billing_write');
 });
 it('keeps self-service open on Friday night and announces human hours only on transfer',async()=>{
   const {turn}=setup(new Date('2026-12-18T23:00:00Z'));
   expect((await turn('2')).state.waiting?.nodeId).toBe('issue_identity');
   await turn('','link seguro');
   expect((await turn('','DENIED')).effects.map(e=>e.nodeId)).toEqual(['closed','team_billing']);
 });
 it('never asks the AI to confirm a write and transfers failed validation to Finance',async()=>{
  const {turn}=setup();
  await turn('preciso da segunda via');
  expect((await turn('','SEGUNDA_VIA')).state.waiting?.nodeId).toBe('issue_identity');
  expect((await turn('','link seguro')).state.waiting?.nodeId).toBe('wait_identity');
  const blocked=await turn('','DENIED');
  expect(blocked.status).toBe('HANDOFF');
  expect(blocked.effects.at(-1)?.nodeId).toBe('team_billing');
 });
 it('requires explicit confirmation, preserves subject and prevents an unconfirmed write',async()=>{
  const {turn}=setup();
  await turn('sem sinal');
  await turn('','SUPORTE');
  await turn('','link seguro');
  const check=await turn('','VERIFIED');
  expect(check.state.waiting?.nodeId).toBe('support_lookup');
  const prompt=await turn('','CLEAR');
  expect(prompt.state.waiting?.nodeId).toBe('support_confirm');
  const refused=await turn('não');
  expect(refused.status).toBe('HANDOFF');
  expect(refused.effects.some(e=>e.nodeId==='support_write')).toBe(false);
 });
});
