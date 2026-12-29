import {DataFieldPathSchema,DataJsonSchema,DataVariableKeySchema} from '@jrc/contracts';
import {blankBlockDraft,getDraftDefinition,readBlockDraft,type DraftConfig,type DraftOptions} from './block-draft.js';

type Mode='read'|'write'|'local'|'deferred';
export type ConnectorPlan={
 id:string;operation:string;family:string;mode:Mode;errors:string[];
 body:Record<string,unknown>;target:string;mappings:Array<{path:string;target:string}>;
};
type Action={operation:string;mode:Mode;required:string[];oneOf:string[]};
function action(mode:Mode,operation:string,required:string[],oneOf:string[]=[]):Action{
 return {operation,mode,required,oneOf};
}

// This is the Broker → adapter contract, not a provider request. Only the
// adapter can resolve an approved service, organization and credential.
// 'write' includes actions that may incur charges, notify or change a record.
const actions:Record<string,Action>={
 'JRC-003':action('write','ai.intent.classify',['question','policy']),
 'JRC-005':action('local','flow.carousel',['header']),
 'JRC-006':action('local','flow.survey',['question','scale']),
 'JRC-008':action('local','flow.card',['title']),
 'JRC-009':action('write','media.send',['mediaType','file']),
 'JRC-015':action('write','ai.generate',['model','prompt','body']),
 'JRC-017':action('read','ai.files.search',['collection','operation','question']),
 'JRC-018':action('write','ai.assistant.reply',['assistant','session','body']),
 'JRC-019':action('write','sms.send',['from','destination','body']),
 'JRC-020':action('write','email.send',['destination','subject','body']),
 'JRC-022':action('read','webchat.contact.lookup',['source','contact']),
 'JRC-023':action('write','webview.open',['title','page','action']),
 'JRC-025':action('deferred','handoff.external',['service','queue','session','timeout']),
 'JRC-026':action('read','whatsapp.contact.lookup',['source','contact']),
 'JRC-030':action('write','messaging.custom.send',['channel'],['template','body']),
 'JRC-032':action('deferred','handoff.bot',['bot','entry']),

 'JRC-036':action('write','vtex.cart.add',['cart','sku','seller','quantity']),
 'JRC-037':action('write','vtex.cart.remove',['cart','item']),
 'JRC-038':action('read','vtex.category.list',['depth']),
 'JRC-039':action('write','vtex.cart.update',['cart','item','quantity']),
 'JRC-040':action('read','vtex.cart.items',['cart']),
 'JRC-041':action('read','vtex.catalog.list',[],['category','query']),
 'JRC-042':action('write','vtex.cart.checkout',['cart','customer','address','shipping']),
 'JRC-043':action('read','vtex.product.search',[],['sku','product','query']),

 'JRC-044':action('write','zendesk.ticket.create',['requester','subject','description']),
 'JRC-045':action('read','zendesk.ticket.list',[],['requester','query','status']),
 'JRC-046':action('read','zendesk.ticket.get',['ticket']),
 'JRC-047':action('read','zendesk.comment.list',['ticket']),
 'JRC-048':action('write','zendesk.comment.create',['ticket','comment','visibility']),
 'JRC-049':action('write','zendesk.attachment.add',['ticket','file']),
 'JRC-050':action('write','zendesk.ticket.close',['ticket','resolution','status']),

 'JRC-051':action('write','jira.ticket.create',['project','issueType','subject','description']),
 'JRC-052':action('read','jira.project.list',[],['query','page']),
 'JRC-053':action('read','jira.issue_type.list',['project']),
 'JRC-054':action('read','jira.status.list',['project','issueType']),
 'JRC-055':action('read','jira.ticket.list',['project']),
 'JRC-056':action('read','jira.ticket.get',['ticket']),
 'JRC-057':action('read','jira.priority.list',['project']),
 'JRC-058':action('read','jira.comment.list',['ticket']),
 'JRC-059':action('write','jira.comment.create',['ticket','comment','visibility']),
 'JRC-060':action('write','jira.attachment.add',['ticket','file']),
 'JRC-061':action('write','jira.ticket.close',['ticket','transition','resolution']),

 'JRC-062':action('local','rdstation.lead.prepare',['prompt','format']),
 'JRC-063':action('write','rdstation.lead.create',['name','event','consent'],['email','lead']),

 'JRC-064':action('write','glpi.ticket.create',['entity','requester','subject','description']),
 'JRC-065':action('read','glpi.ticket.list',['entity'],['requester','status','query']),
 'JRC-066':action('read','glpi.ticket.get',['entity','ticket']),
 'JRC-067':action('read','glpi.comment.list',['entity','ticket']),
 'JRC-068':action('write','glpi.comment.create',['entity','ticket','comment','visibility']),
 'JRC-069':action('write','glpi.attachment.add',['entity','ticket','file']),
 'JRC-070':action('read','glpi.group.list',['entity']),
 'JRC-071':action('write','glpi.ticket.close',['entity','ticket','resolution','status']),

 'JRC-072':action('write','topdesk.ticket.create',['branch','requester','subject','description','category']),
 'JRC-073':action('read','topdesk.ticket.get',['ticket']),
 'JRC-074':action('read','topdesk.ticket.list',['branch'],['requester','status','query']),
 'JRC-075':action('read','topdesk.category.list',[],['category','query']),
 'JRC-076':action('read','topdesk.group.list',['branch']),
 'JRC-077':action('write','topdesk.request.add',['ticket','requester','request']),
 'JRC-078':action('write','topdesk.attachment.add',['ticket','file','visibility']),
 'JRC-079':action('read','topdesk.interaction.list',['ticket']),
 'JRC-080':action('read','topdesk.attachment.list',['ticket']),
 'JRC-081':action('write','topdesk.ticket.update_status',['ticket','status']),
 'JRC-082':action('read','topdesk.requester.validate',['branch'],['email','requester']),
};
const indexFile=action('write','ai.files.index',['collection','operation','file']);
const reserved=/^(?:prototype|constructor|__proto__|authorization|headers?|host|url|baseurl|endpoint|method|webhook|webhookurl|tenant(?:id)?|org(?:anization)?(?:id)?|account(?:id)?|scope|operation|family|mode|blockid|schemaversion|inputs|options|extra|target|mappings|variables|integrationid|credential(?:id)?|nodeid|callback|redirect|accesskey|cookie|auth|credentials|workspaceid)$/i;
const sensitive=/(?:access.?token|token|api.?key|secret|password|senha|authorization|private.?key|connection.?string|credential|credencial)/i;
const reservedTarget=/^(?:message|contact|destino)$/i;
function safeName(name:string){
 return !sensitive.test(name)&&name.split('.').every(part=>
  !Object.hasOwn(Object.prototype,part)&&!reserved.test(part.replace(/[_-]/g,'')));
}
function safeTarget(name:string){
 return DataVariableKeySchema.safeParse(name).success&&safeName(name)&&!reservedTarget.test(name);
}
function safeText(text:string){
 // Use only the runtime's double-brace references. Whole-field references
 // retain their value type at dispatch. No interpolation in keys or routes.
 if(/(?:[a-z][\w+.-]*:)?\/\/|[\u0000-\u0008\u000b\u000c\u000e-\u001f]|\$\$|(?:password|senha|secret|authorization|token|api.?key|credential|credencial)["']?\s*[:=]/iu.test(text))return false;
 let valid=true;
 const literal=text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g,(_,key:string)=>{
  if(!DataVariableKeySchema.safeParse(key.trim()).success||!safeName(key.trim()))valid=false;
  return '';
 });
 return valid&&!/[{}]/.test(literal);
}
const numeric=new Set(['quantity','item','page','size','depth','timeout']);
function isNumberField(id:string,key:string){return numeric.has(key)&&!(id==='JRC-023'&&key==='page')}

function collectOptions(config:DraftConfig,errors:string[],singleUrlPreview:boolean){
 const {groups}=config;
 const kind=config.id==='JRC-003'?'intents':config.id==='JRC-005'?'cards':config.id==='JRC-008'?'buttons':null;
 if(!kind)return;
 const rows=groups[kind]??[];
 if(kind==='buttons'&&singleUrlPreview){
  if(rows.length!==1)errors.push('Configure um botão de URL.');
 }else if(rows.length<2)errors.push('Adicione pelo menos duas opções.');
 const seen=new Set<string>(),buttonValues=new Set<string>();
 const options=rows.map(({values},i)=>{
  const name=(kind==='cards'?values.title:values.name)?.trim()??'';
  const canonical=name.toLowerCase().normalize('NFC');
  if(!name||name.length>120||/[{}]/.test(name)||seen.has(canonical))errors.push('Use opções distintas com nome fixo de até 120 caracteres.');
  seen.add(canonical);
  if(kind==='intents'&&!values.examples?.trim())errors.push('Inclua frases de exemplo para cada intenção.');
  if(kind==='buttons'&&values.value?.trim())buttonValues.add(values.value.trim());
  if(Object.values(values).some(v=>!safeText(v)))errors.push('Revise as referências das opções.');
  return {key:'intent_'+(i+1),name,examples:values.examples?.trim()??''};
 });
 if(buttonValues.size&&buttonValues.size!==rows.length)errors.push('Defina um valor único para cada botão ou deixe todos em branco.');
 return kind==='intents'?options:undefined;
}
// Only these draft options have an adapter representation. Never silently
// omit presentation fields that need a menu, a message or a separate route.
const vtexOptions:Record<string,string[]>={
 'JRC-036':['product'],'JRC-037':['product'],'JRC-040':['product'],
 'JRC-041':['details'],'JRC-042':['checkout','total'],'JRC-043':['details'],
};
export function planConnector(data:Record<string,unknown>):ConnectorPlan|null {
 return buildPlan(data,false);
}

// Single-URL cards have no text-menu equivalent. Only the local preview may
// accept one option. Never return a request body from this validation path.
export function validateLocalTrial(data:Record<string,unknown>,singleUrl:boolean){
 const plan=buildPlan(data,singleUrl);
 return plan?{errors:plan.errors,target:plan.target}:null;
}

function buildPlan(data:Record<string,unknown>,singleUrlPreview:boolean):ConnectorPlan|null {
 // Check shape before reading values or constructing dynamic keys.
 if(!data||!DataJsonSchema.safeParse(data).success||Object.keys(data).some(k=>
  !['sourceType','trial','blockDraftV1','draftOptionsV1'].includes(k)))return null;
 const config=readBlockDraft(data);
 if(!config||typeof data.trial!=='object'||!data.trial||Object.keys(data.trial).length!==1)return null;
 const {id,values,groups}=config;
 const settings=(data.draftOptionsV1 as DraftOptions|undefined)?.values;
 if(settings&&(!Object.keys(settings).length||Object.keys(settings).some(k=>!vtexOptions[id]?.includes(k))))return null;
 const spec=getDraftDefinition(id);
 if(!spec||!Object.hasOwn(actions,id))return null;
 const {operation,mode,required,oneOf}=id==='JRC-017'&&values.operation==='Indexar'?indexFile:actions[id]!;
 const family=operation.split('.')[0]!;
 const errors:string[]=[];
 const inputs:Record<string,string|number|boolean>={};
 const target=values.variable??'';
 const mappings:ConnectorPlan['mappings']=[];
 const fields=new Set(spec.fields.map(f=>f.key.toLowerCase()));
 const label=(k:string)=>spec.fields.find(f=>f.key===k)?.label??k;
 if(!safeTarget(target))errors.push('Defina uma variável de saída própria do bloco.');
 for(const k of required)if(!values[k]?.trim())errors.push('Preencha o campo “'+label(k)+'”.');
 if(oneOf.length&&!oneOf.some(k=>values[k]?.trim()))errors.push('Preencha pelo menos um destes campos — '+oneOf.map(label).join(', ')+'.');
 for(const f of spec.fields){
  const k=f.key,v=values[k]?.trim();
  if(!v||f.kind==='variable'||(id==='JRC-017'&&k==='operation'))continue;
  if(!safeText(v))errors.push('Revise as referências em “'+f.label+'”. Use nomes de variáveis ou valores sem endereços e credenciais.');
  if(isNumberField(id,k)&&!/^\{\{[^{}]+\}\}$/.test(v)){
   const min=k==='item'?0:1;
   if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min)errors.push('Informe um número inteiro a partir de '+min+' em “'+f.label+'”.');
   else inputs[k]=Number(v);
  }else inputs[k]=v;
 }
 if(settings?.product!==undefined){
  const product=settings.product.trim();
  if(!product||!safeText(product))errors.push('Informe um identificador de produto ou uma referência válida.');
  fields.add('product');
  inputs.product=product;
 }
 if(settings?.details!==undefined){
  if(!['Sim','Não'].includes(settings.details))errors.push('Escolha se deseja incluir os detalhes do produto.');
  fields.add('details');
  inputs.details=settings.details==='Sim';
 }
 const extra:Record<string,string>={};
 for(const {values:{key='',value=''}} of groups.inputs??[]){
  const norm=key.toLowerCase();
  if(!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key)||!safeName(key)||/(?:url|uri|host|endpoint|webhook)$/i.test(key)
    ||fields.has(norm)||!value.trim()||!safeText(value)){
   errors.push('Revise o nome e o valor dos campos adicionais. Evite campos reservados ou repetidos.');
  }else{fields.add(norm);extra[key]=value.trim()}
 }
 const targets=new Set([target]),paths=new Set<string>();
 const outputs=(groups.outputs??[]).map(row=>row.values);
 for(const key of ['checkout','total']){
  const name=settings?.[key];
  if(name!==undefined)outputs.push({path:'data.'+key,target:name});
 }
 if(outputs.length>20)errors.push('Use até 20 mapeamentos, incluindo as variáveis de checkout e total.');
 for(const {path='',target:name=''} of outputs){
  if(!DataFieldPathSchema.safeParse(path).success||!safeName(path)||paths.has(path)||!safeTarget(name)||targets.has(name)){
   errors.push('Use caminhos da resposta e variáveis de saída válidos e distintos.');
  }else{paths.add(path);targets.add(name);mappings.push({path,target:name})}
 }
 const options=collectOptions(config,errors,singleUrlPreview);
 const body={schemaVersion:1,blockId:id,operation,inputs,...(Object.keys(extra).length?{extra}:{}),...(options?{options}:{})};
 if(new TextEncoder().encode(JSON.stringify(body)).byteLength>32768)errors.push('Reduza os campos para até 32 KiB em UTF-8.');
 return {id,operation,family,mode,errors:[...new Set(errors)],target,mappings,body:!errors.length&&(mode==='read'||mode==='write')?body:{}};
}

