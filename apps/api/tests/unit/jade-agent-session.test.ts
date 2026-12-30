import {describe,expect,it,vi} from 'vitest';
import {jadeConversation,interpretJadeTurn} from '../../src/modules/automations/jade-agent-session.js';
import {handoffRequest,hasSalesDetail,normalizeJadeText} from '../../src/modules/automations/jade-team-request.js';
const facts={cnpj:'',codcliente:null,company_name:'',contact_name:''};
const common={summary:'Ramal mudo',next_question:'',missing_critical:[],confidence:0.9};
const jade={...common,intent:'SUPORTE',facts,proposed_action:'ROUTE_HELP',product:'PABX',subintent:'ramal'};
const help={...common,symptom:'LIGACAO_MUDA',diagnosis_status:'NEEDS_INFO',impact:'MEDIO',product:'PABX',customer_wants_ticket:false,
  customer_wants_human:false,company_confirmation:'UNKNOWN',proposed_action:'ASK',facts:{...facts,tests:[]},next_question:'Só ocorre no seu ramal?'};
const billing={...common,subintent:'SECOND_COPY',company_confirmation:'YES',customer_wants_human:false,
  user_confirmation:'YES',facts:{...facts,selected_charge_id:334},proposed_action:'SECOND_COPY',next_question:'Seu boleto venceu ontem.'};
