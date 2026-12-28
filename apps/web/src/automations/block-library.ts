import {getNodeDefinition} from '@jrc/contracts';
import {references} from './ligo-palette.js';
import {getDraftDefinition} from './block-draft.js';

export function normalizeBlockSearch(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLocaleLowerCase("pt-BR");
}
// Only offer empty native blocks. No copying settings or enabling integrations.
export const native: Readonly<Record<string, string>> = {
  "JRC-001": "message",
  "JRC-002": "menu",
  "JRC-004": "input",
  "JRC-007": "delay",
  "JRC-011": "media",
  "JRC-012": "media",
  "JRC-013": "media",
  "JRC-014": "media",
  "JRC-031": "redirect",
  "JRC-035": "annotation",
  "JRC-016": "ai-generate",
  "JRC-027": "http",
  "JRC-021": "handoff",
  "JRC-028": "http",
  "JRC-029": "variable",
  "JRC-033": "subflow",
  "JRC-034": "condition",
};

export type CatalogBlock = {type:string;label:string;description:string;category?:string;version?:number;availability?:string};
export type LibraryBlock = {
  id:string; name:string; category:string; type?:string|undefined;
  hint:string; aliases:string; preview?:boolean; draft?:boolean;
};

const variants:Record<string,string> = {
  ...native, 'JRC-010':'input',
};
const help:Record<string,string>={
  'JRC-001':'Escreva a mensagem. Use {{variavel}} para incluir informações da conversa.',
  'JRC-002':'Defina as opções e ligue uma saída para cada resposta.',
  'JRC-004':'Defina a pergunta, o tipo de resposta e a variável. Use Adicionar pergunta para coletar mais campos.',
  'JRC-006':'Requer pesquisa cadastrada. Para uma nota local, use Avaliação de 1 a 5 em Mais blocos JRC.',
  'JRC-007':'Informe a duração em segundos e conecte a próxima ação.',
  'JRC-010':'Receba um arquivo ou uma imagem e guarde a referência na conversa.',
  'JRC-015':'Requer regras de intenção da empresa. Para gerar texto, use IA: gerar em Mais blocos JRC.',
  'JRC-016':'Geração de texto pelo modelo configurado na empresa. Requer uma credencial compatível.',
  'JRC-021':'Configure o destino do atendimento humano.',
  'JRC-024':'Prévia no Playground. A publicação depende de homologação Meta.',
  'JRC-027':'Configure o endereço HTTPS autorizado, o método e o tratamento da resposta.',
  'JRC-028':'Escolha GET, POST, PUT ou PATCH. Configure os dados, a credencial e as saídas.',
  'JRC-029':'Transforme dados e salve o resultado em uma variável com o editor de scripts do Flow.',
  'JRC-031':'Selecione o destino pelo nome no painel. A ligação fica oculta no mapa.',
  'JRC-035':'Escreva um lembrete visual. Ele não envia mensagens ao cliente.',
  'JRC-033':'Selecione o subfluxo de destino e a versão publicada.',
  'JRC-034':'Compare uma variável e ligue as saídas Sim e Não.',
};
const aliases:Record<string,string> = {
  http:'webhook https api v2 apiv2 payload json post get patch put integração n8n requisição consulta', condition:'condição regra se então', variable:'variável variáveis transformar', handoff:'transferir transferência atendente atendimento fila suporte',
  input:'pergunta resposta capturar salvar', message:'mensagem enviar texto saudação', subflow:'subfluxo subgrupo', switch:'decidir',
  delay:'esperar pausa aguardar',schedule:'horário expediente calendário',end:'finalizar terminar',media:'arquivo anexo',
};
export function available(item:CatalogBlock) {
  return (item.version??1)===1 && (!item.availability||item.availability==='AVAILABLE')
    && getNodeDefinition(item.type,1)?.availability==='AVAILABLE';
}

