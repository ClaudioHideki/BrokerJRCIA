import {z} from 'zod';
import {parseJadeAgentReply,parseLabHelp,type JadeAgent} from './jade-agent-contracts.js';
import {redactJadeText} from './jade-privacy.js';
import {declinesHandoff,declinesOrAsksForInformation,handoffRequest,hasSalesDetail,normalizeJadeText as normalize} from './jade-team-request.js';

// Lab-only conversational facts. No ERP customer id, permission, address,
// action arguments, active ticket or real identity assertion can live here.
export const jadeConversation=z.strictObject({
  intent:z.enum(['SUPORTE','COMERCIAL','JRC_CONVERSAS','TRABALHE_CONOSCO','PRIVACIDADE','FINANCEIRO','OUTRO']).default('OUTRO'),
  proposal:z.enum(['ASK','HANDOFF','CREATE_TICKET','END','LOOKUP_COMPANY','SECOND_COPY']).default('ASK'),
  issue:z.string().max(360).default(''),
  scope:z.enum(['individual','coletivo','']).default(''),
  device:z.enum(['telefone IP','softphone','telefone analógico','']).default(''),
  registration:z.enum(['registrado','sem registro','']).default(''),
  incoming:z.boolean().default(false),
  summary:z.string().max(480).default(''),
  company:z.string().max(120).default(''),
  demoConfirmed:z.boolean().default(false),
  awaitingNameConfirmation:z.boolean().default(false),
  questions:z.array(z.string().max(360)).max(3).default([]),
  tests:z.record(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),z.strictObject({
    result:z.string().max(180),evidence:z.string().max(240),
  })).refine(t=>Object.keys(t).length<=8).default({}),
  financialRequest:z.string().max(40).default(''),
  salesDeclined:z.boolean().default(false),
});
export type JadeConversation=z.infer<typeof jadeConversation>;
type Ask=(agent:JadeAgent,payload:unknown)=>Promise<unknown>;
const noId=/\b(?:nao (?:sei|tenho|lembro|consigo (?:passar|informar))|sem acesso)\b.{0,40}(?:empresa|protegido|cadastro|razao social|identificacao)/u;
const physical=/\b(?:cabos?|energia|tomada|reinici\w*|deslig\w*|desconect\w*|reconect\w*|reset\w*|troqu\w*|retir\w*|plugue|fisic\w*)\b/u;
const resolved=/\b(?:voltou a funcionar|esta funcionando agora|funcionou|resolvido|resolveu|normalizou|deu certo)\b/u;
const positive=/^(?:sim|isso|isso mesmo|correto|confirmo|certo|exato|pode ser)$/u;
// A bare "sim" only settles a direct, positive question about recovery.
const recoveryQuestion=/^(?:agora )?(?:(?:(?:o|a|seu|sua) )?(?:ramal|linha|ligacao|telefone|servico|audio|internet|sinal|problema) )?(?:ja |agora )?(?:voltou a funcionar|esta funcionando|funcionou|foi resolvido|normalizou|deu certo)(?: agora| normalmente)?$/u;
const team={SUPORTE:'de suporte',FINANCEIRO:'do financeiro',COMERCIAL:'comercial',PRIVACIDADE:'de privacidade',
  TRABALHE_CONOSCO:'de recrutamento',JRC_CONVERSAS:'do JRC Conversas',OUTRO:'de atendimento'};
