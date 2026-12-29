import {
  AutomationGraphV1Schema, DataVariableKeySchema, getNodeDefinition, validateAutomationGraph,
  type FlowGraph, type FlowNode,
} from '@jrc/contracts';
import {draftPorts, readBlockDraft, type DraftConfig, type DraftOptions} from './block-draft.js';
import {planConnector} from './connector-contract.js';

export type LocalDraftPlan = {label:string; warnings:string[]; next:FlowGraph|null};
const aiLabels = new Map([
  ['JRC-003','Preparar pergunta, classificação de IA e menu de confirmação'],
  ['JRC-015','Preparar geração de texto com IA'],
]);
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
function prompt(raw:string|undefined, preserveWhitespace=false) {
  const value = raw??'';
  const text = (preserveWhitespace?value:value.trim()).replace(/\{\{\s*([\w.-]+)\s*\}\}|\{([\w.-]+)\}/g,
    (_,a,b)=>variableName(a||b)?'{{'+(a||b)+'}}':'{}');
  check(text,'Preencha a pergunta ou o título do menu.');
  check(text.length<=4096 && !/[{}]|\$\$/.test(text.replace(/\{\{[\w.-]+\}\}/g,'')),
    'Revise o tamanho do texto e use variáveis no formato {{nome}}.');
  return text;
}

type Option = {label:string; target:string; value?:string};
type Edge = FlowGraph['edges'][number];
function temporaryName(graph:FlowGraph,base:string) {
  const taken=JSON.stringify(graph);
  let i=1;
  while(taken.includes(base+i))i++;
  return base+i;
}

