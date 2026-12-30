import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AiNodeConfigSchema, openAIConversationModels, validateAutomationGraph, type AutomationGraphV1 } from '@jrc/contracts';
import { preparePortablePackage } from '../../src/modules/automation-integrations/portable-package.js';
import { createAutomationPackageService } from '../../src/modules/automation-integrations/package-service.js';
import { assertAiCredentialPolicy } from '../../src/modules/automations/ai-policy.js';
import { executeAutomation } from '../../src/modules/automations/engine.js';
import { simulateConversation,type SimulationInput } from '../../src/modules/automations/simulation.js';
import type { RuntimeState, PublishedAutomation } from '../../src/modules/automations/types.js';
import { createJadePackage } from '../../src/modules/automations/jade-native-package.js';
import { admitJadeAudio, markJadeReplies } from '../../src/modules/automations/jade-voice.js';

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
 async function turn(text:string,output?:unknown,outcome='success',audio=false){
   const media={source:'CANONICAL_MESSAGE' as const,kind:'audio' as const,fileName:'teste.ogg',messageId:randomUUID(),mediaId:randomUUID()};
   const result=await executeAutomation(published.get(prepared.rootId)!,{now,eventType:output===undefined?'MESSAGE':'RESUME',text,
    ...(audio?{media,jadeVoice:{messageId:media.messageId,mediaId:media.mediaId,text}}:{}),
    ...(state?.waiting?.waitId?{inputWait:{waitId:state.waiting.waitId,admittedAt:now.getTime()}}:{}),
    ...(output===undefined?{}:{payload:{outcome,output}})},async id=>published.get(id)!,state);
   state=result.state;
   return result;
 }
 return {prepared,published,turn};
}
async function verifiedSupport(){
 const {turn}=setup();
 await turn('Estou com problema no meu ramal');
 await turn('','SUPORTE');
 await turn('','https://example.test/identidade');
 const start=await turn('','VERIFIED');
 expect(start.state.waiting?.nodeId).toBe('help');
 expect(start.effects[0]?.payload.content).toContain('Estou com problema no meu ramal');
 expect(JSON.stringify(start.effects)).not.toMatch(/example\.test|VERIFIED/);
 return turn;
}
describe('Jade nativa no Flow',()=>{
 const mockAI=(nodeId:string,output:string)=>({type:'AI_RESPONSE',nodeId,outcome:'success',output} as const);
 const mockHttp=(nodeId:string,body:string)=>({type:'HTTP_RESPONSE',nodeId,outcome:'success',status:200,body} as const);
 function simulateDraft(events:NonNullable<SimulationInput['events']>){
   const {prepared,published}=setup();
   return simulateConversation(published.get(prepared.rootId)!,{text:'Pedido fictício',events},async id=>published.get(id)!);
 }
 const link='https://identificacao.example.invalid/demo';
 const identify=[mockHttp('issue_identity',link),mockHttp('wait_identity','VERIFIED')];
 it('simula o recibo de identificação do subfluxo e abre o Help sem exibir um envelope HTTP',async()=>{
   const result=await simulateDraft([mockAI('intent','SUPORTE'),...identify]);
   expect(result.state.variables).toMatchObject({linkSeguro:link,validacao:'VERIFIED'});
   expect(result.aiWait?.nodeId).toBe('help');
   const invite=result.effects.find(e=>e.nodeId==='invite')?.payload.text;
   expect(invite).toContain(link);
   expect(invite).not.toContain('headers');
 });
 it.each(['support','billing'])('simula consulta %s sem pular a confirmação por escrito',async sector=>{
   const sales=sector==='billing';
   const events=[mockAI('intent',sales?'SEGUNDA_VIA':'SUPORTE'),...identify,
     ...(sales?[]:[mockAI('help','CREATE_TICKET')]),mockHttp(sector+'_lookup','CLEAR')];
   const result=await simulateDraft(events);
   expect(result.wait?.nodeId).toBe(sector+'_confirm');
   expect(result.state.variables.situacao).toBe('CLEAR');
   expect(result.effects.some(e=>e.nodeId===sector+'_write')).toBe(false);
   const denied=await simulateDraft([...events,{type:'MESSAGE',text:'NÃO'}]);
   expect(denied.status).toBe('HANDOFF');
   expect(denied.effects.some(e=>e.nodeId===sector+'_write')).toBe(false);
   const receipt=await simulateDraft([...events,{type:'MESSAGE',text:'SIM'},mockHttp(sector+'_write','Recibo fictício')]);
   expect(receipt.state.variables.comprovante).toBe('Recibo fictício');
   expect(receipt.status).toBe('COMPLETED');
 });
 it.each(['support','billing'])('em leitura, encaminha %s uma vez sem oferecer uma operação indisponível',async sector=>{
   const billing=sector==='billing';
   const result=await simulateDraft([mockAI('intent',billing?'SEGUNDA_VIA':'SUPORTE'),...identify,
     ...(billing?[]:[mockAI('help','CREATE_TICKET')]),mockHttp(sector+'_lookup','REVIEW')]);
   expect(result.status).toBe('HANDOFF');
   expect(result.effects.filter(e=>e.kind==='HANDOFF').map(e=>e.nodeId)).toEqual(['team_'+sector]);
   expect(result.effects.some(e=>[sector+'_confirm',sector+'_write','receipt'].includes(e.nodeId))).toBe(false);
 });
 it('não aceita recusa, tempo limite ou um erro HTTP como validação da empresa',async()=>{
   const prefix=[mockAI('intent','SUPORTE'),mockHttp('issue_identity',link)];
   for(const event of [mockHttp('wait_identity','DENIED'),{type:'HTTP_RESPONSE',nodeId:'wait_identity',outcome:'timeout'} as const,
     {type:'HTTP_RESPONSE',nodeId:'wait_identity',outcome:'server_error',status:500,body:'VERIFIED'} as const]){
     const result=await simulateDraft([...prefix,event]);
     expect(result.status).toBe('HANDOFF');
     expect(result.effects.some(e=>e.nodeId==='help')).toBe(false);
   }
 });
 it('imports through the package service as six drafts with four locally bindable AI nodes',async()=>{
   const org=randomUUID(),graphs=new Map<string,AutomationGraphV1>();
   const service=createAutomationPackageService({
     transact:async(tenant,work)=>{
       expect(tenant).toBe(org);
       return work({query:async(sql:string)=>{
         if(/tenant_is_active/i.test(sql))return {rows:[{active:true}]};
         if(/from organizations/i.test(sql))return {rows:[{status:'ACTIVE',moduleEnabled:true}]};
         if(/INSERT INTO idempotency_records/i.test(sql))return {rows:[{id:randomUUID()}]};
         if(/(?:DELETE FROM|UPDATE) idempotency_records/i.test(sql))return {rows:[]};
         throw Error('Unexpected draft import query');
       }} as never);
     },
     repository:{insertDefinition:async(_:unknown,flow:{org:string;id:string;graph:AutomationGraphV1})=>{
       expect(flow.org).toBe(org);
       graphs.set(flow.id,flow.graph);
     }} as never,
     store:{insert:async(_:unknown,record:{state:string})=>expect(record.state).toBe('DRAFT')} as never,
     automations:{} as never,
   });
   const saved=await service.import(org,createJadePackage(),randomUUID());
   expect(saved.state).toBe('DRAFT');
   expect(graphs.size).toBe(6);
   expect(saved.requirements.filter(r=>r.kind==='CREDENTIAL').map(r=>r.nodeId).sort()).toEqual(['finance_analysis','help','info','intent']);
   for(const node of graphs.get(saved.rootId)!.nodes.filter(n=>n.type.startsWith('ai-'))){
     expect(node.data.credentialId).toBeUndefined();
     for(const model of openAIConversationModels){
       const credentialId=randomUUID();
       const config=AiNodeConfigSchema.parse({...node.data,credentialId,credentialRevision:2,model});
       const current={id:credentialId,organizationId:org,type:'AI_PROVIDER',status:'ACTIVE',revision:2,
         metadata:{openaiModel:model,aiPolicy:{monthlyCostMicros:Number.MAX_SAFE_INTEGER,
           models:[{name:model,inputMicrosPerMillion:1,outputMicrosPerMillion:1}]}}};
       expect(assertAiCredentialPolicy(org,config,current).model.name).toBe(model);
       expect(()=>assertAiCredentialPolicy(randomUUID(),config,current)).toThrow();
     }
   }
 });
 it('matches audio for conversational Help prompts across async turns and keeps confirmation in writing',async()=>{
   const {turn,prepared,published}=setup();
   const graph=published.get(prepared.rootId)!.graph;
   const policy={organizationId:randomUUID(),channelId:randomUUID(),automationId:prepared.rootId,version:1,
     credentialId:randomUUID(),credentialRevision:1,inputNodes:['help_question'],replyNodes:['help_question'],maxMonthlyCalls:10};
   const audio={source:'CANONICAL_MESSAGE' as const,kind:'audio' as const,fileName:'teste.ogg',messageId:randomUUID(),mediaId:randomUUID()};
   await turn('Meu ramal não liga',undefined,'success',true);
   await turn('','SUPORTE');
   await turn('','link seguro');
   await turn('','VERIFIED');
   const question=await turn('','TECNOLOGIA');
   markJadeReplies(policy,{...policy,...question},graph,question);
   expect(question.effects).toHaveLength(1);
   expect(question.effects[0]?.payload.jadeVoice).toEqual({automationId:prepared.rootId,version:1});
   expect(admitJadeAudio(policy,{...policy,...question},graph,audio)).toBe(true);
   await turn('É o aplicativo, não consigo ligar para ninguém.',undefined,'success',true);
   const next=await turn('','REGISTRO');
   markJadeReplies(policy,{...policy,...next},graph,next);
   expect(next.effects[0]?.payload.jadeVoice).toBeDefined();
   await turn('Mensagem de erro na tela.');
   const written=await turn('','TESTE');
   markJadeReplies(policy,{...policy,...written},graph,written);
   expect(written.effects[0]?.payload.jadeVoice).toBeUndefined();
   await turn('A ligação interna também falhou',undefined,'success',true);
   await turn('','CREATE_TICKET');
   const confirmation=await turn('','CLEAR');
   markJadeReplies(policy,{...policy,...confirmation},graph,confirmation);
   expect(confirmation.state.waiting?.nodeId).toBe('support_confirm');
   expect(confirmation.effects[0]?.payload.jadeVoice).toBeUndefined();
   expect(admitJadeAudio(policy,{...policy,...confirmation},graph,audio)).toBe(false);
 });
 it('avoids a second introduction and keeps reception away from technical diagnosis',async()=>{
   const {turn}=setup();
   const greeting=await turn('Oi');
   expect(greeting.effects[0]?.payload.content).toMatch(/não faça diagnóstico/i);
   await turn('','SAUDACAO');
   await turn('Olá');
   expect((await turn('','SAUDACAO')).effects[0]?.payload.text).not.toContain('Sou a Jade');
 });
 it('stops triage immediately on a human request without losing the support issue',async()=>{
   const turn=await verifiedSupport();
   await turn('','TECNOLOGIA');
   const handoff=await turn('Não tá ligando, não tá funcionando. Como que eu posso resolver isso? Como que eu posso falar com o atendente?');
   expect(handoff.effects.map(e=>e.nodeId)).toEqual(['team_support']);
   expect(handoff.state.variables.pedido).toContain('problema no meu ramal');
   expect(handoff.state.variables.pedido).toContain('Não tá ligando');
 });
 it.each(['SUPORTE','SUPORTE_SEM_RELATO'])('never starts technical triage if the customer already asked for a human (%s)',async intent=>{
   const {turn}=setup();
   await turn('Não consigo ligar, quero um atendente');
   expect((await turn('',intent)).effects.map(e=>e.nodeId)).toEqual(['team_support']);
 });
 it('retains the exact reported evidence and asks no fourth question even if the model proposes one',async()=>{
   const turn=await verifiedSupport();
   const answers=['Uso o aplicativo','Somente o meu ramal','O aplicativo diz indisponível'];
   for(const [i,choice] of ['TECNOLOGIA','ABRANGENCIA','REGISTRO'].entries()){
     const prompt=await turn('',choice);
     expect(prompt.state.waiting?.nodeId).toBe('help_question');
     expect(String(prompt.effects[0]?.payload.text).match(/\?/g)).toHaveLength(1);
     const next=await turn(answers[i]!);
     for(const answer of answers.slice(0,i+1))expect(next.effects[0]?.payload.content).toContain(answer);
     expect(JSON.stringify(next.effects)).not.toContain('example.test');
   }
   expect((await turn('','TESTE')).state.waiting?.nodeId).toBe('support_lookup');
   expect((await turn('','CLEAR')).state.waiting?.nodeId).toBe('support_confirm');
 });
 it.each(['todos','sim','Todos.','Sim!'])('does not treat "%s" as proof of a test or a resolution and never repeats a question',async reply=>{
   const turn=await verifiedSupport();
   await turn('','ABRANGENCIA');
   const answer=await turn(reply);
   expect(answer.state.waiting?.nodeId).toBe('help_question');
   expect(answer.effects[0]?.payload.text).toMatch(/teste.*resultado/i);
   await turn('Liguei para outro ramal, sem sucesso');
   expect((await turn('','ABRANGENCIA')).state.waiting?.nodeId).toBe('support_lookup');
 });
 it('redacts identifiers and secrets in a follow-up before calling Help again',async()=>{
   const turn=await verifiedSupport();
   await turn('','REGISTRO');
   const answer=await turn('O erro persiste. Meu CNPJ é 12.345.678/0001-00\nSenha: exemplo-inventado');
   const formatted=JSON.stringify(answer.effects);
   expect(formatted).toContain('O erro persiste');
   expect(formatted).not.toMatch(/12\.345|exemplo-inventado|example\.test/);
 });
 it('ends on a reported resolution and hands a model failure to a person without opening a ticket',async()=>{
   const turn=await verifiedSupport();
   await turn('','REGISTRO');
   await turn('Voltou a funcionar');
   expect((await turn('','RESOLVED')).status).toBe('COMPLETED');
   const failed=await verifiedSupport();
   expect((await failed('',null,'timeout')).effects.map(e=>e.nodeId)).toEqual(['team_support']);
 });
 it.each(['negociar','contestar','cancelar'])('keeps a request to %s with Finance even if AI suggests a second copy',async action=>{
   const {turn}=setup();
   await turn('Preciso '+action+' uma cobrança');
   expect((await turn('','SEGUNDA_VIA')).effects.map(e=>e.nodeId)).toEqual(['team_billing']);
 });
 it('lets Finance propose a second copy but never skip the secure company check',async()=>{
   const {turn}=setup();
   await turn('Pode reenviar meu boleto?');
   const review=await turn('','FINANCEIRO');
   expect(review.state.waiting?.nodeId).toBe('finance_analysis');
   expect(review.effects[0]?.payload.content).toContain('Pode reenviar meu boleto?');
   expect((await turn('','SECOND_COPY')).state.waiting?.nodeId).toBe('issue_identity');
 });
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
   ['Comercial.', 'team_sales'],['Quero falar com a equipe comercial, por favor!', 'team_sales'],
   ['Suporte!', 'team_support'],['Pode me passar para o financeiro?', 'team_billing'],
 ])('usa o destino declarado após indisponibilidade da IA para %s',async(text,team)=>{
   const {turn}=setup();
   await turn('Olá');
   expect((await turn('',null,'timeout')).state.waiting?.nodeId).toBe('clarify');
   const result=await turn(text);
   expect(result.effects.map(e=>e.nodeId)).toEqual([team]);
   expect(result.state.variables.pedido).toBe(text);
 });
 it('prefere o pedido explícito ao classificador comercial vago sem perguntar novamente',async()=>{
   const {turn}=setup();
   await turn('Quero falar com a equipe comercial sobre cinco ramais.');
   const result=await turn('','COMERCIAL_SEM_DETALHE');
   expect(result.effects.map(e=>e.nodeId)).toEqual(['team_sales']);
   expect(result.state.variables.intencao).toBe('PESSOA_COMERCIAL');
 });
 it.each([
   ['Quero falar com o suporte','COMERCIAL','PESSOA_SUPORTE','team_support'],
   ['Quero falar com o financeiro','PESSOA_COMERCIAL','PESSOA_FINANCEIRO','team_billing'],
   ['Quero falar com o comercial','PESSOA_FINANCEIRO','PESSOA_COMERCIAL','team_sales'],
   ['Quero falar com o financeiro','PESSOA_SUPORTE','PESSOA_FINANCEIRO','team_billing'],
   ['Quero uma proposta para cinco ramais','COMERCIAL_SEM_DETALHE','COMERCIAL','team_sales'],
 ])('respeita o pedido já informado em %s quando o modelo responde %s',async(text,intent,target,team)=>{
   const {turn}=setup();
   await turn(text);
   const result=await turn('',intent);
   expect(result.state.variables).toMatchObject({pedido:text,intencao:target});
   expect(result.effects.map(e=>e.nodeId)).toEqual([team]);
 });
 it.each([
   'Não quero falar com um atendente',
   'Qual horário para falar com a equipe de suporte?',
   'não posso falar com o suporte',
 ])('continua a conversa sem transferir ou repetir a pergunta após %s em sales_detail',async text=>{
   const {turn}=setup();
   await turn('Tenho interesse');
   expect((await turn('','COMERCIAL_SEM_DETALHE')).state.waiting?.nodeId).toBe('sales_detail');
   const result=await turn(text);
   expect(result.state.waiting?.nodeId).toBe('info');
   expect(result.state.variables).toMatchObject({pedido:text,intencao:'INFORMACAO'});
   expect(result.effects.map(e=>e.nodeId)).toEqual(['info']);
   expect(result.effects[0]?.payload.content).toContain(text);
   const reply=await turn('','Podemos continuar por aqui.');
   expect(reply.effects.map(e=>e.nodeId)).toEqual(['answer','continue']);
   expect((await turn('Não')).status).toBe('COMPLETED');
 });
 it('uma pergunta de horário não vira venda mesmo se o modelo disser COMERCIAL',async()=>{
   const {turn}=setup();
   await turn('Qual o horário para conversar com o comercial?');
   const result=await turn('','COMERCIAL');
   expect(result.effects.map(e=>e.nodeId)).toEqual(['info']);
 });
 it('na falha da resposta informativa após recusa, mantém a equipe desativada',async()=>{
   const {turn}=setup();
   await turn('Tenho interesse');
   await turn('','COMERCIAL_SEM_DETALHE');
   await turn('Não quero falar com um atendente');
   const fallback=await turn('',null,'timeout');
   expect(fallback.effects.map(e=>e.nodeId)).toEqual(['clarify']);
   expect((await turn('Financeiro!')).effects.map(e=>e.nodeId)).toEqual(['team_billing']);
 });
 it.each([
   ['Quero falar com o suporte, por favor.', 'SUPPORT','team_support'],
   ['Pode me encaminhar para a equipe do financeiro?', 'BILLING','team_billing'],
   ['Comercial.', 'SALES','team_sales'],
 ])('considera a equipe solicitada em sales_detail e mantém a verificação do expediente para %s',async(text,sector,team)=>{
   const {turn}=setup(new Date('2026-12-18T23:00:00Z'));
   await turn('Tenho interesse');
   expect((await turn('','COMERCIAL_SEM_DETALHE')).state.waiting?.nodeId).toBe('sales_detail');
   const result=await turn(text);
   expect(result.status).toBe('HANDOFF');
   expect(result.effects.map(e=>e.nodeId)).toEqual(['closed',team]);
   expect(result.state.variables).toMatchObject({setor:sector,pedido:text});
 });
 it.each([
   ['Meu ramal está mudo. Não quero atendente.', 'SUPORTE'],
   ['Segunda via sem atendente.', 'SEGUNDA_VIA'],
   ['Não quero atendimento humano. O ramal não recebe.', 'SUPORTE'],
 ])('uma recusa não aciona a transferência por palavra isolada em %s',async(text,intent)=>{
   const {turn}=setup();
   await turn(text);
   const result=await turn('',intent);
   expect(result.state.waiting?.nodeId).toBe('issue_identity');
   expect(result.effects.some(e=>e.kind==='HANDOFF')).toBe(false);
 });
 it('não interpreta uma pergunta informativa como transferência no fallback',async()=>{
   const {turn}=setup();
   await turn('Oi');
   await turn('',null,'timeout');
   const result=await turn('Qual o horário para falar com a equipe comercial?');
   expect(result.state.waiting?.nodeId).toBe('intent');
   expect(result.effects.some(e=>e.kind==='HANDOFF')).toBe(false);
 });
 it('não aplica as regras da Jade a um grafo com IDs semelhantes sem o contrato nativo',async()=>{
   const {prepared,published,turn}=setup();
   const graph=published.get(prepared.rootId)!.graph;
   for(const node of graph.nodes)delete node.data.jadeConfigVersion;
   await turn('Oi');
   await turn('',null,'timeout');
   expect((await turn('Comercial.')).state.waiting?.nodeId).toBe('intent');
 });
 it('mantém o comportamento de uma cópia com destino de fallback alterado',async()=>{
   const {prepared,published,turn}=setup();
   const graph=published.get(prepared.rootId)!.graph;
   graph.edges.find(edge=>edge.source==='fallback_sales'&&edge.port==='yes')!.target='tech_team';
   await turn('Oi');
   await turn('',null,'timeout');
   const result=await turn('Quero falar com o comercial.');
   expect(result.effects.some(e=>e.kind==='HANDOFF')).toBe(false);
   expect(result.state.waiting?.nodeId).toBe('intent');
 });
 it('respeita o encerramento durante sales_detail',async()=>{
   const {turn}=setup();
   await turn('Tenho interesse');
   await turn('','COMERCIAL_SEM_DETALHE');
   const result=await turn('SAIR');
   expect(result.status).toBe('COMPLETED');
   expect(result.effects.some(e=>e.kind==='HANDOFF')).toBe(false);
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
  expect((await turn('','VERIFIED')).state.waiting?.nodeId).toBe('help');
  const check=await turn('','CREATE_TICKET');
  expect(check.state.waiting?.nodeId).toBe('support_lookup');
  const prompt=await turn('','CLEAR');
  expect(prompt.state.waiting?.nodeId).toBe('support_confirm');
  const refused=await turn('não');
  expect(refused.status).toBe('HANDOFF');
  expect(refused.effects.some(e=>e.nodeId==='support_write')).toBe(false);
 });
});
