import {
  AutomationGraphV1Schema, DataVariableKeySchema, getNodeDefinition, validateAutomationGraph,
  type FlowGraph, type FlowNode,
} from '@jrc/contracts';
import {draftPorts, readBlockDraft, type DraftConfig} from './block-draft.js';

export type LocalDraftPlan = {label:string; warnings:string[]; next:FlowGraph|null};
const labels = new Map([
  ['JRC-005','Transformar carrossel em menu de texto'],
  ['JRC-006','Transformar pesquisa em pergunta local'],
  ['JRC-008','Transformar cartão em menu de texto'],
  ['JRC-062','Coletar resposta no Flow sem enviar ao RD Station'],
]);
const credentials = /token|api.?key|secret|senha|password|authorization|private.?key|credencial/i;
class InvalidPlan extends Error {}
function check(ok:unknown, message:string):asserts ok {
  if (!ok) throw new InvalidPlan(message);
}
function variableName(name:string) {
  return DataVariableKeySchema.safeParse(name).success && !credentials.test(name);
}
function prompt(raw:string|undefined) {
  const text = (raw??'').trim().replace(/\{\{\s*([\w.-]+)\s*\}\}|\{([\w.-]+)\}/g,
    (_,a,b)=>variableName(a||b)?'{{'+(a||b)+'}}':'{}');
  check(text,'Preencha a pergunta ou o título do menu.');
  check(text.length<=4096 && !/[{}]|\$\$/.test(text.replace(/\{\{[\w.-]+\}\}/g,'')),
    'Revise o tamanho do texto e use variáveis no formato {{nome}}.');
  return text;
}

type Option = {label:string; target:string; value?:string};
type Edge = FlowGraph['edges'][number];

