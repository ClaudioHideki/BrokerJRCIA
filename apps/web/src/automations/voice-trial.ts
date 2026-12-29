import {fieldIssue,hasSensitiveValue,scheduleIssue,selectedDays,validName,voiceReference,weekdays} from './voice-draft-fields.js';
import {replyTrial} from './voice-replies.js';

export type Voice={id:string;values:Record<string,string>;keys:Array<{id:string;digit:string;label:string}>};
type Scalar=string|number|boolean|null;
type Value=Scalar|readonly Scalar[];
export type Session={
 variables:ReadonlyMap<string,Value>;
 receipts:ReadonlySet<string>;
 redials:ReadonlyMap<string,string>;
 center?:string;
 completed?:boolean;
 spent?:number;
 pending?:{code:number;destination:string;count:number};
};
export const startSession=():Session=>({variables:new Map(),receipts:new Set(),redials:new Map()});
export type Outcome={port:string;event:string;session:Session;seconds:number};
export type Complete=(port:string,event:string,value?:Value,state?:Session,seconds?:number)=>Outcome;
export type Trial={
 hint:string;
 actions:Record<string,string>;
 input?:string;
 example?:string;
 run:(action:string,answer:string)=>Outcome;
};

// Values stay in the current React state only. Never interpolate them into
// the log, prompts or labels, even after a DTMF capture or a transcription.
export function assign(session:Session,name:string|undefined,value:Value):Session {
 if(!name||!validName(name))return session;
 return {...session,variables:new Map(session.variables).set(name,value)};
}
export function discard(session:Session,name:string|undefined):Session {
 if(!name||!session.variables.has(name))return session;
 const variables=new Map(session.variables);
 variables.delete(name);
 return {...session,variables};
}
const nameOf=(name:string)=>name.match(/^\{\{\s*([^{}]+?)\s*\}\}$/)?.[1]??name;
const scalar=(v:unknown):v is Scalar=>v===null||typeof v==='string'||typeof v==='boolean'||Number.isFinite(v);
function literal(text:string,session:Session):Value|undefined {
 if(text.startsWith('{{'))return session.variables.get(nameOf(text));
 // Preserve leading zeros. Quotes can distinguish "1" from numeric 1.
 if(!/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?)$/.test(text)&&!/^[[{"]/.test(text))return text;
 try{
  const parsed:unknown=JSON.parse(text);
  if(scalar(parsed))return parsed;
  if(Array.isArray(parsed)&&parsed.length<=64&&parsed.every(scalar))return parsed;
 }catch{/* Do not interpret malformed input as a successful assignment. */}
 return;
}
function compare(a:Value|undefined,operation:string,b:Value|undefined){
 if(a==null||b==null)return false;
 switch(operation){
  case 'Igual':return a===b;
  case 'Diferente':return a!==b;
  case 'Maior':return typeof a==='number'&&typeof b==='number'&&a>b;
  case 'Menor':return typeof a==='number'&&typeof b==='number'&&a<b;
  case 'Contém':return typeof a==='string'&&typeof b==='string'?a.includes(b):Array.isArray(a)&&a.includes(b);
  default:return false;
 }
}

// The fixture is a UTC instant, independent of the workstation's time zone.
// After midnight, the weekday belongs to the evening a shift started.
function isOpen(v:Voice['values'],clock:string){
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(clock))return;
 const when=new Date(clock+':00Z');
 if(!Number.isFinite(when.valueOf())||when.toISOString().slice(0,16)!==clock)return;
 const date=new Intl.DateTimeFormat('en-GB',{timeZone:v.timezone!,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const parts=date.formatToParts(when);
 const get=(type:string)=>parts.find(p=>p.type===type)!.value;
 const time=get('hour')+':'+get('minute');
 const weekday=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(get('weekday'));
 const overnight=v.start!>v.end!;
 const day=overnight&&time<v.end!?(weekday+6)%7:weekday;
 return selectedDays(v.days!)!.includes(weekdays[day]!)&&
  (overnight?time>=v.start!||time<v.end!:time>=v.start!&&time<v.end!);
}

export function trialFor(block:Voice,session:Session,elapsed=0):Trial|string {
 const trial=describe(block,session,elapsed);
 if(typeof trial==='string')return trial;
 return {...trial,run:(action,input)=>{
  if(!Object.hasOwn(trial.actions,action)||input.length>500||hasSensitiveValue(input))
   return {port:'issue',event:'Confira a opção e use somente dados fictícios, sem credenciais.',session,seconds:0};
  return trial.run(action,input.trim());
 }};
}
function describe(block:Voice,session:Session,elapsed:number):Trial|string {
 const v=block.values;
 const code=Number(block.id.slice(4));
 const destination=v.destination??'';
 const retries=session.pending?.code===code&&session.pending.destination===destination?session.pending.count:0;
 const has=(...fields:string[])=>fields.every(k=>v[k]?.trim());
 if(Object.entries(v).some(([key,value])=>fieldIssue(key,value)||scheduleIssue(key,v)))
  return 'Revise os campos destacados antes de simular.';
 const result:Complete=(port,event,value,state=session,seconds=0)=>{
  if(port==='retry')state={...state,pending:{code,destination,count:retries+1}};
  else if(state.pending&&port!=='issue'){
   state={...state};
   delete state.pending;
  }
  if(port==='error'||port==='timeout')state=discard(state,v.variable);
  return {port,event,session:value===undefined?state:assign(state,v.variable,value),seconds};
 };
 const invalid=(event:string)=>result('issue',event);
 const fail=(event:string)=>result('error',event);
 const timeout=()=>result('timeout','Prazo esgotado',undefined,session,Number(v.seconds??0));
 const remember=(key:string)=>({...session,receipts:new Set(session.receipts).add(key)});
 const repeated=()=>result('stop','Evento repetido. Simulação interrompida sem nova operação.');
 const local=(hint:string,label:string,run:()=>Outcome):Trial=>({hint,actions:{ok:label},run});
 switch(code){
  case 85:
   if(!has('variable','value'))return 'Informe o nome da variável e o valor.';
   return local('Somente nesta sessão. Use texto, número, true, false, null ou uma lista JSON de até 64 itens.','Atribuir valor',()=>{
    const value=literal(v.value!,session);
    return value===undefined?invalid('Confira o valor ou a variável de origem.'):result('next','Atribuição local',value);
   });
  case 86:case 87:{
   if(!has('field','compare',code===86?'value':'other')||
      !['Igual','Diferente','Maior','Menor','Contém'].includes(v.compare!))return 'Complete a comparação.';
   return local('Comparação sem conversão de tipos. Campo nulo ou ausente segue pela saída negativa.','Avaliar condição',()=>{
    const a=session.variables.get(nameOf(v.field!));
    const b=code===86?literal(v.value!,session):session.variables.get(nameOf(v.other!));
    const yes=compare(a,v.compare!,b);
    return result(yes?'yes':'no',yes?'Condição verdadeira':'Condição falsa');
   });
  }
  case 88:
   if(!has('timezone','days','start','end')||!selectedDays(v.days!)?.length)return 'Escolha fuso, dias e horários válidos.';
   return {hint:'Horário em '+v.timezone+'. A abertura inclui o início e exclui o fim. O calendário é fictício.',
    input:'Data e hora de teste em UTC',actions:{ok:'Avaliar horário',closed:'Simular exceção de fechamento'},
    run:(choice,clock)=>{
     const open=isOpen(v,clock);
     if(open===undefined)return invalid('Informe uma data e hora de teste válidas em UTC.');
     return open&&choice!=='closed'?result('open','Dentro do horário'):result('closed','Fora do horário');
    }};
  case 91:case 135:{
   if(!has('group'))return 'Informe o grupo ou a URA de destino.';
   const names=(v.inputs??'').split(',').map(n=>nameOf(n.trim())).filter(Boolean);
   if(!names.every(validName)||new Set(names).size!==names.length)return 'Mapeie nomes distintos separados por vírgulas.';
   const sub=code===91;
   return {hint:'Apenas os nomes de entrada separados por vírgulas são mapeados. O destino não é executado.',
    ...(sub?{input:'Retorno fictício do grupo'}:{}),
    actions:{ok:sub?'Simular retorno do grupo':'Entrar na URA fictícia',error:'Destino indisponível',timeout:'Sem resposta'},
    run:(action,text)=>{
     if(action==='timeout')return timeout();
     if(action==='error')return fail('Destino indisponível');
     if(names.some(name=>!session.variables.has(name)))return fail('Entrada ausente');
     if(sub)return text?result('success','Retorno do grupo',text):invalid('Informe o retorno do grupo.');
     const key='ura:'+v.group;
     if(session.receipts.has(key))return repeated();
     const variables=new Map(names.map(name=>[name,session.variables.get(name)!]));
     return result('success','Contexto transferido',true,{...remember(key),variables});
    }};
  }
  case 92:return local('O percurso registra apenas a etapa e a duração virtual. Nenhum log é enviado.',
   'Registrar etapa local',()=>result('next','Registro da sessão · '+elapsed+' s'));
  case 93:return local('A anotação fica no editor, fora da sequência da chamada.',
   'Concluir revisão',()=>result('stop','Fim da revisão da anotação.'));
  case 94:{
   if(!has('line','destination'))return 'Informe linha e destino fictícios.';
   const target=voiceReference(v.destination!,session.variables);
   const key='retorno:'+target;
   return {hint:'Um retorno por destino nesta simulação. Sem discagem, permissão real ou disputa entre processos.',
    actions:{ok:'Simular IA autorizada',human:'Simular atendente autorizado',denied:'Permissão negada',
     timeout:'Simular chamada sem resposta',unknown:'Sem confirmação'},
    run:action=>{
     if(!target)return fail('Destino ausente');
     if(session.receipts.has(key))return repeated();
     if(action==='denied')return fail('Permissão negada');
     if(action==='timeout')return timeout();
     if(action==='unknown')return result('stop','Retorno incerto. Confira antes de repetir.',undefined,session,Number(v.seconds??0));
     return result('success','Retorno reservado',action==='human'?'atendente':'IA',remember(key));
    }};
  }
  case 95:{
   const source=nameOf(v.source??'');
   const labels:Record<string,string>={Adicionar:'Adicionar item',Remover:'Remover item',Buscar:'Buscar item',Contar:'Contar itens'};
   const operation=v.operation??'';
   if(!validName(source)||!Object.hasOwn(labels,operation)||operation!=='Contar'&&!has('value'))
    return 'Informe a variável da lista, a operação e o valor ou posição.';
   return {hint:'Posições a partir de 1. Adicionar inicia uma lista ausente. Limite de 64 itens.',
    actions:{ok:labels[operation]!,timeout:'Simular tempo esgotado antes da operação'},run:action=>{
    if(action==='timeout')return timeout();
    const list=session.variables.get(source)??(operation==='Adicionar'?[]:undefined);
    if(!Array.isArray(list))return result('error','Lista ausente ou inválida');
    if(operation==='Contar')return result('success','Contagem local',list.length);
    const value=literal(v.value!,session);
    if(operation==='Adicionar'){
     if(!scalar(value)||list.length>=64)return result('error','Valor inválido ou lista cheia');
     const changed=[...list,value];
     return result('success','Item adicionado',changed,assign(session,source,changed));
    }
    if(typeof value!=='number'||!Number.isInteger(value)||value<1||value>list.length)return result('error','Posição inválida');
    if(operation==='Buscar')return result('success','Item localizado',list[value-1] as Scalar);
    const changed=list.filter((_,i)=>i!==value-1);
    return result('success','Item removido',changed,assign(session,source,changed));
   }};
  }
  case 96:
   if(!has('center'))return 'Informe o centro de custo.';
   return {hint:'A permissão é fictícia. A troca vale somente para esta sessão.',
    actions:{ok:'Simular centro autorizado',denied:'Simular centro de outra empresa'},
    run:action=>action==='denied'?fail('Centro recusado'):result('next','Centro alterado',undefined,{...session,center:v.center!})};
  case 98:case 99:{
   if(!has('queue'))return 'Informe a fila de retorno.';
   const queue=voiceReference(v.queue!,session.variables);
   const reference=voiceReference(v.reference??'',session.variables);
   const key=JSON.stringify([queue,reference]);
   if(code===99)return {hint:'Consulta somente a agenda desta simulação pela fila e referência.',
    actions:{ok:'Consultar retorno',error:'Consulta indisponível',timeout:'Sem resposta'},
    run:action=>{
     const status=session.redials.get(key);
     if(action==='timeout')return timeout();
     if(action==='error'||!status)return fail('Retorno indisponível');
     return result('success','Rediscagem '+status,status);
    }};
   const attempts=Number(v.attempts),interval=Number(v.seconds);
   if(!has('attempts','seconds')||!Number.isSafeInteger(attempts*interval))return 'Revise as tentativas e o intervalo.';
   return {hint:'Relógio virtual. O atendimento encerra na primeira tentativa. Nenhuma rediscagem é agendada fora do teste.',
    actions:{ok:'Deixar agendada',answered:'Atender na primeira tentativa',revoked:'Revogar permissão',exhausted:'Esgotar tentativas'},
    run:action=>{
     if(!queue||reference===undefined)return fail('Fila ou referência ausente');
     const status=action==='answered'?'concluída':action==='revoked'?'cancelada':action==='exhausted'?'esgotada':'agendada';
     const seconds=action==='answered'?interval:action==='exhausted'?attempts*interval:0;
     const redials=new Map(session.redials).set(key,status);
     return result(action==='revoked'?'error':action==='exhausted'?'timeout':'success','Rediscagem '+status,undefined,{...session,redials},seconds);
    }};
  }
  default:return replyTrial(code,v,session,result,retries);
 }
}
