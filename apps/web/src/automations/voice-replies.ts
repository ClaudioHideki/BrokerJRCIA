import {DataJsonSchema} from '@jrc/contracts';
import {hasSensitiveValue,voiceReference} from './voice-draft-fields.js';
import type {Complete,Outcome,Session,Trial,Voice} from './voice-trial.js';

type Scenario={
 required:string;
 hint:string;
 ok:string;
 input?:string;
 example?:string;
 choices?:Record<string,string>;
 timeout?:string;
 write?:boolean|'pending';
 once?:string|readonly string[];
};

function json(text:string):unknown {
 try{return DataJsonSchema.safeParse(JSON.parse(text)).data}catch{return}
}
function field(value:unknown,path:string|undefined){
 if(path)for(const key of path.split('.')){
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(value,key))return;
  value=(value as Record<string,unknown>)[key];
 }
 if(typeof value==='string'&&!hasSensitiveValue(value)||typeof value==='number'||typeof value==='boolean')return value;
 return;
}

// These are deliberate synthetic contracts. The panel has no access to
// clients, provider credentials, telephony, queues or a network transport.
export function replyTrial(code:number,v:Voice['values'],session:Session,result:Complete,retries:number):Trial|string {
 const fail=(event:string)=>result('error',event);
 const invalid=(event:string)=>result('issue',event);
 const success=(event:string,value:string|number|boolean=true)=>result('success',event,value);
 const delay=Number(v.seconds??0);
 function scenario(spec:Scenario,evaluate:(action:string,text:string)=>Outcome):Trial|string {
  if(spec.required.split(' ').some(k=>!v[k]?.trim()))
   return 'Apenas desenho. Complete a configuração deste bloco para simular o retorno.';
  // A fixed scope protects session-wide events. For per-reference receipts
  // use the values before the operation writes its output to this session.
  let receipt:string|undefined;
  if(typeof spec.once==='string')receipt=spec.once;
  else if(spec.once){
   const values=spec.once.map(key=>voiceReference(v[key]!,session.variables));
   if(values.every(value=>value?.trim()))receipt=JSON.stringify([code,...values]);
  }
  const actions={ok:spec.ok,...spec.choices,error:'Simular falha',
   ...(spec.write===true?{expired:'Prazo esgotado antes do envio'}:{}),
   timeout:spec.write?'Sem confirmação após o envio':spec.timeout??'Simular tempo esgotado'};
  return {hint:spec.hint,actions,...(spec.input?{input:spec.input}:{}),...(spec.example?{example:spec.example}:{}),
   run:(action,text)=>{
    if(spec.once&&!receipt)return fail('Referência ausente ou inválida');
    if(receipt&&session.receipts.has(receipt))return result('stop','Evento repetido. Nenhuma nova operação.');
    if(action==='error')return fail('Falha simulada');
    if(action==='expired')return result('timeout','Tempo esgotado antes do envio',undefined,session,delay);
    if(action==='timeout')return spec.write?
     result('stop','Sem confirmação. Simulação pausada para revisão, sem nova tentativa.',undefined,session,delay):
     result('timeout','Tempo esgotado',undefined,session,delay);
    if(action==='late')return result('stop','Fim da simulação. Resposta tardia descartada.');
    if(action==='denied')return fail('Permissão negada');
    if(action==='ok'||action==='abandoned'){
     for(const field of spec.required.split(' ').concat('payload')){
      for(const match of (v[field]??'').matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)){
       const value=session.variables.get(match[1]!);
       if(value==null||value==='')return fail('Variável obrigatória ausente');
      }
     }
    }
    const out=evaluate(action,text);
    if(!receipt||out.port!=='success')return out;
    const receipts=new Set(out.session.receipts).add(receipt);
    return {...out,session:{...out.session,receipts}};
   }};
 }
 const denied='Simular permissão negada';
 const late='Receber após o desligamento';
 switch(code){
  case 100:
   if(v.method&&!['GET','POST','PUT','PATCH'].includes(v.method))return 'Revise o método da consulta.';
   return scenario({required:'service method path',hint:(v.waitSpeech?v.waitSpeech+' · ':'')+
      'Sem HTTP. Use um valor JSON simples ou informe o caminho de um campo. Uma escrita incerta pausa a simulação.',
     ok:'Aplicar resposta fictícia',input:'Resposta JSON fictícia',example:v.responsePath?'{"pedido":{"status":"aberto"}}':'"aberto"',
     write:v.method!=='GET',choices:{late}},
    (_,text)=>{
     if(!text)return invalid('Informe uma resposta JSON de teste.');
     const selected=field(json(text),v.responsePath);
     return selected===undefined?fail('Resposta inválida ou campo ausente'):success('Campo mapeado',selected);
    });
  case 101:
   return scenario({required:'service path',hint:'A assinatura e a causa do encerramento são fictícias. Um evento por sessão.',
     ok:'Simular conclusão autenticada',choices:{abandoned:'Simular abandono autenticado',unsigned:'Simular assinatura inválida'},
     write:true,once:'encerramento'},
    action=>{
     if(action==='unsigned')return fail('Assinatura recusada');
     if(action==='abandoned')return session.completed?fail('Atendimento concluído'):success('Evento de abandono');
     return result('success','Evento de conclusão',undefined,{...session,completed:true});
    });
  case 102:case 103:case 104:case 106:case 107:{
   const hsm=code!==102&&code!==107;
   const digital=code===106||code===107;
   const abandonment=code===104;
   const content=hsm?'template language':'speech';
   const recipient=digital?'queue ':abandonment?'':'destination ';
   const hint=abandonment?'Apenas um abandono elegível por sessão.':digital?
    'O vínculo entre a conversa e a fila é fictício.':'A permissão e o recibo são fictícios.';
   return scenario({required:'service '+recipient+content,hint:hint+' Nenhuma mensagem é enviada.',
     write:true,ok:abandonment?'Simular abandono elegível':digital?'Confirmar vínculo fictício':'Simular envio autorizado',
     ...(digital?{input:'Referência da conversa fictícia'}:{}),...(abandonment?{once:'abandono'}:{}),
     choices:{denied,...(digital?{unlinked:'Fila sem vínculo'}:{}),...(abandonment?{completed:'Já atendido'}:{}),
      ...(hsm?{paused:'Modelo pausado',language:'Idioma divergente'}:{})}},
    (action,text)=>{
     if(abandonment&&(action==='completed'||session.completed))
      return result('error','Atendimento concluído',undefined,{...session,completed:true});
     if(action==='paused'||action==='language')return fail('Modelo indisponível para este idioma');
     if(action==='unlinked')return fail('Fila sem vínculo');
     if(digital&&!text)return invalid('Informe a referência de teste para a conversa.');
     return success(digital?'Conversa e fila vinculadas':hsm?'Modelo aceito':'SMS aceito',digital?text:true);
    });
  }
  case 105:case 108:{
   const structured=code===108;
   return scenario({required:'service model prompt source',ok:'Aplicar resposta fictícia',
     hint:'Sem consulta ao modelo. A resposta é fornecida por quem testa.',
     input:structured?'Resposta JSON fictícia':'Resposta fictícia',example:structured?'{"resposta":"suporte"}':'suporte',choices:{late}},
    (_,text)=>{
     if(!text)return invalid('Informe a resposta de teste.');
     const answer=structured?field(json(text),'resposta'):text;
     return typeof answer==='string'&&answer.trim()?success('Resposta interpretada',answer):fail('Formato inválido');
    });
  }
  case 113:case 114:{
   const tts=code===114;
   const attempts=Number(v.attempts??2);
   const prompt=tts?v.speech+' · '+(v.voice||'voz padrão'):v.audio;
   return scenario({required:tts?'speech language':'audio language',input:'Fala fictícia do interlocutor',
     hint:prompt+' · '+v.language+'. Sem acesso ao microfone. Tentativa '+(retries+1)+' de '+attempts+'.',
     ok:'Aplicar transcrição fictícia',choices:{silence:'Simular silêncio',noise:'Simular ruído',late}},
    (action,text)=>{
     if(action==='noise'||action==='silence'){
      const silence=action==='silence';
      const retry=retries+1<attempts;
      return result(retry?'retry':silence?'timeout':'error',silence?'Silêncio':'Ruído',undefined,session,silence?delay:0);
     }
     return text?success('Transcrição fictícia',text):invalid('Insira uma fala de teste ou simule silêncio.');
    });
  }
  case 115:case 116:case 117:case 118:case 119:case 120:case 121:case 122:{
   const correlated=code===119||code===120;
   const tts=!correlated&&code%2===0;
   const provider=code<=116?'Bedrock':code<=118?'ChatGPT':code===119?'Nama':code===120?'Lira':'Gemini';
   const media=tts?'speech':'audio';
   const preview=correlated?'Confira a referência do turno ou da sessão.':
    [v[media],tts?v.voice||'voz padrão':null,v.language].filter(Boolean).join(' · ')+'.';
   const example=correlated?'{"referencia":"local","intencao":"vendas"}':
    tts?'{"intencao":"vendas","resposta":"Olá"}':'{"intencao":"vendas"}';
   return scenario({required:correlated?'service assistant source reference':'service model prompt language '+media,
     hint:provider+' · '+preview+' Formato local de teste. Apenas a intenção é copiada. Nenhuma ação é executada.',
     input:'Classificação JSON fictícia',ok:'Validar classificação',example,
     choices:{ambiguous:'Intenção ambígua',late:'Resposta após transferência',...(correlated?{}:{media:tts?'Falha de síntese':'Áudio ausente'})}},
    (action,text)=>{
     if(action==='media')return fail('Falha de mídia');
     if(action==='ambiguous')return fail('Intenção indefinida');
     if(!text)return invalid('Informe uma classificação fictícia em JSON.');
     const obj=json(text);
     const intent=field(obj,'intencao');
     if(typeof intent!=='string'||!intent.trim())return fail('Classificação inválida');
     if(obj&&typeof obj==='object'&&Object.hasOwn(obj,'acao')&&field(obj,'acao')!=='responder')
      return fail('Ação não autorizada');
     if(correlated){
      const expected=voiceReference(v.reference!,session.variables);
      if(!expected||field(obj,'referencia')!==expected)return fail('Referência divergente');
     }
     const answer=field(obj,'resposta');
     if(tts&&(typeof answer!=='string'||!answer.trim()))return fail('Resposta falada ausente');
     return success('Intenção reconhecida',intent);
    });
  }
  case 123:case 126:{
   const pro=code===126;
   const spent=session.spent??0;
   return scenario({required:'service assistant prompt source'+(pro?' model budget':''),
     hint:'Sem acesso ao agente ou à memória de outras sessões.'+(pro?' Créditos fictícios usados nesta sessão · '+spent+'.':''),
     input:pro?'Resposta e custo em JSON':'Resposta fictícia do agente',example:pro?'{"resposta":"pronto","custo":1}':'pronto',
     ok:'Confirmar resposta fictícia',choices:{interrupted:'Interromper com nova pergunta',late,...(pro?{denied:'Pro indisponível'}:{})}},
    (action,text)=>{
     if(action==='interrupted')return result('retry','Pergunta interrompida');
     if(!text)return invalid('Informe a resposta do agente de teste.');
     if(!pro)return success('Resposta do agente',text);
     const obj=json(text);
     const reply=field(obj,'resposta'),cost=field(obj,'custo');
     if(typeof reply!=='string'||!reply.trim()||typeof cost!=='number'||!Number.isSafeInteger(cost)||cost<0)
      return fail('Resposta ou custo inválido');
     if(spent+cost>Number(v.budget))return fail('Limite de créditos excedido');
     return result('success','Resposta do agente Pro',reply,{...session,spent:spent+cost});
    });
  }
  case 124:case 127:
   return scenario({required:'reference source',once:['reference'],ok:'Aplicar retorno',
     hint:'Um retorno fictício por referência. Use resolvido, transferido ou falha.',input:'Motivo fictício da saída',
     choices:{late:'Retorno após transferência'}},
    (_,text)=>{
     if(text==='falha')return fail('Agente indisponível');
     if(text!=='transferido'&&text!=='resolvido')return invalid('Confira o motivo de saída.');
     return success('Retorno do agente',text);
    });
  case 125:case 128:{
   const pro=code===128;
   return scenario({required:'reference prompt',once:['reference'],ok:'Simular nota interna autorizada',
     hint:'Resumo fornecido por quem testa. Sem geração, validação de fidelidade ou gravação na central.',
     choices:{denied:'Equipe sem permissão'},write:true,input:pro?'Resumo fictício em JSON':'Resumo fictício',
     ...(pro?{example:'{"confirmado":"realizado","pendente":"revisar"}'}:{})},
    (_,text)=>{
     if(!text)return invalid('Informe uma nota de teste.');
     if(!pro)return success('Nota privada simulada',text);
     const obj=json(text);
     const confirmed=field(obj,'confirmado'),pending=field(obj,'pendente');
     return typeof confirmed==='string'&&confirmed.trim()&&typeof pending==='string'&&pending.trim()?
      success('Nota privada simulada',JSON.stringify({confirmado:confirmed,pendente:pending})):fail('Confira ações e pendências');
    });
  }
  case 129:case 130:case 132:{
   const omni=code===132;
   return scenario({required:code===129?'queue':'service queue',once:'transferência',
     hint:'Fila simulada · '+v.queue+'. Um aceite por sessão. Sem consulta de disponibilidade ou transferência real.',
     ok:'Simular transferência aceita',timeout:'Simular fila sem resposta',choices:{denied:'Destino não autorizado'},
     ...(omni?{input:'Referência fictícia da interação Omni'}:{})},
    (_,text)=>omni&&!text?invalid('Informe a referência da interação.'):success('Transferência simulada',omni?text:v.queue!));
  }
  case 131:
   return scenario({required:'service queue',hint:'Quantidade de pessoas na fila DS fictícia. Zero indica uma fila vazia.',
     input:'Quantidade em espera',example:'0',ok:'Consultar fila fictícia',choices:{denied}},
    (_,text)=>/^(0|[1-9]\d*)$/.test(text)&&Number.isSafeInteger(Number(text))?
     success('Ocupação da fila consultada',Number(text)):fail('Quantidade inválida'));
  case 133:
   return scenario({required:'service reference',hint:'A empresa e o estado do serviço Omni são fictícios.',
     input:'Estado fictício do serviço',example:'disponível',ok:'Consultar serviço autorizado',choices:{denied:'Outra empresa'}},
    (_,text)=>text?success('Estado do serviço consultado',text):invalid('Informe o estado do serviço.'));
  case 134:
   return scenario({required:'line destination',once:'transferência',hint:'Ramal fictício. Sem conexão a um PABX.',
     ok:'Simular transferência concluída',choices:{busy:'Ramal ocupado',refused:'Transferência recusada',dropped:'Queda da chamada'}},
    action=>{
     if(action==='dropped')return result('stop','Fim da simulação. A chamada caiu na transição.');
     if(action==='busy'||action==='refused')return fail(action==='busy'?'Ramal ocupado':'Transferência recusada');
     return success('Transferência para ramal');
    });
  case 136:{
   const pending=retries>0;
   return scenario({required:'destination',once:'transferência',write:pending?'pending':false,
     hint:pending?'Pedido aceito. Aguarde a notificação final simulada.':'O aceite do pedido SIP REFER ainda exige confirmação. Não há tráfego SIP.',
     ok:pending?'Confirmar transferência SIP':'Simular aceite do REFER'},
    ()=>pending?success('Transferência SIP confirmada'):result('retry','REFER aceito, sem confirmação'));
  }
  case 137:case 141:
   return scenario({required:'service ticket',input:'Estado autorizado de teste',example:'Em análise',
     hint:(code===137?'TOPdesk':'Zendesk')+' · Identidade e autorização fictícias. Somente o estado é copiado.',
     ok:'Simular identidade confirmada',choices:{denied:'Identidade não confirmada'}},
    (_,text)=>text?success('Estado do chamado consultado',text):invalid('Informe o estado fictício do chamado.'));
  case 138:case 142:
   return scenario({required:'service requester subject description',write:true,
     once:['service','requester','subject'],
     hint:(code===138?'TOPdesk':'Zendesk')+' · Um protocolo fictício por solicitante e assunto nesta sessão. Nenhum chamado é criado.',
     input:'Protocolo fictício',ok:'Confirmar criação fictícia',choices:{pending:'Aceito sem protocolo',dropped:'Queda durante a criação'}},
    (action,text)=>{
     if(action==='pending'||action==='dropped')return result('stop','Criação sem confirmação. Revise antes de repetir.');
     return text?success('Protocolo confirmado',text):invalid('Informe o protocolo de teste.');
    });
  case 139:
   return scenario({required:'service group',hint:'O catálogo e o vínculo da empresa no TOPdesk são fictícios.',
     ok:'Simular grupo habilitado',choices:{denied:'Outra empresa',disabled:'Grupo desabilitado'}},
    action=>action==='disabled'?fail('Grupo indisponível'):success('Grupo habilitado',v.group!));
  case 140:
   return scenario({required:'service requester',hint:'Sem consulta ao TOPdesk. A validação devolve apenas uma confirmação.',
     ok:'Simular solicitante único',choices:{ambiguous:'Vários solicitantes',absent:'Nenhum solicitante'}},
    action=>action==='ok'?success('Solicitante validado'):fail('Identidade inconclusiva'));
  default:return 'Apenas desenho. Este bloco não tem simulação de voz.';
 }
}