/** Build replacements off the canvas. Nothing in this plan can send an event. */
function build(graph:FlowGraph, original:FlowNode, draft:DraftConfig, warnings:string[]) {
  const {id,values:v,groups} = draft, variable = v.variable;
  check(variable && variableName(variable) && !['message','contact','destino'].includes(variable),
    'Defina uma variável de saída própria, diferente de message, contact e destino.');
  check(!groups.outputs?.length,'A versão local não consulta serviços. Remova mapeamentos de resposta ou mantenha o rascunho.');
  const allowed = draftPorts(original.data);
  const routes = new Map<string,Edge>();
  for (const e of graph.edges.filter(e=>e.source===original.id)) {
    check(allowed.includes(e.port) && !routes.has(e.port),'Há saídas repetidas ou antigas. Revise as ligações antes de converter.');
    routes.set(e.port,e);
  }
  const failure = routes.get('error')?.target;
  const success = routes.get('success')?.target;
  check(failure,'Conecte Falha ao destino que deve receber as respostas inválidas.');
  const nodes = graph.nodes.slice();
  const edges = graph.edges.filter(e=>e.source!==original.id);
  const nodeIds = new Set(nodes.map(n=>n.id)), edgeIds = new Set(graph.edges.map(e=>e.id));
  const planned = new Set<string>([original.id]);
  // Stable identifiers across previews, including when other drafts were already converted.
  function allocate(taken:Set<string>, prefix:string) {
    let n=1;
    while(taken.has(prefix+n)) n++;
    taken.add(prefix+n);
    return prefix+n;
  }
  function replace(type:string, data:FlowNode['data']) {
    nodes[nodes.indexOf(original)]={...original,type,data};
  }
  function append(type:string,label:string,data:FlowNode['data']) {
    check(nodes.length<150,'A conversão ultrapassaria o limite de 150 blocos.');
    const id=allocate(nodeIds,'local-');
    const x=original.position.x>99600 ? original.position.x-300 : original.position.x+300;
    let y=original.position.y;
    const step=y>50000 ? -220 : 220;
    while(nodes.some(n=>Math.abs(n.position.x-x)<245&&Math.abs(n.position.y-y)<180)) y+=step;
    nodes.push({id,type,label,position:{x,y},data});
    planned.add(id);
    return id;
  }
  function link(source:string,port:string,target:string) {
    edges.push({source,port,target,id:allocate(edgeIds,'local-link-')});
  }
  function capture(text:string, inputType:string, name:string, next:string, maxAttempts=3) {
    replace('input',{inputConfigVersion:2,text,variable:name,inputType,maxAttempts,
      errorMessage:'Resposta inválida. Confira o formato e tente novamente.'});
    link(original.id,'next',next);
    link(original.id,'exhausted',failure!);
  }
  function menu(text:string, options:Option[], storage:'NUMBER'|'LABEL'|'NONE') {
    const items=options.map((o,i)=>({label:o.label,value:String(i+1)}));
    const length=text.length+items.reduce((num,item)=>num+item.label.length+item.value.length+4,0);
    check(length<=4096,'Reduza o texto do menu ou as opções para caber em uma mensagem.');
    replace('menu',{text,options:items,menuConfigVersion:2,choiceStorage:storage,
      ...(storage==='NONE'?{}:{variable}),maxAttempts:3,errorMessage:'Responda com o número de uma opção.'});
    options.forEach((o,i)=>{
      let target=o.target;
      if(o.value!==undefined){
        target=append('variable','Guardar escolha '+(i+1),{variable,value:o.value});
        link(target,'next',o.target);
      }
      link(original.id,'option-'+(i+1),target);
    });
    link(original.id,'exhausted',failure!);
  }
  if(id==='JRC-062'||id==='JRC-006'){
    check(success,'Conecte Sucesso ao próximo bloco.');
    if(id==='JRC-062'){
      check(v.format,'Selecione o formato da resposta.');
      capture(prompt(v.prompt),v.format,variable,success);
      warnings.push('Só a pergunta, o formato e a variável serão usados. Campos externos ficam de fora e nenhum lead será enviado ao RD Station.');
    }else{
      const question=prompt(v.question);
      warnings.push('A resposta fica na conversa. A conversão descarta o vínculo de pesquisa e campos externos.');
      switch(v.scale){
        case 'Texto livre': capture(question,'text',variable,success); break;
        case 'Sim ou não':
          menu(question,['Sim','Não'].map(label=>({label,target:success})),'LABEL');
          warnings.push('O menu aceita 1 ou 2 e grava Sim ou Não.'); break;
        case '1 a 5':
          menu(question,Array.from({length:5},(_,i)=>({label:'Nota '+(i+1),target:success})),'NUMBER'); break;
        case '0 a 10': {
          // Native menus start at 1. Accept 0 directly, without shifting any score by one.
          const taken=JSON.stringify(graph);
          let i=1;
          while(taken.includes('notaLocal'+i)) i++;
          const temp='notaLocal'+i;
          const cases=Array.from({length:11},(_,k)=>({id:'nota'+k,label:'Nota '+k,value:String(k)}));
          const decision=append('switch','Validar nota de 0 a 10',{switchVersion:1,variable:temp,cases});
          const save=append('variable','Guardar nota válida',{variable,value:'{{'+temp+'}}'});
          capture(prompt(question+'\nResponda com um número inteiro de 0 a 10.'),'digits',temp,decision,1);
          for(const c of cases)link(decision,'case-'+c.id,save);
          link(decision,'default',failure);
          link(save,'next',success);
          warnings.push('São criados dois blocos para validar a nota e gravar apenas valores de 0 a 10. A primeira resposta inválida segue para Falha.');
          break;
        }
        default: throw new InvalidPlan('Selecione a escala da pesquisa.');
      }
    }
  }else{
    const carousel = id==='JRC-005';
    const rows=(carousel?groups.cards:groups.buttons)??[];
    check(rows.length>=2,'Adicione pelo menos duas opções ao menu de texto.');
    const storeValues=!carousel&&rows.some(r=>r.values.value?.trim());
    const names=new Set<string>();
    let fallbacks=0;
    const options=rows.map(({id:rowId,values},i):Option=>{
      const name=(carousel?values.title:values.name)?.trim();
      check(name,'Preencha o nome da opção '+(i+1)+'.');
      const key=name.normalize('NFKC').toLocaleLowerCase('pt-BR');
      check(!names.has(key),'Diferencie os títulos das opções repetidas.');
      names.add(key);
      const label=carousel?[name,values.body?.trim(),values.action?.trim()].filter(Boolean).join(' · '):name;
      check(label.length<=120&&!/[{}\r\n]|\$\$/.test(label),'Use uma linha estática de até 120 caracteres em cada opção.');
      const direct=routes.get('draft-'+rowId)?.target;
      if(!direct)fallbacks++;
      const target=direct??success;
      check(target,'Conecte a opção '+(i+1)+' ou use Sucesso como destino padrão.');
      if(storeValues){
        check(values.value?.trim(),'Defina os valores de todos os botões ou deixe todos em branco.');
        return {label,target,value:prompt(values.value)};
      }
      return {label,target};
    });
    check(!success||fallbacks||options.every(o=>o.target===success),
      'Todas as opções já têm destino. Remova a saída Sucesso redundante ou confirme um destino padrão.');
    const text=carousel?prompt(v.header):prompt([prompt(v.title),v.description?.trim()].filter(Boolean).join('\n'));
    menu(text,options,storeValues?'NONE':'NUMBER');
    warnings.push('O menu será apenas textual, sem imagem, carrossel ou botão interativo.');
    warnings.push(storeValues?'Um bloco por botão grava o valor configurado.':'A variável guardará o número da opção.');
    if(fallbacks)warnings.push('As opções sem ligação própria seguirão para Sucesso.');
  }
  if(id!=='JRC-006'||v.scale!=='0 a 10')warnings.push('Após três respostas inválidas a conversa segue para Falha.');
  const result=AutomationGraphV1Schema.safeParse({nodes,edges});
  check(result.success,'A conversão excede os limites ou o formato permitido para o diagrama.');
  for(const n of nodes.filter(n=>planned.has(n.id))){
    const def=getNodeDefinition(n.type,1);
    check(def?.runtimeSupported && def.availability==='AVAILABLE' && def.schema.safeParse(n.data).success,
      'Confira os parâmetros. O motor não aceitou a configuração deste bloco.');
  }
  // Editing a diagram with additional draft blocks must remain possible. Reject
  // errors on this conversion and any new diagnostic anywhere else in the graph.
  const before=new Set(validateAutomationGraph(graph).map(d=>JSON.stringify(d)));
  const issues=validateAutomationGraph(result.data);
  check(!issues.some(d=>!d.nodeId||planned.has(d.nodeId)||!before.has(JSON.stringify(d))),
    'Confira a entrada do bloco, os destinos e as conexões do diagrama.');
  if(issues.length)warnings.push('Outros blocos do diagrama ainda exigem revisão antes da publicação.');
  return result.data;
}

export function planLocalDraft(graph:FlowGraph,nodeId:string):LocalDraftPlan|null {
  const node=graph.nodes.find(n=>n.id===nodeId);
  if(!node||node.type!=='unsupported'||node.data.sourceType!=='ConfigurableDraft')return null;
  const raw=node.data.blockDraftV1 as Partial<DraftConfig>|null;
  const label=raw?.id&&labels.get(raw.id);
  if(!label)return null;
  const warnings:string[]=[];
  try{
    const draft=readBlockDraft(node.data);
    check(draft && Object.keys(node.data).every(k=>['sourceType','trial','blockDraftV1'].includes(k)),
      'Revise o rascunho. Há campos incompatíveis ou dados de autenticação.');
    check(new Set(graph.nodes.map(n=>n.id)).size===graph.nodes.length&&
        new Set(graph.edges.map(e=>e.id)).size===graph.edges.length,
      'Corrija os identificadores repetidos antes de converter.');
    const next=build(graph,node,draft,warnings);
    return {label,warnings,next};
  }catch(error){
    if(!(error instanceof InvalidPlan))throw error;
    return {label,warnings:[error.message],next:null};
  }
}
