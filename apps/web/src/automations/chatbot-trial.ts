import {AiModelPolicySchema,DataJsonSchema,DataVariableKeySchema,parseInputCapture} from '@jrc/contracts';
import {draftIssue,readBlockDraft,type DraftConfig,type DraftOptions} from './block-draft.js';
import {validateLocalTrial} from './connector-contract.js';

type Values=Record<string,string>;
type TrialField={key:string;label:string;choices?:readonly string[]};
export type TrialResult={port:string|null;message:string;details:Values;target?:string};
const text=(key:string,label:string):TrialField=>({key,label});
const select=(key:string,label:string,...choices:string[]):TrialField=>({key,label,choices});
const receipt=select('receipt','Recibo fictício','Confirmado','Recusado','Sem confirmação');
const transfer=select('receipt','Recibo fictício','Aceite recebido','Retorno recebido','Recusado','Sem confirmação');
const scope=select('scope','Empresa do registro fictício','Empresa atual','Outra empresa');
const identity=[scope,text('source','Identificador do registro fictício'),text('contact','Contato do registro fictício')];
const answer=text('answer','Resposta fictícia');
const compatibility=select('compatibility','Formato no canal de teste','Compatível','Incompatível');
const mimeTypes:Record<string,string[]>={
 Imagem:['image/jpeg','image/png'],Áudio:['audio/ogg','audio/mpeg'],Vídeo:['video/mp4'],Documento:['application/pdf'],
};
const samples:Record<string,TrialField[]>={
 'JRC-003':[text('answer','Frase de teste')],
 'JRC-005':[compatibility,text('choice','Número do cartão'),select('button','Número do botão','1','2','3','4')],
 'JRC-006':[answer,text('attempt','Número da tentativa')],
 'JRC-008':[compatibility,text('choice','Número do botão')],
 'JRC-009':[select('mime','Tipo declarado da amostra',...Object.values(mimeTypes).flat()),receipt],
 'JRC-015':[answer],
 'JRC-017':[text('collection','Coleção autorizada'),select('access','Acesso ao concluir','Ativo','Revogado')],
 'JRC-018':[text('session','Sessão autorizada'),select('action','Proposta da IA','Responder','Executar ferramenta'),answer],
 'JRC-019':[receipt],
 'JRC-020':[receipt],
 'JRC-022':identity,
 'JRC-023':[select('navigation','Ação de teste','Voltar','Fechar')],
 'JRC-025':[text('session','Sessão do recibo'),transfer],
 'JRC-026':identity,
 'JRC-030':[select('channel','Canal de teste','WhatsApp','Webchat','SMS','E-mail'),receipt],
 'JRC-032':[scope,text('bot','Bot autorizado'),text('entry','Entrada autorizada'),
  select('owner','Quem controla a conversa','Bot de origem','Bot de destino'),receipt],
};
const reference=/\{\{\s*([\w.-]+)\s*\}\}/gu;
const sensitive=/token|secret|credencial|credential|authorization|api.?key|senha|password|private.?key/i;
const exampleKey=(name:string)=>'var:'+name;
const invalid=(message:string):TrialResult=>({port:'error',message,details:{}});
const pause=(message:string):TrialResult=>({port:null,message,details:{}});
const success=(message:string,details:Values={}):TrialResult=>({port:'success',message,details});
const validFile=(name:string)=>/^[\p{L}\d][\p{L}\d_. -]{0,149}$/u.test(name);
const phrase=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const score=(value:string)=>/^(?:0(?:[.,]\d+)?|1(?:[.,]0+)?)$/.test(value)?Number(value.replace(',','.')):NaN;
function labPage(value:string,site:'midia'|'portal'){
 if(!value||/[\s\\?#]/.test(value))return false;
 try{
  const url=new URL(value);
  return url.origin==='https://'+site+'.example.invalid'&&!url.username&&!url.password;
 }catch{return false}
}

// Collect only the names the author actually used. The trial has no access
// to contacts, persistent state, the organization's catalogs or a transport.
export function trialFields(data:Record<string,unknown>):TrialField[]|null {
 if(!DataJsonSchema.safeParse(data).success)return null;
 const draft=readBlockDraft(data);
 if(!draft||!Object.hasOwn(samples,draft.id))return null;
 const options=data.draftOptionsV1 as DraftOptions|undefined;
 const names=new Set<string>();
 const values=[...Object.values(draft.values),...Object.values(options?.values??{}),
  ...Object.values(draft.groups).flatMap(rows=>rows.flatMap(row=>Object.values(row.values))),
  ...Object.values(options?.groups??{}).flatMap(rows=>rows.flatMap(row=>Object.values(row)))];
 for(const value of values)for(const match of value.matchAll(reference)){
  const name=match[1]!;
  if(DataVariableKeySchema.safeParse(name).success&&!sensitive.test(name))names.add(name);
 }
 const fields=[...Array.from(names,name=>text(exampleKey(name),'Exemplo de '+name)),...samples[draft.id]!];
 const opt=options?.values;
 if(draft.id==='JRC-003'&&opt?.confidence)fields.push(text('confidence','Confiança fictícia de 0 a 1'));
 if(draft.id==='JRC-009'&&opt?.source==='Variável Base64')fields.push(text('mediaVariable','Nome da variável na amostra'));
 if(draft.id==='JRC-015'&&opt?.enabled==='Sim'){
  fields.push(text('intent','Intenção sugerida'),text('allowedIntent',opt.reuse==='Sim'?'Intenção do último condicional':'Intenção autorizada'));
 }
 if(draft.id==='JRC-017'&&draft.values.operation==='Consultar')fields.push(answer);
 if(draft.id==='JRC-030'&&draft.values.template)fields.push(text('template','Modelo autorizado no canal'));
 if(draft.id==='JRC-032'&&opt?.exportVariables==='Sim')fields.push(text('allowed','Variáveis autorizadas, separadas por vírgula'));
 return fields;
}

function trialSurvey(v:Values,sample:Values):TrialResult{
 const answer=sample.answer!.trim(),limit=v.attempts??(v.scale==='0 a 10'?'1':'3');
 if(!/^(?:[1-9]\d?|100)$/.test(limit)||!/^(?:[1-9]\d?|100)$/.test(sample.attempt!)||Number(sample.attempt)>Number(limit))
  return pause('Use uma tentativa dentro do limite de '+limit+'.');
 const value=v.scale==='Texto livre'?sample.answer:v.scale==='Sim ou não'?(answer==='1'?'Sim':answer==='2'?'Não':null):
  (v.scale==='1 a 5'?/^[1-5]$/:/^(?:[0-9]|10)$/).test(answer)?answer:null;
 if(!value)return Number(sample.attempt)<Number(limit)?pause('Resposta inválida. Peça outra nota.'):invalid('Tentativas esgotadas.');
 return success('Resposta válida para esta escala.',{[v.variable!]:value});
}

function trialCard(draft:DraftConfig,options:DraftOptions|undefined,v:Values,sample:Values):TrialResult{
 if(sample.compatibility!=='Compatível')return invalid('O canal de teste não aceita este formato.');
 const carousel=draft.id==='JRC-005',choice=sample.choice!;
 const row=(carousel?draft.groups.cards:draft.groups.buttons)?.[Number(choice)-1];
 if(!/^[1-9]\d?$/.test(choice)||!row)return invalid('Escolha um item existente.');
 const index=carousel?Number(sample.button)-1:0;
 const action=options&&Object.hasOwn(options.groups,row.id)?options.groups[row.id]![index]:undefined;
 if(!carousel&&v.layout==='Um botão de URL'&&action?.type!=='URL')return invalid('Informe uma URL de destino.');
 if(index&&!action)return invalid('Este cartão não tem o botão selecionado.');
 const render=(value:string)=>value.replace(reference,(_,key:string)=>sample[exampleKey(key)]??'');
 const details:Values={Título:carousel?row.values.title!:v.title!};
 const button=index?action?.text:carousel?row.values.action:row.values.name;
 const image=carousel?row.values.media:v.media;
 if(image)details['Imagem']=render(image);
 if(button)details['Botão']=button;
 if(action){
  if(!button||!action.type)return invalid('Preencha o texto e o tipo do botão.');
  if(action.type==='Bloco'){
   if(!action.block)return invalid('Escolha um bloco de destino.');
  }else{
   const valid=action.type==='URL'?labPage(render(action.url??''),'portal'):
    action.type==='Telefone'?parseInputCapture('phone',render(action.phone??'')).valid:
    action.type==='Copiar'&&action.copy?.trim();
   if(!valid)return invalid('Confira o destino ou o conteúdo do botão.');
   return {port:null,message:'Ação simulada sem abrir endereço, copiar ou telefonar.',details};
  }
 }
 if(v.capture!=='Não')details[v.variable!]=carousel||!row.values.value?choice:render(row.values.value);
 return {port:'draft-'+row.id,message:'Escolha simulada.',details,...(action?.block?{target:action.block}:{})};
}

function trialIntent(draft:DraftConfig,v:Values,sample:Values):TrialResult {
 const input=' '+phrase(sample.answer!)+' ';
 const hits=draft.groups.intents!.filter(row=>row.values.examples!.replace(reference,(_,key:string)=>sample[exampleKey(key)]??'').split(/\r?\n/).some(raw=>{
  const example=phrase(raw);
  return example&&input.includes(' '+example+' ');
 }));
 if(v.confidence&&(!Number.isFinite(score(v.confidence))||!Number.isFinite(score(sample.confidence!))))
  return pause('Para este teste use um limiar e uma confiança entre 0 e 1.');
 if(hits.length!==1||(v.confidence&&score(sample.confidence!)<score(v.confidence)))
  return pause('Peça esclarecimento antes de encaminhar. Nenhuma intenção segura foi identificada.');
 const hit=hits[0]!;
 return {port:'draft-'+hit.id,message:'Uma intenção corresponde aos exemplos.',details:{[v.variable!]:hit.values.name!.trim()}};
}

function trialBot(draft:DraftConfig,v:Values,sample:Values):TrialResult {
 if(sample.scope!=='Empresa atual'||sample.bot!==v.bot||sample.entry!==v.entry)return invalid('Destino ou entrada sem autorização.');
 if(sample.owner==='Bot de destino')return pause('O destino já controla a sessão. O evento repetido não gera ação.');
 if(sample.receipt==='Sem confirmação')return pause('Posse incerta. Concilie a transferência antes de repetir.');
 if(sample.receipt==='Recusado')return invalid('O bot de origem mantém a sessão.');
 const rows=draft.groups.inputs??[];
 const details:Values={'Responsável':v.bot!,'Entrada':v.entry!};
 const allowed=new Set(sample.allowed?.split(',').map(key=>key.trim()));
 for(const match of (draft.values.summary??'').matchAll(reference)){
  if(v.exportVariables!=='Sim'||!allowed.has(match[1]!))return invalid('O resumo contém uma variável sem autorização.');
 }
 if(v.summary)details['Resumo']=v.summary;
 if(v.exportVariables==='Sim'){
  if(!rows.length)return pause('Adicione um campo por variável a exportar.');
  for(const {values:{key,value}} of rows){
   const name=/^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value!)?.[1];
   if(!name||!allowed.has(name)||!key||Object.hasOwn(details,key)||key===v.variable)
    return invalid('Informe apenas referências a variáveis autorizadas, com nomes de destino distintos.');
   details[key]=sample[exampleKey(name)]!;
  }
 }else if(rows.length)return pause('Revise os campos adicionais ou autorize a exportação de variáveis.');
 details[v.variable!]='Aceito';
 return success('O bot de origem fica em pausa. Só o destino pode responder.',details);
}

/** Only display the simulated decision. No request, retry or graph update. */
export function runChatbotTrial(data:Record<string,unknown>,input:Values):TrialResult {
 const fields=trialFields(data);
 if(!fields||!DataJsonSchema.safeParse(input).success)return pause('Confira o desenho e os exemplos do teste.');
 const draft=readBlockDraft(data)!;
 const {draftOptionsV1,...base}=data;
 const options=draftOptionsV1 as DraftOptions|undefined;
 // With a URL or Base64 variable the separate file reference is optional.
 // Keep the adapter's normal field checks and validate the chosen source
 // locally below. The placeholder never goes into the drawing or a request.
 const dynamic=draft.id==='JRC-009'&&options?.values.source&&!draft.values.file;
 const plan=validateLocalTrial(dynamic?{...base,blockDraftV1:{...draft,values:{...draft.values,file:'amostra'}}}:base,
  draft.id==='JRC-008'&&options?.values.layout==='Um botão de URL');
 if(!plan||plan.errors.length)return pause(plan?.errors[0]??'Confira as opções do rascunho.');
 if((draft.groups.inputs?.length&&draft.id!=='JRC-032')||draft.groups.outputs?.length)
  return pause('Para testar campos adicionais ou mapeamentos, use Revisar integração.');
 const sample:Values={};
 for(const f of fields){
  const value=input[f.key]??f.choices?.[0]??'';
  if(typeof value!=='string'||!value.trim()||draftIssue({key:f.key,kind:'long',label:f.label},value)||
    (f.choices&&!f.choices.includes(value)))return pause('Revise o campo de teste “'+f.label+'”.');
  sample[f.key]=value;
 }
 const v:Values={};
 for(const [name,raw] of Object.entries({...draft.values,...options?.values})){
  const rendered=raw.replace(reference,(_,key:string)=>sample[exampleKey(key)]??'{}');
  if(/[{}]/.test(rendered)||draftIssue({key:name,kind:'long',label:name},rendered))
   return pause('Confira os valores e remova dados de acesso.');
  v[name]=rendered;
 }
 const details:Values={};
 if(draft.id==='JRC-003')return trialIntent(draft,v,sample);
 if(draft.id==='JRC-005'||draft.id==='JRC-008')return trialCard(draft,options,v,sample);
 if(draft.id==='JRC-006')return trialSurvey(v,sample);
 if(draft.id==='JRC-009'){
  if(!mimeTypes[v.mediaType!]?.includes(sample.mime!))return invalid('O formato declarado não corresponde ao tipo de mídia.');
  if(v.source==='URL direta'){
   if(v.base64Variable||!labPage(v.url!,'midia'))return invalid('Use apenas a origem HTTPS de mídia deste teste, sem autenticação ou parâmetros.');
  }else if(v.source==='Variável Base64'){
   if(v.url||!v.base64Variable||v.base64Variable!==sample.mediaVariable)return invalid('A variável da amostra não corresponde à origem.');
  }else if(v.url||v.base64Variable||!validFile(v.file!))return invalid('Confira a origem e a referência de arquivo da amostra.');
  details['Formato']=sample.mime!;
  if(v.caption)details['Legenda']=v.caption;
 }else if(draft.id==='JRC-015'){
  if(!AiModelPolicySchema.shape.name.safeParse(draft.values.model).success)return invalid('Use um nome de modelo fixo.');
  if(v.reuse==='Sim'&&v.enabled!=='Sim')return pause('Ative o direcionamento para testar o último condicional.');
  if(v.enabled==='Sim'&&sample.intent!==sample.allowedIntent)return pause('Intenção desconhecida. Peça esclarecimento antes de continuar.');
  return success('Texto fictício validado.',{[plan.target]:sample.answer!});
 }else if(draft.id==='JRC-017'){
  if(sample.collection!==v.collection||sample.access!=='Ativo')return invalid('A coleção não está autorizada ao concluir. Retorno descartado.');
  if(v.operation==='Indexar'&&!validFile(v.file!))return invalid('Confira o nome do arquivo fictício.');
  return success('Acesso válido no teste.',{[plan.target]:v.operation==='Indexar'?'Indexação simulada':sample.answer!});
 }else if(draft.id==='JRC-018'){
  if(sample.session!==v.session)return invalid('A sessão da resposta pertence a outro atendimento.');
  if(sample.action!=='Responder')return invalid('Apenas a resposta textual é permitida.');
  return success('Resposta vinculada à sessão de teste.',{[plan.target]:sample.answer!});
 }else if(draft.id==='JRC-019'){
  if(!parseInputCapture('phone',v.destination!).valid||
    (!/^[a-z][a-z0-9]{0,10}$/i.test(v.from!)&&!parseInputCapture('phone',v.from!).valid))
   return invalid('Confira o telefone de destino e o remetente do SMS.');
  details['Mensagem']=v.body!;
 }else if(draft.id==='JRC-020'){
  const recipients=[v.destination!,v.cc,v.from].filter(Boolean) as string[];
  if(recipients.some(list=>/[\r\n]/.test(list)||list.split(/[;,]/).some(mail=>!parseInputCapture('email',mail).valid))||
    (v.from&&/[;,]/.test(v.from))||/[\r\n]/.test(v.subject!))return invalid('Confira os endereços de e-mail e o assunto.');
  if(v.file&&!validFile(v.file))return invalid('Use uma referência simples de anexo fictício.');
  details['Assunto']=v.subject!;
  details[v.format??'Texto simples']=v.body!;
  if(v.file)details['Anexo']=v.file;
 }else if(draft.id==='JRC-022'||draft.id==='JRC-026'){
  if(sample.scope!=='Empresa atual'||sample.source!==v.source||sample.contact!==v.contact)
   return invalid('Empresa, identificador ou contato divergente. Nenhuma sessão será retomada.');
  if(v.beforeTransfer)details['Pré-transferência']=v.beforeTransfer;
  details[plan.target]=v.contact!;
  return success(v.resume==='Sim'?'Retomada autorizada no teste.':'Identidade confirmada no teste.',details);
 }else if(draft.id==='JRC-023'){
  if(!labPage(v.page!,'portal'))return invalid('Página fora da origem HTTPS permitida para o teste.');
  if(sample.navigation==='Fechar'&&v.showClose==='Não')return invalid('A janela não oferece o botão de fechar.');
  if(v.linkMessage)details['Mensagem']=v.linkMessage;
  details[plan.target]=sample.navigation!;
  return success('Navegação simulada sem carregar a página.',details);
 }else if(draft.id==='JRC-025'){
  if(!/^[1-9]\d*$/.test(v.timeout!)||!Number.isSafeInteger(Number(v.timeout)))return invalid('Use um prazo inteiro positivo.');
  if(sample.session!==v.session)return pause('A sessão do recibo não corresponde à transferência. Confira o vínculo.');
  if(sample.receipt==='Aceite recebido')return pause('Aguardando retorno do atendimento externo. O bot permanece em pausa.');
  details['Integração']=v.service!;
  details['Fila']=v.queue!;
  if(v.summary)details['Resumo']=v.summary;
 }else if(draft.id==='JRC-030'){
  if(v.channel!==sample.channel||(v.template&&v.template!==sample.template))return invalid('Canal ou modelo incompatível com a amostra.');
  if(v.body)details['Mensagem']=v.body;
  if(v.template)details['Modelo']=v.template;
 }else if(draft.id==='JRC-032')return trialBot(draft,v,sample);
 else return pause('Não há ensaio local para esta função.');
 if(sample.receipt==='Sem confirmação')return pause('Entrega incerta. É preciso conciliar antes de repetir.');
 if(sample.receipt==='Recusado')return invalid('Operação recusada no teste.');
 details[plan.target]=sample.receipt!;
 return success('Recibo fictício aceito.',details);
}
