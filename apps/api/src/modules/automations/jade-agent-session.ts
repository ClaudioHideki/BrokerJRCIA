import {z} from 'zod';
import {parseJadeAgentReply,parseLabHelp,type JadeAgent} from './jade-agent-contracts.js';
import {redactJadeText} from './jade-privacy.js';

// Lab-only conversational facts. No ERP customer id, permission, address,
// action arguments, active ticket or real identity assertion can live here.
export const jadeConversation=z.strictObject({
  intent:z.enum(['SUPORTE','COMERCIAL','JRC_CONVERSAS','TRABALHE_CONOSCO','PRIVACIDADE','FINANCEIRO','OUTRO']).default('OUTRO'),
  proposal:z.enum(['ASK','HANDOFF','CREATE_TICKET','END','LOOKUP_COMPANY','SECOND_COPY']).default('ASK'),
  issue:z.string().max(360).default(''),
  scope:z.enum(['individual','coletivo','']).default(''),
  summary:z.string().max(480).default(''),
  company:z.string().max(120).default(''),
  demoConfirmed:z.boolean().default(false),
  awaitingNameConfirmation:z.boolean().default(false),
  questions:z.array(z.string().max(360)).max(3).default([]),
  tests:z.record(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),z.strictObject({
    result:z.string().max(180),evidence:z.string().max(240),
  })).refine(t=>Object.keys(t).length<=8).default({}),
  financialRequest:z.string().max(40).default(''),
});
export type JadeConversation=z.infer<typeof jadeConversation>;
type Ask=(agent:JadeAgent,payload:unknown)=>Promise<unknown>;
const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/[!?,.]+$/gu,'');
const asksHuman=/(?:\b(?:falar|conversar|passar|passa|chamar|chama|transferir|transfere|quero|preciso|atendido|atendida|tem como|acionar)\b.{0,60}\b(?:pessoa|atendente|humano|humana|alguem|analista)\b|^(?:pessoa|atendente|humano|humana|atendimento humano)$)/u;
const noId=/\b(?:nao (?:sei|tenho|lembro|consigo (?:passar|informar))|sem acesso)\b.{0,40}(?:empresa|protegido|cadastro|razao social|identificacao)/u;
const physical=/\b(?:cabos?|energia|tomada|reinici\w*|deslig\w*|desconect\w*|reconect\w*|reset\w*|troqu\w*|retir\w*|plugue|fisic\w*)\b/u;
const resolved=/\b(?:voltou a funcionar|esta funcionando agora|funcionou|resolvido|resolveu|normalizou|deu certo)\b/u;
const positive=/^(?:sim|isso|isso mesmo|correto|confirmo|certo|exato|pode ser)$/u;
// A bare "sim" only settles a direct, positive question about recovery.
const recoveryQuestion=/^(?:agora )?(?:(?:(?:o|a|seu|sua) )?(?:ramal|linha|ligacao|telefone|servico|audio|internet|sinal|problema) )?(?:ja |agora )?(?:voltou a funcionar|esta funcionando|funcionou|foi resolvido|normalizou|deu certo)(?: agora| normalmente)?$/u;
const team={SUPORTE:'de suporte',FINANCEIRO:'do financeiro',COMERCIAL:'comercial',PRIVACIDADE:'de privacidade',
  TRABALHE_CONOSCO:'de recrutamento',JRC_CONVERSAS:'do JRC Conversas',OUTRO:'de atendimento'};