export function libraryBlocks(catalog:readonly CatalogBlock[],canPreview:boolean):LibraryBlock[] {
  const allowed=catalog.filter(available);
  const rows:LibraryBlock[]=references.filter(r=>r[1]==='Chatbot').map(([id,,category,name])=>{
    const draft=getDraftDefinition(id);
    if(draft)return {id,name,category,type:'unsupported',draft:true,
      aliases:draft.fields.map(f=>f.label).join(' '),
      hint:'Configure '+name+' em rascunho. A execução e a publicação continuam bloqueadas.'};
    const preview=id==='JRC-024'&&canPreview;
    const item=allowed.find(c=>c.type===variants[id]);
    const type=preview?'whatsapp-flow':item?.type;
    return {id,name,category,type,preview,
      aliases:type?[aliases[type],getNodeDefinition(type,1)?.label,type].join(' '):'',
      hint:type?(help[id]??(type==='media'?'Selecione uma caixa e o arquivo de mídia autorizado.':name)):
        variants[id]?'Indisponível no catálogo atual.':help[id]??'Somente consulta. Este bloco ainda não tem execução no Flow.'};
  });
  // Only metadata from the Broker contract is used as a label. Never suggest an existing bot or node.
  const represented=new Set(rows.map(r=>r.type));
  for(const item of allowed){
    if(represented.has(item.type)&&!['variable','media','ai-generate'].includes(item.type))continue;
    const definition=getNodeDefinition(item.type,1)!;
    rows.push({id:'native-'+item.type,name:definition.label,type:item.type,category:'MAIS BLOCOS JRC',
      aliases:[item.type,aliases[item.type]].join(' '),hint:definition.description});
    represented.add(item.type);
  }
  if(allowed.some(item=>item.type==='menu'))rows.push({
    id:'native-rating',name:'Avaliação de 1 a 5',type:'menu',category:'MAIS BLOCOS JRC',
    aliases:'nota pesquisa local',hint:'Menu de avaliação local. Configure os cinco destinos.',
  });
  return rows;
}

export const voiceBlocks:LibraryBlock[]=references.filter(item=>item[1]==='URA').map(([id,,category,name])=>({
  id,category,name,type:'unsupported',draft:true,aliases:'',hint:'Projeto de voz em rascunho. Sem execução de telefonia.',
}));

// A single authoring entry for each common operation. Resolve against the
// organization's catalog so a shortcut never grants access to a missing type.
const basicChat = [
  'JRC-001','JRC-002','JRC-004','JRC-007',
  'JRC-027','JRC-029','JRC-034','JRC-031','JRC-033',
  'JRC-021','native-media','native-schedule','native-end',
];
const basicVoice = [
  'JRC-083','JRC-084','JRC-085','JRC-086','JRC-088','JRC-089',
  'JRC-090','JRC-091','JRC-100','JRC-110','JRC-112','JRC-129',
];
export function basicBlocks(rows:LibraryBlock[],voice:boolean) {
  const index=new Map(rows.filter(r=>r.type).map(r=>[r.id,r]));
  return (voice?basicVoice:basicChat).flatMap(id=>{
    const row=index.get(id);
    return row?[row]:[];
  });
}

export function matchesBlock(block:LibraryBlock,term:string) {
  if(!term)return true;
  if(block.id.startsWith('native-')&&term.length<3)return normalizeBlockSearch(block.name).startsWith(term);
  if(/^jrc\s*[- ]?\d+$/.test(term))return block.id.toLowerCase().replace('-','')===term.replace(/[ -]/g,'');
  const primary=[block.name,block.id,block.category];
  if(block.category==='RECONHECIMENTO DE DTMF')primary.push('teclas teclado dígitos');
  if(/ticket|chamado/i.test(block.name))primary.push('ticket chamado');
  if(term.length>=3)primary.push(block.aliases);
  const index=normalizeBlockSearch(primary.join(' '));
  return term.split(/\s+/).every(word=>index.includes(word));
}
