import { AutomationGraphV1Schema, getNodeDefinition, type FlowGraph } from '@jrc/contracts';

export function blankBot(): FlowGraph {
  return {nodes:[{id:'start',type:'start',label:'Início',position:{x:80,y:80},data:{}}],edges:[]};
}

function isRecord(value:unknown): value is Record<string,unknown> {
  return typeof value==='object' && value!==null && !Array.isArray(value);
}

// Preserve existing converters. Only wrap a standalone Broker graph, never a workflow or R2 export.
export function prepareBotJson(content:string):string {
  let doc:unknown;
  try {doc=JSON.parse(content.replace(/^\uFEFF/,''));}
  catch {throw new Error('JSON inválido. Selecione o arquivo completo.');}
  if(!isRecord(doc)||'groups' in doc||'connections' in doc)return content;
  const wrapped=doc.format==='jrc-broker-flows/1'&&isRecord(doc.flow)?doc.flow:null;
  if(('format' in doc&&!wrapped)||wrapped?.engine==='workflow'||'workflow' in doc)return content;
  const input=wrapped?.graph??doc.graph??doc;
  if(!isRecord(input)||!('nodes' in input||'edges' in input))return content;
  const parsed=AutomationGraphV1Schema.safeParse(input);
  if(!parsed.success)throw new Error('Confira o formato dos blocos e conexões. Remova credenciais e use até 150 blocos e 300 conexões por diagrama.');
  const graph=parsed.data;
  const ids=new Set(graph.nodes.map(node=>node.id));
  if(ids.size!==graph.nodes.length||new Set(graph.edges.map(edge=>edge.id)).size!==graph.edges.length)
    throw new Error('Use identificadores únicos para os blocos e para as conexões.');
  if(graph.nodes.filter(node=>node.type==='start').length!==1)throw new Error('Inclua exatamente um início (start).');
  for(const [index,node] of graph.nodes.entries()){
    // Keep review placeholders from a previous export. They still block publication.
    if(node.type!=='unsupported'&&!getNodeDefinition(node.type,1))
      throw new Error('Tipo desconhecido no bloco '+(index+1)+'. Confira o campo type no exemplo JSON.');
  }
  if(graph.edges.some(edge=>!ids.has(edge.source)||!ids.has(edge.target)))
    throw new Error('Uma conexão aponta para um bloco ausente. Confira source e target.');
  if(wrapped)return content;
  const name=typeof doc.name==='string'&&doc.name.trim()?doc.name.trim().slice(0,120):'Bot importado';
  return JSON.stringify({format:'jrc-broker-flows/1',flow:{name,graph}});
}