const compact=(s:string,n:number)=>redactJadeText(s).slice(0,n);
function rememberCompany(state:JadeConversation,name:string,message:string){
  if(!name||name.length>120||!normalize(message).includes(normalize(name))||
    !/^[\p{L}][\p{L}\p{M} .&'-]*$/u.test(name)||normalize(name)===normalize(state.company))return;
  const changed=!!state.company;
  state.company=name;
  state.demoConfirmed=false;
  state.awaitingNameConfirmation=false;
  if(!changed)return;
  state.questions=[];
  state.tests={};
  state.issue='';
  state.scope='';
  state.financialRequest='';
}

export async function interpretJadeTurn(previous:JadeConversation,message:string,ask:Ask){
  const state=jadeConversation.parse(previous);
  if(previous.proposal==='END'){
    state.questions=[];state.tests={};state.issue='';state.scope='';
    state.summary='';state.intent='OUTRO';state.financialRequest='';
  }
  const text=normalize(message);
  const yes=positive.test(text);
  const payload=()=>({mensagem:message,intencao_forte:state.intent,contexto:{
    assunto:state.issue,resumo:state.summary,empresa_ficticia:state.company,empresa_simulada:state.demoConfirmed,
    proposta_anterior:state.proposal,suporte:{tests:state.tests,triage_history:state.questions,abrangencia:state.scope},
    financeiro:{pedido:state.financialRequest},
  }});
  const done=(proposal:JadeConversation['proposal'],reply:string)=>{
    state.proposal=proposal;
    return {state:jadeConversation.parse(state),reply};
  };
  const human=()=>done('HANDOFF','Entendi. O próximo passo é falar com a equipe '+team[state.intent]+'. Neste teste, a conversa fica aqui.');
  const route=parseJadeAgentReply('jade',await ask('jade',payload()),message);
  // Keep the specialist for a short answer, including "sim" and "todos".
  if(route.intent!=='OUTRO'&&route.intent!==state.intent){
    state.intent=route.intent;
    state.summary='';
    state.awaitingNameConfirmation=false;
  }
  rememberCompany(state,route.facts.company_name,message);
  if(state.intent==='SUPORTE'&&!state.issue)state.issue=compact(message,360);
  const humanRequested=asksHuman.test(text)&&!/\bnao (?:quero|preciso|precisa|desejo)\b.{0,35}(?:atendente|humano|pessoa)/u.test(text);
  if(route.summary)state.summary=compact(route.summary,480);
  if(humanRequested)return human();
  if(state.intent!=='SUPORTE'&&state.intent!=='FINANCEIRO'){
    if(state.intent==='COMERCIAL')return done('ASK',route.next_question||'Posso ajudar com a proposta. O que você gostaria de incluir?');
    return done('ASK',route.next_question||({
      JRC_CONVERSAS:'O JRC Conversas reúne os atendimentos da equipe. Qual recurso você quer conhecer?',
      TRABALHE_CONOSCO:'Em que área você gostaria de trabalhar?',
      PRIVACIDADE:'Como posso ajudar com a privacidade dos seus dados?',
      OUTRO:'Olá! Sou a Jade, assistente virtual da JRC. Como posso ajudar?',
    })[state.intent]);
  }
  if(state.awaitingNameConfirmation){
    if(yes)state.demoConfirmed=true;
    if(/^(nao|incorreto|errado|outra empresa)$/u.test(text))state.company='';
    state.awaitingNameConfirmation=false;
  }
  const identify=()=>{
    if(!state.company){
      if(noId.test(text)||(!previous.company&&previous.intent===state.intent&&/^(nao sei|nao tenho|nao lembro)$/u.test(text)))return human();
      const who=state.intent==='SUPORTE'?'Aqui é o Help, do suporte.':'Vou ajudar com o financeiro.';
      return done('ASK',(state.intent===previous.intent?'':who+' ')+'Qual é o nome da empresa? Neste teste, use um nome fictício.');
    }
    if(!state.demoConfirmed){
      state.awaitingNameConfirmation=true;
      return done('ASK','Podemos usar '+state.company+' como empresa neste teste?');
    }
  };
  if(state.intent==='FINANCEIRO'){
    const fin=parseJadeAgentReply('financeiro',await ask('financeiro',payload()),message);
    rememberCompany(state,fin.facts.company_name,message);
    state.summary=compact(fin.summary,480);
    if(fin.subintent!=='OTHER')state.financialRequest=fin.subintent;
    if(fin.customer_wants_human||fin.proposed_action==='HANDOFF'||['NEGOTIATION','CANCELLATION','CONTESTATION'].includes(fin.subintent))return human();
    const prompt=identify();
    if(prompt)return prompt;
    if(fin.proposed_action==='END')return done('END','Tudo bem. Se precisar de mais alguma coisa, estou por aqui.');
    if(state.financialRequest==='SECOND_COPY')
      return done('SECOND_COPY','O próximo passo seria conferir a opção de reemissão. Neste teste, nenhum documento será emitido.');
    if(state.financialRequest)return done('LOOKUP_COMPANY','Agora seria preciso consultar o financeiro. Este teste não acessa dados reais.');
    return done('ASK','O que você gostaria de conferir com o financeiro?');
  }
  if(/\b(?:so|somente|apenas) (?:no |o )?(?:meu ramal|meu telefone|comigo|um ramal)\b/u.test(text))state.scope='individual';
  if(/\b(?:todos os ramais|todos os telefones|varios ramais|toda a equipe)\b/u.test(text))state.scope='coletivo';
  const support=parseLabHelp(await ask('help',payload()),message);
  rememberCompany(state,support.facts.company_name,message);
  if(!state.issue)state.issue=compact(message,360);
  if(support.summary)state.summary=compact(support.summary,480);
  const all=/^(?:todas?|todos?)$/u.test(text);
  if(!all&&!yes)for(const [name,item] of Object.entries(support.facts.tests)){
    if(Object.keys(state.tests).length<8||Object.hasOwn(state.tests,name))
      state.tests[name]={result:compact(item.result,180),evidence:compact(item.evidence,240)};
  }
  if(support.customer_wants_human||support.proposed_action==='HANDOFF'&&
    (state.demoConfirmed||noId.test(text)))return human();
  if(support.diagnosis_status==='RESOLVED'&&support.proposed_action==='END'&&
    (resolved.test(text)&&!/\b(?:nao|nunca|ainda|mas)\b/u.test(text)||
    yes&&previous.intent==='SUPORTE'&&previous.proposal==='ASK'&&!previous.awaitingNameConfirmation&&
    recoveryQuestion.test(normalize(state.questions.at(-1)??''))))
    return done('END','Que bom que voltou a funcionar. Se precisar, estou por aqui.');
  const prompt=identify();
  if(prompt)return prompt;
  if(state.questions.length>=3||!all&&!yes&&(support.customer_wants_ticket||
    support.diagnosis_status==='UNRESOLVED'&&support.proposed_action==='CREATE_TICKET'))
    return done('CREATE_TICKET','Entendi que a falha continua. O próximo passo seria abrir um chamado com o relato e os testes. Aqui é uma simulação.');
  let question=all?'Qual teste você fez e qual foi o resultado?':support.next_question;
  const repeated=(s:string)=>state.questions.some(q=>normalize(q)===normalize(s))||
    !!state.scope&&/seu ramal|outros ramais|varios ramais|mais alguem|outras pessoas/u.test(normalize(s));
  if(!question.endsWith('?')||repeated(question)||physical.test(normalize(question))||
    /empresa|cadastro|identifica|senha|protocolo|confirm|atendente|cnpj|cpf|chamado|credencial|documento|telefone de contato/iu.test(question)){
    question=[...(/ramal|pabx|ligaç/iu.test(state.issue)?['Qual aparelho ou aplicativo você usa para fazer as ligações?']:[]),
      'O que acontece quando você tenta usar o serviço?','A falha afeta só você ou outras pessoas também?',
      'O que você já tentou e qual foi o resultado?','Que mensagem aparece na tela do aparelho?'].find(q=>!repeated(q))!;
  }
  state.questions.push(question);
  return done('ASK',question);
}
