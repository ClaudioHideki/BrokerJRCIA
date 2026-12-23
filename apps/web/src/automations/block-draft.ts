import {references} from './ligo-palette.js';

// Authoring only. New service blocks have no capability, credential, request
// or executable fallback. IDs live on the node and never refer to a preset.
type Values=Record<string,string>;
type Row={id:string;values:Values};
export type DraftConfig={id:string;values:Values;groups:Record<string,Row[]>};
export type DraftField={
 key:string;
 label:string;
 kind:'text'|'long'|'variable'|'choice'|'path';
 choices?:readonly string[];
};
export type DraftGroup={
 key:string;
 label:string;
 singular:string;
 fields:DraftField[];
 route?:string;
};
type Definition={fields:DraftField[];groups:DraftGroup[]};
const field=(key:string,label:string,kind:DraftField['kind']='text'):DraftField=>({key,label,kind});
const choice=(key:string,label:string,...choices:string[]):DraftField=>({key,label,kind:'choice',choices});
const variable=(label='Salvar resultado em')=>field('variable',label,'variable');
const group=(key:string,label:string,singular:string,fields:DraftField[]):DraftGroup=>({key,label,singular,fields});
const outputs=group('outputs','Extrair dados da resposta','mapeamento',[
 field('path','Campo de resposta','path'),field('target','Variável de destino','variable')
]);
const inputs=group('inputs','Campos adicionais','campo',[
 field('key','Nome do campo','path'),field('value','Valor')
]);
const cards={...group('cards','Cartões','cartão',[
 field('title','Título do cartão'),field('body','Descrição','long'),field('media','Referência da imagem'),field('action','Texto do botão')
]),route:'title'};
const intents={...group('intents','Intenções','intenção',[
 field('name','Nome da intenção'),field('examples','Frases de exemplo','long')
]),route:'name'};
const bind=(fields:DraftField[],groups:DraftGroup[]=[]):Definition=>({fields,groups});
const action=(...fields:DraftField[])=>bind([...fields,variable()],[inputs,outputs]);
const message=field('body','Mensagem','long');
const destination=field('destination','Destinatário');
const session=field('session','Identificador da sessão');
const file=field('file','Referência do arquivo');
const format=choice('format','Formato da resposta','text','email','phone','cpf','cnpj');
const category=field('category','Categoria');
const cart=field('cart','Identificador do carrinho');
const seller=field('seller','Vendedor');
const sku=field('sku','SKU do produto');
const quantity=field('quantity','Quantidade');
const item=field('item','Posição do item');
const page=field('page','Página');
const size=field('size','Itens por página');
const query=field('query','Filtro de busca');
const status=field('status','Status');
const requester=field('requester','Solicitante');
const description=field('description','Descrição','long');
const subject=field('subject','Assunto');
const ticket=field('ticket','Identificador do ticket');
const comment=field('comment','Comentário','long');
const priority=field('priority','Prioridade');
const visibility=choice('visibility','Visibilidade','Pública','Interna');
const resolution=field('resolution','Resolução','long');
const project=field('project','Projeto');
const issue=field('ticket','Chave do ticket');
const issueType=field('issueType','Tipo de ticket');
const entity=field('entity','Entidade');
const team=field('team','Grupo responsável');
const branch=field('branch','Filial');
const email=field('email','E-mail');
const lead=field('lead','Identificador do contato');
const identifier=(label:string)=>action(field('source',label),field('contact','Contato da conversa'));
const defs:Record<string,Definition>={
 'JRC-003':bind([field('question','Pergunta','long'),field('policy','Critério de classificação','long'),variable('Salvar intenção em')],[intents]),
 'JRC-005':bind([field('header','Introdução'),variable('Salvar cartão escolhido em')],[cards]),
 'JRC-006':action(field('survey','Pesquisa'),field('question','Pergunta','long'),choice('scale','Escala','Sim ou não','1 a 5','0 a 10','Texto livre')),
 'JRC-008':bind([field('title','Título do cartão'),description,field('media','Referência da imagem'),variable('Salvar botão escolhido em')],
   [{...group('buttons','Botões','botão',[field('name','Texto do botão'),field('value','Valor')]),route:'name'}]),
 'JRC-009':action(choice('mediaType','Tipo de mídia','Imagem','Vídeo','Áudio','Documento'),file,field('caption','Legenda')),
 'JRC-015':action(field('model','Nome do modelo'),field('prompt','Instruções','long'),message,field('context','Contexto da conversa','long')),
 'JRC-017':action(field('collection','Coleção de arquivos'),file,choice('operation','Operação','Consultar','Indexar'),field('question','Pergunta','long')),
 'JRC-018':action(field('assistant','Nome do assistente'),session,message,field('context','Contexto inicial','long')),
 'JRC-019':action(field('from','Remetente'),destination,message),
 'JRC-020':action(destination,field('cc','Com cópia para'),subject,field('body','Corpo do e-mail','long'),file),
 'JRC-022':identifier('Identificador do Webchat'),
 'JRC-023':action(field('title','Título da janela'),field('page','Endereço da página'),field('action','Texto do botão')),
 'JRC-025':action(field('service','Nome da integração de destino'),field('queue','Fila de destino'),session,field('summary','Resumo do atendimento','long'),field('timeout','Tempo limite em segundos')),
 'JRC-026':identifier('Identificador do WhatsApp'),
 'JRC-030':action(field('channel','Canal'),field('template','Modelo de mensagem'),message),
 'JRC-032':action(field('bot','Bot de destino'),field('entry','Ponto de entrada'),field('summary','Contexto para o próximo bot','long')),
 // VTEX
 'JRC-036':action(cart,sku,seller,quantity),
 'JRC-037':action(cart,item),
 'JRC-038':action(field('parent','Categoria principal'),field('depth','Níveis a consultar')),
 'JRC-039':action(cart,item,quantity,seller),
 'JRC-040':action(cart,query,page,size),
 'JRC-041':action(category,query,page,size),
 'JRC-042':action(cart,field('customer','Cliente'),field('address','Referência do endereço'),field('shipping','Opção de entrega')),
 'JRC-043':action(sku,field('product','Identificador do produto'),query),
 // Zendesk
 'JRC-044':action(requester,subject,description,priority,team),
 'JRC-045':action(requester,status,query,page,size),
 'JRC-046':action(ticket),
 'JRC-047':action(ticket,page,size),
 'JRC-048':action(ticket,comment,visibility),
 'JRC-049':action(ticket,file,comment),
 'JRC-050':action(ticket,resolution,status),
 // Jira
 'JRC-051':action(project,issueType,subject,description,priority),
 'JRC-052':action(query,page,size),
 'JRC-053':action(project),
 'JRC-054':action(project,issueType),
 'JRC-055':action(project,field('jql','Filtro JQL'),page,size),
 'JRC-056':action(issue),
 'JRC-057':action(project,query),
 'JRC-058':action(issue,page,size),
 'JRC-059':action(issue,comment,visibility),
 'JRC-060':action(issue,file),
 'JRC-061':action(issue,field('transition','Transição de encerramento'),resolution),
 // RD Station
 'JRC-062':bind([field('prompt','Pergunta','long'),format,variable('Salvar resposta em'),field('remote','Campo no RD Station')],[inputs]),
 'JRC-063':action(lead,email,field('name','Nome do contato'),field('event','Evento de conversão'),field('consent','Referência de consentimento')),
 // GLPI
 'JRC-064':action(entity,requester,subject,description,category,priority,team),
 'JRC-065':action(entity,requester,status,query,page,size),
 'JRC-066':action(entity,ticket),
 'JRC-067':action(entity,ticket,page,size),
 'JRC-068':action(entity,ticket,comment,visibility),
 'JRC-069':action(entity,ticket,file),
 'JRC-070':action(entity,query,page,size),
 'JRC-071':action(entity,ticket,resolution,status),
 // TOPdesk
 'JRC-072':action(branch,requester,subject,description,category,team),
 'JRC-073':action(ticket),
 'JRC-074':action(requester,status,branch,query,page,size),
 'JRC-075':action(category,query,page,size),
 'JRC-076':action(branch,query,page,size),
 'JRC-077':action(ticket,requester,field('request','Conteúdo do pedido','long')),
 'JRC-078':action(ticket,file,visibility),
 'JRC-079':action(ticket,page,size),
 'JRC-080':action(ticket,page,size),
 'JRC-081':action(ticket,status,comment),
 'JRC-082':action(requester,email,branch),
};
export const getDraftDefinition=(id:string)=>Object.hasOwn(defs,id)?defs[id]:undefined;
export function blankBlockDraft(id:string):Record<string,unknown>{
 if(!getDraftDefinition(id))throw Error('INVALID_DRAFT_BLOCK');
 return {sourceType:'ConfigurableDraft',trial:{op:'blocked'},blockDraftV1:{id,values:{},groups:{}}};
}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const hasSensitiveText=/(?:bearer\s+\S|(?:access.?token|token|api.?key|secret|senha|password|authorization|private.?key|credencial|chave)\s*[:=]\s*\S|\/\/[^/\s]+:[^/\s]+@|-----BEGIN [A-Z ]*PRIVATE KEY|(?:sk|ghp|ghs)[-_][\w-]{16}|eyJ[\w-]{10,}\.[\w-]{8,}\.|[a-z\d_-]{48,})/iu;
export function fieldLimit(f:DraftField){return f.kind==='long'?4096:f.kind==='variable'?64:f.kind==='path'?100:500}
export function draftIssue(f:DraftField,value:string){
 if(!value)return '';
 if(value.length>fieldLimit(f))return 'Reduza o tamanho deste campo.';
 if(hasSensitiveText.test(value))return 'Guarde a autenticação no cadastro de credenciais. Use apenas uma referência neste bloco.';
 if(f.kind==='choice'&&!f.choices?.includes(value))return 'Escolha um valor da lista.';
 if(f.kind==='path'||f.kind==='variable'){
  const valid=f.kind==='variable'?/^[A-Za-z_][A-Za-z0-9_]*$/:/^[A-Za-z_][A-Za-z0-9_.-]*$/;
  if(!valid.test(value)||value.split('.').some(k=>['constructor','__proto__','prototype'].includes(k)))return 'Use um nome simples sem chaves ou espaços.';
  if(/token|api.?key|secret|senha|password|authorization|private.?key|credencial/i.test(value))return 'Use um campo sem dados de autenticação.';
 }
 return '';
}
function validValues(vals:unknown,fields:DraftField[]):vals is Values {
 return record(vals)&&Object.entries(vals).every(([k,v])=>{
  const f=fields.find(field=>field.key===k);
  return f&&typeof v==='string'&&!draftIssue(f,v);
 });
}
export function readBlockDraft(data:Record<string,unknown>):DraftConfig|null {
 const config=data.blockDraftV1;
 if(data.sourceType!=='ConfigurableDraft'||!record(data.trial)||data.trial.op!=='blocked'||!record(config)||typeof config.id!=='string')return null;
 const spec=getDraftDefinition(config.id);
 if(!spec||!validValues(config.values,spec.fields)||!record(config.groups)||Object.keys(config).length!==3)return null;
 const ids=new Set<string>();
 for(const [groupKey,rows] of Object.entries(config.groups)){
  const g=spec.groups.find(g=>g.key===groupKey);
  if(!g||!Array.isArray(rows)||rows.length>20)return null;
  for(const row of rows){
   if(!record(row)||typeof row.id!=='string'||!/^[a-zA-Z0-9-]{1,36}$/.test(row.id)||ids.has(row.id)
     ||Object.keys(row).length!==2||!validValues(row.values,g.fields))return null;
   ids.add(row.id);
  }
 }
 return config as DraftConfig;
}