const commercial={...jade,intent:'COMERCIAL',proposed_action:'ROUTE_MOCCHI'};
const ask=(...answers:unknown[])=>vi.fn(async(_agent:string,_payload:unknown)=>answers.shift());
const initial=()=>jadeConversation.parse({});
const confirmed=()=>jadeConversation.parse({intent:'SUPORTE',company:'Exemplo',demoConfirmed:true});
describe('Jade | conversa no laboratório',()=>{
 it.each([
   ['Cinco ramais.','',true],['Quero um orçamento para telefonia móvel','Telefonia Móvel',true],
   ['Quero uma proposta','PABX',false],['Não quero novos ramais','PABX',false],['Como funciona o PABX?','',false],
 ] as const)('confere o detalhe comercial literal em "%s"',(text,product,expected)=>{
   expect(hasSalesDetail(text,product)).toBe(expected);
 });
 it.each([
   ['Suporte, por favor.','SUPORTE'],
   ['Por gentileza, financeiro!','FINANCEIRO'],
   ['Comercial por favor','COMERCIAL'],
 ])('prioriza o pedido curto "%s" sobre a coleta de detalhes comerciais',async(message,intent)=>{
   const before=jadeConversation.parse({intent:'COMERCIAL',proposal:'ASK'});
   const r=await interpretJadeTurn(before,message,ask(commercial));
   expect(r.state).toMatchObject({intent,proposal:'HANDOFF'});
 });
 it.each(['Não posso falar com o suporte.', 'Qual horário para falar com a equipe de suporte?',
   'Não quero falar com um atendente.', 'Suporte, por favor, qual o horário de funcionamento?',
 ])('não deixa o Help forçar uma transferência negada ou uma pergunta em "%s"',async message=>{
   expect(handoffRequest(normalizeJadeText(message)).human).toBe(false);
   const r=await interpretJadeTurn(confirmed(),message,ask(jade,{...help,customer_wants_human:true,proposed_action:'HANDOFF'}));
   expect(r.state.proposal).toBe('ASK');
 });
 it('mantém a recusa comercial até um pedido positivo e não repete a pergunta',async()=>{
   const first=await interpretJadeTurn(initial(),'Quero uma proposta',ask(commercial));
   const declined=await interpretJadeTurn(first.state,'Não posso falar com a equipe comercial agora',ask(commercial));
   expect(declined.state.proposal).toBe('ASK');
   const detail=await interpretJadeTurn(declined.state,'Só quero incluir cinco ramais.',ask(commercial));
   expect(detail.state.proposal).toBe('ASK');
   expect(detail.reply).not.toBe(declined.reply);
   expect(detail.reply).not.toBe(first.reply);
   const next=await interpretJadeTurn(detail.state,'Agora pode me transferir para o Comercial',ask(commercial));
   expect(next.state).toMatchObject({intent:'COMERCIAL',proposal:'HANDOFF',salesDeclined:false});
   const refused=await interpretJadeTurn(detail.state,'Não, obrigado.',ask(commercial));
   expect(refused.state).toMatchObject({proposal:'ASK',salesDeclined:true});
   expect(refused.reply).not.toBe(detail.reply);
 });
 it('não encaminha uma consulta de horário ao Financeiro mesmo com sugestão do modelo',async()=>{
   const route={...jade,intent:'FINANCEIRO',proposed_action:'ROUTE_FINANCEIRO'};
   const result=await interpretJadeTurn(initial(),'Qual horário para falar com o financeiro?',
     ask(route,{...billing,customer_wants_human:true,proposed_action:'HANDOFF'}));
   expect(result.state.proposal).toBe('ASK');
 });
 it('reconhece os cinco ramais já informados e não repete a pergunta ao pedir a equipe comercial',async()=>{
  const first=await interpretJadeTurn(initial(),'Quero um orçamento para ampliar meu PABX e colocar cinco novos ramais.',ask({
    ...commercial,summary:'Cinco novos ramais para o PABX',
  }));
  expect(first.state.proposal).toBe('HANDOFF');
  expect(first.reply).not.toContain('?');
  const send=ask({...jade,intent:'OUTRO',proposed_action:'ASK',summary:'',next_question:'O que você gostaria de incluir?'});
  const next=await interpretJadeTurn(first.state,'Só os cinco ramais que mencionei. Quero falar com a equipe comercial, por favor.',send);
  expect(next.state).toMatchObject({intent:'COMERCIAL',proposal:'HANDOFF',summary:'Cinco novos ramais para o PABX'});
  expect(next.reply).toContain('equipe comercial');
  expect(next.reply).not.toMatch(/\?|transferi você|encaminhei/iu);
 });
 it('pede o serviço só uma vez para uma proposta sem detalhes',async()=>{
  const vague={...commercial,summary:'Pedido de orçamento',product:'',next_question:'O que quer incluir na proposta?'};
  const first=await interpretJadeTurn(initial(),'Preciso de uma proposta',ask(vague));
  expect(first.state.proposal).toBe('ASK');
  const next=await interpretJadeTurn(first.state,'Quero incluir cinco ramais',ask(vague));
  expect(next.state).toMatchObject({intent:'COMERCIAL',proposal:'HANDOFF'});
  expect(next.reply).not.toContain('?');
 });
 it('preserva a proposta se o classificador não reconhecer a resposta breve',async()=>{
  const before=jadeConversation.parse({intent:'COMERCIAL',proposal:'ASK',summary:'Pedido de proposta'});
  const next=await interpretJadeTurn(before,'Cinco ramais.',ask({...commercial,product:'',intent:'OUTRO',proposed_action:'ASK'}));
  expect(next.state).toMatchObject({intent:'COMERCIAL',proposal:'HANDOFF'});
 });
 it.each(['O que você gostaria de incluir?', ''])('não entra em ciclo se a IA insistir no ASK comercial "%s"',async next_question=>{
   const vague={...commercial,summary:'Pedido de proposta',product:'',proposed_action:'ASK',next_question};
   const a=await interpretJadeTurn(initial(),'Quero uma proposta',ask(vague));
   const b=await interpretJadeTurn(a.state,'Preciso de ajuda para escolher',ask(vague));
   expect(a.state.proposal).toBe('ASK');
   expect(b.state).toMatchObject({intent:'COMERCIAL',proposal:'HANDOFF'});
   expect(b.reply).toContain('equipe comercial');
   expect(b.reply).not.toContain('?');
 });
 it('respeita a saída da conversa na coleta de detalhes da proposta',async()=>{
   const before=jadeConversation.parse({intent:'COMERCIAL',proposal:'ASK'});
   const r=await interpretJadeTurn(before,'Sair',ask(commercial));
   expect(r.state.proposal).toBe('END');
 });
 it.each([
   ['Quero falar com a equipe comercial, por favor.','COMERCIAL','equipe comercial'],
   ['Pode me transferir para o suporte?','SUPORTE','equipe de suporte'],
   ['Gostaria de conversar com o time do financeiro.','FINANCEIRO','equipe do financeiro'],
   ['Não quero falar com o suporte, me passa pro comercial.','COMERCIAL','equipe comercial'],
 ])('prioriza o destino solicitado em "%s" sem novo diagnóstico',async(msg,intent,destination)=>{
   const send=ask(jade,help);
   const r=await interpretJadeTurn(confirmed(),msg,send);
   expect(r.state).toMatchObject({intent,proposal:'HANDOFF'});
   expect(r.reply).toContain(destination);
   expect(r.reply).not.toContain('?');
   expect(send).toHaveBeenCalledOnce();
 });
 it.each(['Não quero falar com a equipe comercial.','Qual o horário para falar com o comercial?',
    'Não.','Sem atendente, por favor.','Não quero atendente.','Prefiro não falar com o comercial.',
    'Posso conhecer o PABX antes de falar com a equipe comercial?','Não tenho interesse em falar com o comercial.',
    'Eu queria saber se existe uma equipe comercial.','Vocês oferecem PABX?',
    'Como funciona a equipe comercial?','Não me transfira para o comercial.','Quero saber o horário para falar com um atendente comercial.',
 ])('evita transferir por recusa ou consulta em "%s"',async message=>{
   const before=jadeConversation.parse({intent:'COMERCIAL',proposal:'ASK'});
   const r=await interpretJadeTurn(before,message,ask(commercial));
   expect(r.state.proposal).toBe('ASK');
 });
 it.each(['Qual aparelho ou aplicativo você usa?', 'Qual é a tecnologia do seu telefone?', 'O aparelho aparece registrado?', ''])('não pede de novo o telefone IP nem o registro ao receber "%s"',async next_question=>{
   const before=jadeConversation.parse({...confirmed(),issue:'Meu ramal não recebe ligação',scope:'individual',
     questions:['Qual é a tecnologia usada aí, como PABX ou outra?']});
   const tests=next_question?[]:[{name:'registro',result:'ok',evidence:'telefone registrado'}];
   const msg='Uso um telefone IP. Ele aparece registrado e a ligação continua sem tocar.';
   const r=await interpretJadeTurn(before,msg,ask(jade,{...help,next_question,facts:{...facts,tests}}));
   expect(r.state.tests).toEqual({});
   expect(r.reply).toMatch(/internas.*externas/iu);
   const send=ask(jade,{...help,next_question:'Qual modelo de aparelho você usa?'});
   const again=await interpretJadeTurn(r.state,'Só chamadas externas',send);
   expect(send.mock.calls[1]?.[1]).toMatchObject({contexto:{suporte:{equipamento:'telefone IP',registro:'registrado'}}});
   expect(again.reply).not.toMatch(/qual (?:aparelho|tecnologia)|registrado|internas.*externas/iu);
 });
 it('aceita uma pergunta nova com o relato reconhecido antes da pergunta',async()=>{
   const next_question='Entendi que seu ramal usa telefone IP. Consegue confirmar se a falha ocorre nas chamadas internas?';
   const r=await interpretJadeTurn({...confirmed(),scope:'individual'},'Meu ramal usa telefone IP e não toca.',ask(jade,{...help,next_question}));
   expect(r.reply).toBe(next_question);
 });
 it('limpa os dados técnicos ao mudar de empresa ou iniciar nova ocorrência',async()=>{
   const old=await interpretJadeTurn(confirmed(),'Uso um telefone IP. Está registrado mas não recebe chamadas.',ask(jade,help));
   for(const newCase of [false,true]){
     const route=newCase?jade:{...jade,facts:{...facts,company_name:'Empresa Nova'}};
     const send=ask(route,help);
     const next=await interpretJadeTurn(newCase?{...old.state,proposal:'END'}:old.state,'Na Empresa Nova o ramal falha',send);
     expect(next.state).toMatchObject({device:'',registration:'',incoming:false});
   }
 });
 it('não infere registro bem sucedido de uma negativa nem equipamento de uma pergunta',async()=>{
   const r=await interpretJadeTurn(confirmed(),'O meu ramal não está registrado. Preciso de telefone IP?',ask(jade,help));
   expect(r.state).toMatchObject({device:'',registration:'sem registro'});
 });
 it('não deixa um pedido de confirmação técnica solicitar tokens',async()=>{
   const next_question='Pode confirmar o token para prosseguir?';
   const r=await interpretJadeTurn(confirmed(),'Meu ramal não funciona',ask(jade,{...help,next_question}));
   expect(r.reply).not.toMatch(/token/iu);
 });
 it('mantém o ramal como assunto e para os testes quando o cliente pede uma pessoa',async()=>{
  const send=ask(jade,help);
  const first=await interpretJadeTurn(initial(),'Estou com problema no meu ramal',send);
  expect(send.mock.calls.map(c=>c[0])).toEqual(['jade','help']);
  expect(first.reply).toMatch(/nome da empresa/i);
  const next=await interpretJadeTurn(first.state,'Não tá ligando, não tá funcionando. Como que eu posso resolver isso? Como que eu posso falar com o atendente?',ask(jade,help));
  expect(next.reply).toMatch(/suporte/i);
  expect(next.reply).not.toMatch(/\?|cabo|teste o|encaminhei|energia|transferi você/iu);
  expect(next.state.issue).toMatch(/ramal/i);
  expect(next.state.proposal).toBe('HANDOFF');
 });
 it('somente simula identificação explícita e preserva evidências literais entre turnos',async()=>{
  const id={...facts,company_name:'Empresa Fictícia'};
  const a=await interpretJadeTurn(initial(),'Sou da Empresa Fictícia e estou sem sinal',ask({...jade,facts:id},help));
  expect(a.state.demoConfirmed).toBe(false);
  expect(a.reply).toMatch(/Empresa Fictícia/);
  const b=await interpretJadeTurn(a.state,'Sim',ask(jade,{...help,diagnosis_status:'RESOLVED',proposed_action:'END'}));
  expect(b.state.demoConfirmed).toBe(true);
  expect(b.state.proposal).toBe('ASK');
  const e={name:'outro_ramal',result:'Sem sinal',evidence:'também sem sinal'};
  const c=await interpretJadeTurn(b.state,'Testei outro ramal, também sem sinal',ask(jade,{...help,facts:{...facts,tests:[e]}}));
  const send=ask({...jade,intent:'OUTRO',proposed_action:'ASK'},help);
  const d=await interpretJadeTurn(c.state,'todos',send);
  expect(send.mock.calls[1]?.[1]).toMatchObject({contexto:{suporte:{tests:{outro_ramal:{evidence:e.evidence}},triage_history:expect.any(Array)}}});
  expect(d.reply).toMatch(/resultado/);
  expect(Object.keys(d.state.tests)).toEqual(['outro_ramal']);
  const last=await interpretJadeTurn(d.state,'Ainda mudo',ask(jade,help));
  expect(last.state.proposal).toBe('CREATE_TICKET');
  expect(last.state.questions).toHaveLength(3);
  expect(last.reply).not.toMatch(/\?|protocolo|abri /iu);
 });
 it('não atribui testes indevidos nem orienta intervenção física',async()=>{
  const r=await interpretJadeTurn(confirmed(),'Não sei',ask(jade,{...help,next_question:'Troque o cabo e desligue o PABX.'}));
  expect(r.reply).not.toMatch(/cabo|desligue/i);
  const a=await interpretJadeTurn(initial(),'Não sei o nome da empresa',ask(jade,help));
  expect(a.state.proposal).toBe('HANDOFF');
 });
 it('confirma a empresa mesmo quando Help repete uma evidência de outro turno',async()=>{
  const tests={outro_ramal:{result:'recebe',evidence:'o ramal ao lado recebe'}};
  const old=jadeConversation.parse({intent:'SUPORTE',issue:'Não recebe ligações',company:'Exemplo',awaitingNameConfirmation:true,tests});
  const send=ask(jade,{...help,facts:{...facts,tests:[{name:'outro_ramal',result:'não recebe',evidence:'o ramal ao lado recebe'}]}});
  const next=await interpretJadeTurn(old,'Sim',send);
  expect(next.state).toMatchObject({demoConfirmed:true,proposal:'ASK',issue:old.issue,tests});
  expect(next.state.questions).toHaveLength(1);
  expect(next.reply).not.toMatch(/empresa|voltou a funcionar/iu);
  expect(send).toHaveBeenCalledTimes(2);
 });
 it('descarta paráfrase sem perder a evidência literal do mesmo turno ou aceitar ação sugerida',async()=>{
  const ok={name:'ramal_vizinho',result:'recebe',evidence:'o ramal ao lado recebe'};
  const wrong={name:'outro_aparelho',result:'sem áudio',evidence:'teste imaginário'};
  const send=ask(jade,{...help,summary:'teste imaginário',diagnosis_status:'UNRESOLVED',proposed_action:'CREATE_TICKET',
   customer_wants_ticket:true,next_question:'O teste imaginário falhou?',facts:{...facts,tests:[ok,wrong]}});
  const next=await interpretJadeTurn(confirmed(),'Apenas o meu não toca, o ramal ao lado recebe.',send);
  expect(next.state.proposal).toBe('ASK');
  expect(next.state.tests).toEqual({ramal_vizinho:{result:ok.result,evidence:ok.evidence}});
  expect(JSON.stringify(next)).not.toContain('imaginário');
  expect(send).toHaveBeenCalledTimes(2);
 });
 it('continua recusando estrutura estranha mesmo se a evidência for inválida',async()=>{
  const bad={name:'teste',result:'ok',evidence:'teste imaginário',unexpected:true};
  await expect(interpretJadeTurn(confirmed(),'Sim',ask(jade,{...help,facts:{...facts,tests:[bad]}}))).rejects.toThrow('JADE_AGENT_INVALID_REPLY');
 });
 it('não usa uma alegação do modelo como confirmação, cobrança ou execução',async()=>{
  const router={...jade,intent:'FINANCEIRO',proposed_action:'ROUTE_FINANCEIRO'};
  const r=await interpretJadeTurn(initial(),'Quero segunda via',ask(router,billing));
  expect(r.reply).toMatch(/nome da empresa/i);
  expect(JSON.stringify(r)).not.toMatch(/334|venceu/);
  const h=await interpretJadeTurn(r.state,'Quero negociar',ask(router,{...billing,subintent:'NEGOTIATION',proposed_action:'HANDOFF'}));
  expect(h.state.proposal).toBe('HANDOFF');
  expect(h.reply).toMatch(/financeiro/i);
 });
 it('distingue informação e venda e não reaproveita empresa de outro assunto após troca explícita',async()=>{
  const r=await interpretJadeTurn(confirmed(),'Quero conhecer o JRC Conversas',ask({...jade,intent:'JRC_CONVERSAS',proposed_action:'ASK',next_question:'O que você gostaria de conhecer?'}));
  expect(r.state.intent).toBe('JRC_CONVERSAS');
  const sale=await interpretJadeTurn(r.state,'Quero uma proposta',ask(commercial));
  expect(sale.state.intent).toBe('COMERCIAL');
  const next=await interpretJadeTurn(sale.state,'Na Empresa Nova estou sem linha',ask({...jade,facts:{...facts,company_name:'Empresa Nova'}},help));
  expect(next.state.demoConfirmed).toBe(false);
  expect(next.state.questions).toHaveLength(0);
 });
 it('não reabre um diagnóstico resolvido nem mistura o relato da nova ocorrência',async()=>{
  const old=jadeConversation.parse({...confirmed(),issue:'Ramal mudo',questions:['Qual é o problema?']});
  const end=await interpretJadeTurn(old,'Voltou a funcionar',ask(jade,{...help,diagnosis_status:'RESOLVED',proposed_action:'END'}));
  const next=await interpretJadeTurn(end.state,'Agora tenho uma falha na internet',ask(jade,help));
  expect(next.state.issue).toMatch(/internet/);
  expect(next.state.questions).toHaveLength(1);
 });
 it.each([
  ['Ainda não funcionou?',false],
  ['O ramal voltou a funcionar ou continua mudo?',false],
  ['A ligação voltou a funcionar?',true],
 ])('relaciona um sim com a pergunta anterior sem presumir resolução em “%s”',async(question,end)=>{
  const old=jadeConversation.parse({...confirmed(),issue:'Ramal mudo',questions:[question]});
  const next=await interpretJadeTurn(old,'Sim',ask(jade,{...help,diagnosis_status:'RESOLVED',proposed_action:'END'}));
  expect(next.state.proposal).toBe(end?'END':'ASK');
 });
 it('não usa uma pergunta de um assunto anterior para encerrar suporte',async()=>{
  const old=jadeConversation.parse({...confirmed(),intent:'FINANCEIRO',questions:['A ligação voltou a funcionar?']});
  const next=await interpretJadeTurn(old,'sim',ask(jade,{...help,diagnosis_status:'RESOLVED',proposed_action:'END'}));
  expect(next.state.proposal).toBe('ASK');
 });
 it('preserva o relato complementar ao pedir uma pessoa sem prolongar o diagnóstico',async()=>{
  const summary='Ramal mudo, outro ramal também sem áudio';
  const send=ask({...jade,summary});
  const r=await interpretJadeTurn({...confirmed(),issue:'Ramal mudo'},'Testei outro ramal, também mudo. Preciso de um atendente',send);
  expect(r.state).toMatchObject({issue:'Ramal mudo',proposal:'HANDOFF',summary});
  expect(send).toHaveBeenCalledOnce();
 });
 it('mantém a empresa e o relato quando a identificação chega no turno seguinte',async()=>{
  const a=await interpretJadeTurn(initial(),'Ramal mudo',ask(jade,help));
  const b=await interpretJadeTurn(a.state,'É a Exemplo',ask({...jade,facts:{...facts,company_name:'Exemplo'}},help));
  expect(b.state.issue).toBe('Ramal mudo');
  expect(b.state.awaitingNameConfirmation).toBe(true);
 });
 it('mantém o assunto numa resposta breve e não pede novamente a identificação após confirmação',async()=>{
  const a=await interpretJadeTurn(confirmed(),'Somente no meu ramal',ask(jade,{...help,next_question:'Qual é o nome da empresa?'}));
  const b=await interpretJadeTurn(a.state,'Sim',ask({...jade,intent:'OUTRO',proposed_action:'ASK'},help));
  expect(b.state.intent).toBe('SUPORTE');
  expect(a.reply).not.toMatch(/nome da empresa/i);
  expect(b.reply).not.toContain('Só ocorre no seu ramal?');
 });
});