/** Build replacements off the canvas. Nothing in this plan can send an event. */
function build(graph:FlowGraph, original:FlowNode, draft:DraftConfig, warnings:string[]) {
  const {id,values:v,groups} = draft, variable = v.variable;
  const settings=original.data.draftOptionsV1 as DraftOptions|undefined;
  const attempts=settings?.values.attempts;
  check(attempts===undefined||/^(?:[1-9]\d?|100)$/.test(attempts),
    'Informe um limite fixo de 1 a 100 tentativas.');
  const maxAttempts=Number(attempts??(id==='JRC-006'&&v.scale==='0 a 10'?1:3));
  check(variable && variableName(variable) && !['message','contact','destino'].includes(variable),
    'Defina uma variável de saída própria, diferente de message, contact e destino.');
  check(!groups.outputs?.length,'A versão local não consulta serviços. Remova mapeamentos de resposta ou mantenha o rascunho.');
  check(id!=='JRC-006'||!groups.inputs?.length,'Os campos adicionais dependem do serviço de pesquisa. Mantenha o rascunho ou remova esses campos.');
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
  function capture(text:string, inputType:string, name:string, next:string) {
    replace('input',{inputConfigVersion:2,text,variable:name,inputType,maxAttempts,
      errorMessage:id==='JRC-062'&&settings?.values.error!==undefined
        ?prompt(settings.values.error):'Resposta inválida. Confira o formato e tente novamente.'});
    link(original.id,'next',next);
    link(original.id,'exhausted',failure!);
  }
  function menu(text:string, options:Option[], storage:'NUMBER'|'LABEL'|'NONE') {
    const items=options.map((o,i)=>({label:o.label,value:String(i+1)}));
    const length=text.length+items.reduce((num,item)=>num+item.label.length+item.value.length+4,0);
    check(length<=4096,'Reduza o texto do menu ou as opções para caber em uma mensagem.');
    replace('menu',{text,options:items,menuConfigVersion:2,choiceStorage:storage,
      ...(storage==='NONE'?{}:{variable}),maxAttempts,errorMessage:'Responda com o número de uma opção.'});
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
  let pendingAi:string|undefined;
  if(aiLabels.has(id)){
    const contract=planConnector(original.data);
    check(contract&&!contract.errors.length,contract?.errors[0]??'Confira as instruções e as variáveis da IA.');
    check(!groups.inputs?.length,'A IA delimitada não aceita campos adicionais. Inclua o conteúdo necessário nas instruções.');
    const common={aiConfigVersion:1,credentialId:'',timeoutMs:15000,maxOutputTokens:256,
      maxResponseBytes:32768,maxCostMicros:100000};
    if(id==='JRC-015'){
      check(success,'Conecte Sucesso ao próximo bloco.');
      const content=[v.prompt?.trim(),v.context?.trim(),v.body?.trim()].filter(Boolean).join('\n\n');
      replace('ai-generate',{...common,operation:'generate',model:v.model?.trim(),content,target:variable});
      pendingAi=original.id;
      link(pendingAi,'success',success);
      warnings.push('O bloco gera texto na variável de saída. Ele não ativa intenções nem envia a resposta ao contato.');
    }else{
      const intents=groups.intents!;
      check(intents.length<=19,'Use até 19 intenções para reservar uma categoria de dúvida.');
      const categories=intents.map(row=>row.values.name!.trim());
      check(categories.every(name=>name.length<=80&&name.normalize('NFKC').toLowerCase()!=='dúvida'),
        'Use nomes de até 80 caracteres. Dúvida é reservada para pedir esclarecimento.');
      const targets=intents.map(row=>routes.get('draft-'+row.id)?.target??success);
      check(targets.every(Boolean),'Conecte cada intenção ou use Sucesso como destino padrão.');
      check(!success||targets.includes(success),'A saída Sucesso não recebe nenhuma intenção. Confira as ligações.');
      const answer=temporaryName(graph,'respostaMenu');
      const classified=temporaryName(graph,'categoriaMenu');
      const examples=intents.map((row,i)=>categories[i]+' — '+row.values.examples!.trim());
      const content=[v.policy!.trim(),...examples,
        'Se a resposta for ambígua ou insuficiente, escolha Dúvida.',
        'Resposta da pessoa: {{'+answer+'}}'].join('\n');
      pendingAi=append('ai-classify','Classificar resposta',{...common,operation:'classify',model:'',
        content,target:classified,categories:[...categories,'Dúvida']});
      capture(prompt(v.question),'text',answer,pendingAi);
      const cases=categories.map((label,i)=>({id:'assunto'+(i+1),label,value:label}));
      const decide=append('switch','Encaminhar por intenção',{switchVersion:1,variable:classified,cases});
      link(pendingAi,'success',decide);
      const clarify=append('menu','Esclarecer intenção',{
        menuConfigVersion:2,choiceStorage:'LABEL',variable,maxAttempts,
        text:'Para qual assunto você precisa de ajuda?',errorMessage:'Responda com o número de uma opção.',
        options:categories.map((label,i)=>({label,value:String(i+1)})),
      });
      link(decide,'default',clarify);
      link(clarify,'exhausted',failure);
      cases.forEach(({id,label},i)=>{
        const save=append('variable','Guardar intenção · '+label,{variable,value:label});
        link(decide,'case-'+id,save);
        link(save,'next',targets[i]!);
        link(clarify,'option-'+(i+1),targets[i]!);
      });
      warnings.push('A pergunta abre uma espera por texto. A IA classifica a resposta pelos exemplos. Dúvida abre um menu numerado. A variável guarda o nome da intenção.');
      if(success)warnings.push('As intenções sem ligação própria seguem para Sucesso.');
    }
    link(pendingAi,'error',failure);
    link(pendingAi,'timeout',failure);
    link(pendingAi,'unknown',append('end','Interromper IA sem confirmação',{}));
    warnings.push('Escolha a credencial e confira o modelo e o orçamento no bloco de IA antes de publicar. Erro e tempo limite seguem para Falha. Resultado desconhecido interrompe o fluxo sem repetição automática.');
  }else if(id==='JRC-062'||id==='JRC-006'){
    check(success,'Conecte Sucesso ao próximo bloco.');
    if(id==='JRC-062'){
      check(v.format,'Selecione o formato da resposta.');
      capture(prompt(v.prompt),v.format,variable,success);
      warnings.push('O Flow guarda a resposta localmente. A conversão exclui os campos externos e não envia o lead ao RD Station.');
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
          const temp=temporaryName(graph,'notaLocal');
          const cases=Array.from({length:11},(_,k)=>({id:'nota'+k,label:'Nota '+k,value:String(k)}));
          const save=append('variable','Guardar nota válida',{variable,value:'{{'+temp+'}}'});
          link(save,'next',success);
          // Each wait consumes exactly one attempt, whether the reply is
          // malformed or numeric but outside the scale. Only a match saves it.
          check(nodes.length+2*maxAttempts-1<=150&&edges.length+14*maxAttempts<=300,
            'Reduza as tentativas. A validação de cada nota exige duas etapas e 14 ligações.');
          const text=prompt(question+'\nResponda com um número inteiro de 0 a 10.');
          const data={inputConfigVersion:2,inputType:'digits',variable:temp,text,maxAttempts:1};
          replace('input',data);
          let current=original.id;
          for(let n=1;n<=maxAttempts;n++){
            const decision=append('switch','Validar nota de 0 a 10 · '+n,{switchVersion:1,variable:temp,cases});
            const invalid=n===maxAttempts?failure:append('input','Pedir nota · '+(n+1),{...data,text:'Nota inválida. '+text});
            link(current,'next',decision);
            link(current,'exhausted',invalid);
            for(const c of cases)link(decision,'case-'+c.id,save);
            link(decision,'default',invalid);
            current=invalid;
          }
          warnings.push('Só uma nota válida de 0 a 10 é gravada na variável de saída.');
          break;
        }
        default: throw new InvalidPlan('Selecione a escala da pesquisa.');
      }
    }
  }else{
    const carousel = id==='JRC-005';
    const rows=(carousel?groups.cards:groups.buttons)??[];
    check(settings?.values.capture!=='Não'&&settings?.values.layout!=='Um botão de URL',
      'O menu local exige uma resposta e aceita apenas destinos do tipo Bloco.');
    check(rows.length>=2,'Adicione pelo menos duas opções ao menu de texto.');
    const storeValues=!carousel&&rows.some(r=>r.values.value?.trim());
    const multiple=carousel&&Object.values(settings?.groups??{}).some(items=>items.length>1);
    const names=new Set<string>(),valuesSeen=new Set<string>(),labels=new Set<string>();
    let fallbacks=0;
    const options=rows.flatMap(({id:rowId,values},i):Option[]=>{
      const name=(carousel?values.title:values.name)?.trim();
      check(name,'Preencha o nome da opção '+(i+1)+'.');
      const key=name.normalize('NFKC').toLocaleLowerCase('pt-BR');
      check(!names.has(key),'Diferencie os títulos das opções repetidas.');
      names.add(key);
      const direct=routes.get('draft-'+rowId)?.target;
      let value=multiple?String(i+1):undefined;
      if(storeValues){
        check(values.value?.trim(),'Defina os valores de todos os botões ou deixe todos em branco.');
        value=prompt(values.value,true);
        check(!valuesSeen.has(value),'Use um valor diferente para cada botão.');
        valuesSeen.add(value);
      }
      const actions=settings&&Object.hasOwn(settings.groups,rowId)?settings.groups[rowId]!:[undefined];
      return actions.map((action,index)=>{
        const button=index===0?values.action?.trim():action?.text?.trim();
        if(action){
          check(action.type==='Bloco'&&action.block&&action.block!==original.id&&
            graph.nodes.some(n=>n.id===action.block&&!['start','annotation'].includes(n.type)),
            'Escolha um bloco de destino válido para cada botão. URL, telefone e cópia exigem outro formato.');
          check(!carousel||button,'Preencha o texto de cada botão do cartão.');
          check(!direct||direct===action.block,'O destino do botão difere da ligação da opção. Revise os dois destinos.');
        }
        const label=carousel?[name,values.body?.trim(),button].filter(Boolean).join(' · '):name;
        check(label.length<=120&&!/[{}\r\n]|\$\$/.test(label),'Use uma linha estática de até 120 caracteres em cada opção.');
        const key=label.normalize('NFKC').toLocaleLowerCase('pt-BR');
        check(!labels.has(key),'Diferencie os textos dos botões de cada cartão.');
        labels.add(key);
        if(!direct&&!action)fallbacks++;
        const target=action?.block??direct??success;
        check(target,'Conecte a opção '+(i+1)+' ou use Sucesso como destino padrão.');
        return {label,target,...(value===undefined?{}:{value})};
      });
    });
    check(options.length<=30,'O menu de texto admite até 30 opções. Reduza o total de botões.');
    check(!success||fallbacks||options.every(o=>o.target===success),
      'Todas as opções já têm destino. Remova a saída Sucesso redundante ou confirme um destino padrão.');
    const text=carousel?prompt(v.header):prompt([prompt(v.title),v.description?.trim()].filter(Boolean).join('\n'));
    menu(text,options,storeValues||multiple?'NONE':'NUMBER');
    warnings.push('O menu será apenas textual, sem imagem, carrossel ou botão interativo.');
    warnings.push(multiple?'Cada botão vira uma opção. A variável guardará a posição do cartão escolhido.':
      storeValues?'Um bloco por botão grava o valor configurado.':'A variável guardará o número da opção.');
    if(fallbacks)warnings.push('As opções sem ligação própria seguirão para Sucesso.');
  }
  if(id!=='JRC-015')warnings.push(maxAttempts===1?'A primeira resposta inválida segue para Falha.':
    'Após '+maxAttempts+' respostas inválidas a conversa segue para Falha.');
  const result=AutomationGraphV1Schema.safeParse({nodes,edges});
  check(result.success,'A conversão excede os limites ou o formato permitido para o diagrama.');
  for(const n of nodes.filter(n=>planned.has(n.id))){
    const def=getNodeDefinition(n.type,1);
    check(def?.runtimeSupported && def.availability==='AVAILABLE' && (n.id===pendingAi||def.schema.safeParse(n.data).success),
      'Confira os parâmetros. O motor não aceitou a configuração deste bloco.');
  }
  // Editing a diagram with additional draft blocks must remain possible. Reject
  // errors on this conversion and any new diagnostic anywhere else in the graph.
  const before=new Set(validateAutomationGraph(graph).map(d=>JSON.stringify(d)));
  // Only catalog selection may remain incomplete. A malformed model name,
  // category, prompt or connection must prevent the replacement itself.
  const incomplete=id==='JRC-003'?['data.model','data.credentialId','data.credentialRevision']:
    ['data.credentialId','data.credentialRevision'];
  const issues=validateAutomationGraph(result.data).filter(d=>
    !(pendingAi&&d.nodeId===pendingAi&&d.code==='INVALID_CONFIG'&&incomplete.includes(d.field)));
  check(!issues.some(d=>!d.nodeId||planned.has(d.nodeId)||!before.has(JSON.stringify(d))),
    'Confira a entrada do bloco, os destinos e as conexões do diagrama.');
  if(issues.length)warnings.push('Outros blocos do diagrama ainda exigem revisão antes da publicação.');
  return result.data;
}

export function planLocalDraft(graph:FlowGraph,nodeId:string,mode:'local'|'ai'='local'):LocalDraftPlan|null {
  const node=graph.nodes.find(n=>n.id===nodeId);
  if(!node||node.type!=='unsupported'||node.data.sourceType!=='ConfigurableDraft')return null;
  const raw=node.data.blockDraftV1 as Partial<DraftConfig>|null;
  const label=raw?.id&&(mode==='ai'?aiLabels:labels).get(raw.id);
  if(!label)return null;
  const warnings:string[]=[];
  try{
    const draft=readBlockDraft(node.data);
    if(mode==='ai')check(!node.data.draftOptionsV1,
      'Taxa de confiança e regras de intenção exigem um serviço compatível. Retire as opções adicionais para usar IA delimitada.');
    check(draft && Object.keys(node.data.trial as object).length===1&&
      Object.keys(node.data).every(k=>['sourceType','trial','blockDraftV1'].includes(k)||
        (k==='draftOptionsV1'&&['JRC-005','JRC-006','JRC-008','JRC-062'].includes(draft.id))),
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