const compact=(s:string,n:number)=>redactJadeText(s).slice(0,n);
function resetSupport(state:JadeConversation){
  state.questions=[];state.tests={};state.issue='';state.scope='';
  state.device='';state.registration='';state.incoming=false;
}
// Hints for choosing a follow-up only. They never count as a verified test or
// a successful diagnosis, even when the assistant has dropped invalid evidence.
function rememberPhoneReport(state:JadeConversation,message:string){
  const deviceMention=/^(?:eu )?(?:(?:uso|utilizo|tenho|estou usando|e|(?:o )?meu ramal usa|(?:o )?meu aparelho e) )?(?:(?:um|o|meu|o meu) )?(telefone ip|aparelho ip|softphone|telefone analogico)\b/u;
  for(const raw of message.split(/(?<=[.!?])\s+/u)){
    if(raw.trim().endsWith('?'))continue;
    const sentence=normalize(raw);
    const mention=deviceMention.exec(sentence)?.[1];
    if(mention){
      const device=mention==='softphone'?'softphone':mention==='telefone analogico'?'telefone analógico':'telefone IP';
      if(state.device&&state.device!==device)state.registration='';
      state.device=device;
    }
    if(/\b(?:sem registro|nao (?:esta |aparece |fica )?registrad[oa]|nao registra)\b/u.test(sentence))
      state.registration='sem registro';
    else if(!/\b(?:nao|sera|talvez|se)\b/u.test(sentence)&&/\b(?:aparece|esta|fica|mostra|consta) registrad[oa]\b/u.test(sentence))
      state.registration='registrado';
    if(/\b(?:nao (?:recebe|recebo|toca)|sem tocar|nao esta tocando|nao chegam chamadas)\b/u.test(sentence))state.incoming=true;
  }
}
function rememberCompany(state:JadeConversation,name:string,message:string){
  if(!name||name.length>120||!normalize(message).includes(normalize(name))||
    !/^[\p{L}][\p{L}\p{M} .&'-]*$/u.test(name)||normalize(name)===normalize(state.company))return;
  const changed=!!state.company;
  state.company=name;
  state.demoConfirmed=false;
  state.awaitingNameConfirmation=false;
  if(!changed)return;
  resetSupport(state);
  state.financialRequest='';
}

export async function interpretJadeTurn(previous:JadeConversation,message:string,ask:Ask){
  const state=jadeConversation.parse(previous);
  if(previous.proposal==='END'){
    resetSupport(state);
    state.summary='';state.intent='OUTRO';state.financialRequest='';
  }
  const text=normalize(message);
  const yes=positive.test(text);
  const payload=()=>({mensagem:message,intencao_forte:state.intent,contexto:{
    assunto:state.issue,resumo:state.summary,empresa_ficticia:state.company,empresa_simulada:state.demoConfirmed,
    proposta_anterior:state.proposal,suporte:{tests:state.tests,triage_history:state.questions,abrangencia:state.scope,
      equipamento:state.device,registro:state.registration,falha_ao_receber:state.incoming},
    financeiro:{pedido:state.financialRequest},
  }});
  const done=(proposal:JadeConversation['proposal'],reply:string)=>{
    state.proposal=proposal;
    return {state:jadeConversation.parse(state),reply};
  };
  const human=()=>done('HANDOFF','Entendi. O próximo passo é falar com a equipe '+team[state.intent]+'. Neste teste, a conversa fica aqui.');
  const route=parseJadeAgentReply('jade',await ask('jade',payload()),message);
  const request=handoffRequest(text);
  const intent=request.intent??route.intent;
  // Keep the specialist for a short answer, including "sim" and "todos".
  if(intent!=='OUTRO'&&intent!==state.intent){
    state.intent=intent;
    state.summary='';
    state.awaitingNameConfirmation=false;
  }
  rememberCompany(state,route.facts.company_name,message);
  if(state.intent==='SUPORTE'&&!state.issue)state.issue=compact(message,360);
  if(route.summary)state.summary=compact(route.summary,480);
  if(request.human||state.intent!=='COMERCIAL'||previous.proposal==='END'||previous.company!==state.company)state.salesDeclined=false;
  if(request.human)return human();
  const blocked=declinesOrAsksForInformation(text);
  if(state.intent!=='SUPORTE'&&state.intent!=='FINANCEIRO'){
    if(state.intent==='COMERCIAL'){
      // Mirror the native Flow: collect a missing sales detail once, then simulate team_sales.
      if(text==='sair')return done('END','Tudo bem. Se precisar de mais alguma coisa, estou por aqui.');
      const answered=previous.intent==='COMERCIAL'&&previous.proposal==='ASK';
      if(state.salesDeclined)return done('ASK',declinesHandoff(text)?
        'Tudo bem, podemos seguir nesta conversa.':'Se quiser falar com a equipe comercial mais tarde, é só pedir.');
      if(blocked){
        state.salesDeclined=declinesHandoff(text);
        return done('ASK','Podemos continuar por aqui. Que informação você precisa?');
      }
      if(hasSalesDetail(text,route.product)||answered)return human();
      return done('ASK',route.next_question||'Posso ajudar com a proposta. O que você gostaria de incluir?');
    }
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
    if(fin.customer_wants_human||fin.proposed_action==='HANDOFF'||['NEGOTIATION','CANCELLATION','CONTESTATION'].includes(fin.subintent))
      return blocked?done('ASK','Podemos continuar por aqui. Como posso ajudar com o financeiro?'):human();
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
  rememberPhoneReport(state,message);
  if(!state.issue)state.issue=compact(message,360);
  if(support.summary)state.summary=compact(support.summary,480);
  const all=/^(?:todas?|todos?)$/u.test(text);
  if(!all&&!yes)for(const [name,item] of Object.entries(support.facts.tests)){
    if(Object.keys(state.tests).length<8||Object.hasOwn(state.tests,name))
      state.tests[name]={result:compact(item.result,180),evidence:compact(item.evidence,240)};
  }
  if(support.customer_wants_human||support.proposed_action==='HANDOFF'&&
    (state.demoConfirmed||noId.test(text)))return blocked?done('ASK','Podemos continuar por aqui. Como posso ajudar com o suporte?'):human();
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
  const repeated=(s:string)=>{
    const prompt=normalize(s.split(/[.!]\s+/u).at(-1)??s);
    return state.questions.some(q=>normalize(q)===normalize(s))||
      !!state.scope&&/so (?:ocorre |acontece )?(?:no |com )?(?:seu ramal|voce)|outros ramais|varios ramais|mais alguem|outras pessoas/u.test(prompt)||
      !!state.device&&/\b(?:qual|que) (?:e |o |a |tipo de )*(?:aparelho|aplicativo|tecnologia|telefone|dispositivo|equipamento)\b|\b(?:usa|utiliza|e) (?:um )?(?:telefone ip|softphone|aparelho ip)\b/u.test(prompt)||
      !!state.registration&&/\b(?:registrad[oa]|sem registro|status (?:do|de) registro)\b/u.test(prompt)||
      state.incoming&&prompt==='o que acontece quando voce tenta usar o servico';
  };
  if(!question.endsWith('?')||repeated(question)||physical.test(normalize(question))||
    /empresa|cadastro|identifica|senha|token|codigo|chave|protocolo|atendente|cnpj|cpf|chamado|credencial|documento|telefone de contato/u.test(normalize(question))){
    question=[...(state.incoming&&state.device?['Isso acontece com ligações internas, externas ou com as duas?']:[]),
      ...(/ramal|pabx|ligaç/iu.test(state.issue)?['Qual aparelho ou aplicativo você usa para fazer as ligações?']:[]),
      'O que acontece quando você tenta usar o serviço?','A falha afeta só você ou outras pessoas também?',
      'O que você já tentou e qual foi o resultado?','Que mensagem aparece na tela do aparelho?'].find(q=>!repeated(q))!;
  }
  state.questions.push(question);
  return done('ASK',question);
}