// Resolve only against the same immutable draft revision used to plan the
// request. The external service never receives the port or graph node ID.
export function connectorIntentPort(data:Record<string,unknown>,key:string):string|null{
 const plan=planConnector(data);
 if(!plan||plan.id!=='JRC-003'||plan.errors.length||!/^intent_[1-9]\d?$/.test(key))return null;
 const row=readBlockDraft(data)?.groups.intents?.[Number(key.slice(7))-1];
 return row?'draft-'+row.id:null;
}

// For offline contract checks only. Never populate the editor from this.
export function connectorExample(id:string):Record<string,unknown>{
 const data=blankBlockDraft(id),config=readBlockDraft(data)!;
 const spec=getDraftDefinition(id)!;
 const {required,oneOf}=actions[id]!;
 config.values.variable='resultado';
 for(const key of [...required,...oneOf.slice(0,1)]){
  const f=spec.fields.find(f=>f.key===key)!;
  config.values[key]=f.choices?.[0]??(isNumberField(id,key)?'1':'LAB');
 }
 if(id==='JRC-003')config.groups.intents=['A','B'].map(c=>({id:'lab-'+c,values:{name:'LAB '+c,examples:'EXEMPLO '+c}}));
 if(id==='JRC-005')config.groups.cards=['A','B'].map(c=>({id:'lab-'+c,values:{title:'LAB '+c}}));
 if(id==='JRC-008')config.groups.buttons=['A','B'].map(c=>({id:'lab-'+c,values:{name:'LAB '+c}}));
 return data;
}