export function draftFromImport(id:string,source:Record<string,unknown>):Record<string,unknown>{
 const blank=blankBlockDraft(id),f=source.reviewFixture;
 if(id==='JRC-062'&&source.sourceType==='RdStationInput'&&record(f)&&f.kind==='fields'
   &&Array.isArray(f.fields)&&f.fields.length===1&&record(f.fields[0])){
  const {prompt,format,variable}=f.fields[0];
  if(typeof prompt==='string'&&prompt.length<=250&&!/https?:|@|\d{8}|\$\$/i.test(prompt)){
   const data={...blank,blockDraftV1:{id,values:{prompt,format,variable},groups:{}}};
   if(readBlockDraft(data))return data;
  }
 }
 return blank;
}

const titles=new Map<string,string>(references.map(([id,,,title])=>[id,title]));
export function draftBlockName(data:Record<string,unknown>):string{
 const config=readBlockDraft(data);
 return config?titles.get(config.id)??'Rascunho':'Rascunho inválido';
}
function routes(data:Record<string,unknown>){
 const config=readBlockDraft(data);
 if(!config)return [];
 const spec=getDraftDefinition(config.id)!;
 return [{port:'success',name:'Sucesso'},{port:'error',name:'Falha'},...spec.groups.flatMap(g=>{
  const key=g.route;
  return key?(config.groups[g.key]??[]).map((r,i)=>({port:'draft-'+r.id,name:r.values[key]?.trim()||g.label+' · '+(i+1)})):[];
 })];
}
export function draftPorts(data:Record<string,unknown>):string[]{return routes(data).map(r=>r.port)}
export function draftPortLabel(data:Record<string,unknown>,port:string):string{
 return routes(data).find(r=>r.port===port)?.name??'Saída sem configuração';
}
