// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it} from 'vitest';
import {
 AUTOMATION_NODE_CATALOG_V1 as catalog,FlowDefinitionSchema,FlowDraftSaveSchema,type FlowGraph,
} from '@jrc/contracts';
import {FlowCanvas} from '../flows/FlowCanvas.js';

type Values=Record<string,string>;
type Example=[number,Values,Values];
const output={variable:'resultado'};
const integration={service:'Laboratório',...output};
const recording={audio:'Abertura'};
const spoken={speech:'Escolha uma opção',voice:'Voz local',language:'pt-BR'};
const menu={seconds:'5',attempts:'2',...output};
const capture={...menu,digits:'4',terminator:'#'};
const schedule={queue:'Recepção',reference:'lote-azul'};
const template={...integration,template:'aviso',language:'pt-BR',payload:'{"assunto":"entrega"}'};
const model={...integration,model:'Local',prompt:'Classificar a solicitação'};
const classification={...model,...recording,language:'pt-BR'};
const agent={...integration,assistant:'Guia',source:'consulta'};
const agentReturn={...output,source:'motivo',reference:'turno-A'};
const summary={...output,reference:'turno-A',prompt:'Resumir o pedido'};
const queue={queue:'Recepção',priority:'normal',seconds:'8',payload:'{"idioma":"pt"}',...output};
const phone={line:'linha-teste',destination:'ramal-azul',seconds:'12',...output};
const transfer={group:'Suporte',inputs:'assunto, turno',...output};
const ticket={...integration,requester:'teste',subject:'Entrega',description:'Solicitação de prazo',priority:'baixa'};

// Examples are independent of the editor's list of controls. The last column
// contains changes made to a copy of a fully populated node on the canvas.
const examples:Example[]=[
 [83,recording,{audio:'Retorno'}],
 [84,{...spoken,fallback:'Consulte o menu'},{fallback:'Aguarde a equipe',voice:'Outra voz'}],
 [85,{...output,value:'["azul","verde"]'},{value:'["amarelo"]',variable:'cores'}],
 [86,{field:'tentativas',compare:'Maior',value:'2'},{compare:'Igual',value:'1'}],
 [87,{field:'saldo',compare:'Menor',other:'limite'},{compare:'Maior',other:'meta'}],
 [88,{days:'Segunda-feira, Sexta-feira',timezone:'America/Sao_Paulo',start:'22:30',end:'03:00'},
     {days:'Terça-feira',timezone:'UTC',start:'09:15',end:'17:45'}],
 [89,{description:'Pular aviso'},{description:'Repetir pergunta'}],
 [90,{reason:'Concluído'},{reason:'Sem resposta'}],
 [91,transfer,{group:'Agenda',inputs:'turno'}],
 [92,{description:'Etapa',value:'{{turno}}'},{description:'Início da triagem'}],
 [93,{description:'Nota interna'},{description:'Nota da cópia'}],
 [94,phone,{line:'linha-laranja',destination:'ramal-verde'}],
 [95,{...output,source:'cores',operation:'Buscar',value:'1'},{operation:'Adicionar',value:'roxo'}],
 [96,{center:'Suporte'},{center:'Vendas'}],
 [97,{seconds:'8'},{seconds:'15'}],
 [98,{...schedule,attempts:'2',seconds:'15'},{attempts:'4',seconds:'30'}],
 [99,{...schedule,...output},{reference:'lote-verde'}],
 [100,{...integration,method:'POST',path:'/pedidos',payload:'{"cor":"azul"}',responsePath:'pedido.nome',waitSpeech:'Aguarde',seconds:'6'},
      {method:'PATCH',path:'/pedidos/{{pedido}}',responsePath:'pedido.estado'}],
 [101,{service:'Eventos',path:'/final',payload:'{"evento":"encerramento"}',seconds:'3'},{path:'/retorno'}],
 [102,{...integration,destination:'teste',speech:'Pedido recebido'},{speech:'Confirmação de pedido'}],
 [103,{...template,destination:'teste'},{template:'aviso_alternativo'}],
 [104,template,{language:'es',payload:'{"assunto":"prazo"}'}],
 [105,{...model,source:'pedido',seconds:'4'},{model:'Local B'}],
 [106,{...template,queue:'Digital'},{queue:'Atendimento'}],
 [107,{...integration,queue:'Digital',speech:'Olá'},{speech:'Bem-vindo'}],
 [108,{...model,source:'pedido',seconds:'4'},{seconds:'7'}],
 [109,{...recording,...menu},{audio:'Escolha outro setor',attempts:'3'}],
 [110,{...spoken,...menu},{speech:'Selecione o destino',seconds:'10'}],
 [111,{...recording,...capture},{terminator:'*',digits:'6'}],
 [112,{...spoken,...capture},{terminator:'*',variable:'codigo'}],
 [113,{...recording,...menu,language:'pt-BR'},{language:'es'}],
 [114,{...spoken,...menu},{voice:'Voz B'}],
 [115,classification,{model:'Classificador B'}],
 [116,{...model,...spoken},{prompt:'Classificar o tema'}],
 [117,classification,{audio:'Gravação de triagem'}],
 [118,{...model,...spoken},{speech:'Qual é a categoria?'}],
 [119,{...agent,reference:'{{turno}}'},{reference:'turno-verde'}],
 [120,{...agent,reference:'sessao-A'},{reference:'sessao-B'}],
 [121,classification,{variable:'intencao'}],
 [122,{...model,...spoken},{language:'es'}],
 [123,{...agent,prompt:'Atender'},{assistant:'Atendimento B'}],
 [124,agentReturn,{source:'retorno'}],
 [125,summary,{prompt:'Resumir a ligação'}],
 [126,{...agent,prompt:'Atender',model:'Local',budget:'6'},{budget:'10'}],
 [127,agentReturn,{reference:'turno-B'}],
 [128,summary,{reference:'turno-C'}],
 [129,queue,{queue:'Triagem'}],
 [130,{...queue,service:'DS'},{priority:'alta'}],
 [131,{...integration,queue:'DS'},{queue:'DS alternativo'}],
 [132,{...queue,service:'Omni'},{payload:'{"idioma":"es"}'}],
 [133,{...integration,reference:'Omni'},{reference:'Serviço B'}],
 [134,phone,{destination:'{{destino}}'}],
 [135,transfer,{group:'Outra URA'}],
 [136,{...output,destination:'ramal-azul',payload:'{"setor":"atendimento"}'},{destination:'ramal-verde'}],
 [137,{...integration,ticket:'INC-A'},{ticket:'INC-B'}],
 [138,ticket,{requester:'visitante',subject:'Revisão'}],
 [139,{...integration,group:'Operadores'},{group:'Equipe de plantão'}],
 [140,{...integration,requester:'visitante'},{requester:'convidado'}],
 [141,{...integration,ticket:'ZD-A'},{ticket:'ZD-B'}],
 [142,ticket,{priority:'alta',description:'Atualização da entrega'}],
];

function mount(initial:FlowGraph){
 let current=initial;
 function Editor(){
  const [graph,set]=useState(initial);
  return <FlowCanvas graph={graph} editable catalog={catalog} onChange={next=>{current=next;set(next)}}/>;
 }
 const {unmount}=render(<Editor/>);
 return {unmount,graph:()=>current};
}
function place(code:number){
 const input=screen.getByLabelText('Buscar bloco');
 fireEvent.change(input,{target:{value:'JRC-'+String(code).padStart(3,'0')}});
 fireEvent.keyDown(input,{key:'Enter'});
}
function insert(code:number){
 const view=mount({nodes:[{type:'start',id:'start',label:'Início',position:{x:20,y:20},data:{}}],edges:[]});
 fireEvent.click(screen.getByText('URA',{selector:'button'}));
 place(code);
 return view;
}
const change=(el:Element,value:string)=>fireEvent.change(el,{target:{value}});
const choose=(label:string)=>fireEvent.click(screen.getByLabelText('Configurar '+label));
function fill(values:Values){
 for(const [key,value] of Object.entries(values)){
  const input=document.querySelector('[data-voice-field="'+key+'"]');
  if(!input)throw new Error('Missing voice control '+key);
  change(input,value);
 }
}
function fields(){
 const inputs=document.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[data-voice-field]');
 return Object.fromEntries(Array.from(inputs,input=>[input.dataset.voiceField!,input.value]));
}
function addKey(index:number,digit:string,label:string){
 fireEvent.click(screen.getByText('Adicionar tecla'));
 change(screen.getByLabelText('Tecla '+index),digit);
 change(screen.getByLabelText('Descrição '+index),label);
}
function primaryOutput(code:number){
 if(code===90||code===93)return;
 if(code===109||code===110)return {label:'Tecla 2 · Recepção',port:expect.stringMatching(/^dtmf-/)};
 if(code===86||code===87)return {label:'Sim',port:'yes'};
 if(code===88)return {label:'Dentro do horário',port:'open'};
 if([83,84,85,89,92,96,97].includes(code))return {label:'Continuar',port:'next'};
 return {label:'Sucesso',port:'success'};
}
// Exercise both JSON boundaries using the embedded editor's contracts. The
// response metadata is synthetic. No save endpoint or database is involved.
function reopen(graph:FlowGraph){
 const request=FlowDraftSaveSchema.parse(JSON.parse(JSON.stringify({
  name:'URA de teste',graph,revision:1,expectedScopeRevision:3,
 })));
 const definition=FlowDefinitionSchema.parse(JSON.parse(JSON.stringify({
  schemaVersion:1,id:crypto.randomUUID(),organizationId:crypto.randomUUID(),name:request.name,
  lifecycleStatus:'DRAFT',activeVersion:null,updatedAt:'2026-12-28T12:00:00.000Z',
  scopeRevision:request.expectedScopeRevision,draft:{revision:request.revision+1,graph:request.graph},
 })));
 expect(definition.draft.graph).toStrictEqual(graph);
 return mount(definition.draft.graph);
}

it.each(examples)('preserves independent edits to two instances of voice block %i through the save and read contracts',(code,original,edits)=>{
 const editor=insert(code);
 const id='JRC-'+String(code).padStart(3,'0');
 fill(original);
 const hasKeys=code===109||code===110;
 if(hasKeys)addKey(1,'2','Recepção');
 const before=structuredClone(editor.graph());
 const source=before.nodes[1]!;
 expect(source.data).toMatchObject({sourceType:'VoiceDraft',trial:{op:'blocked'},voiceV1:{id,values:original}});
 fireEvent.click(screen.getByLabelText('Duplicar bloco selecionado'));
 expect(fields()).toEqual(original);
 const route=primaryOutput(code);
 if(route)change(screen.getByLabelText('Destino '+route.label),source.id);
 else expect(document.querySelector('select[aria-label^="Destino "]')).toBeNull();
 const links=structuredClone(editor.graph().edges);
 if(hasKeys){
  change(screen.getByLabelText('Tecla 1'),'9');
  change(screen.getByLabelText('Descrição 1'),'Retorno');
 }
 fill(edits);
 const changed={...original,...edits};
 const copy=editor.graph().nodes[2]!;
 expect(copy.id).not.toBe(source.id);
 expect(copy.data).toMatchObject({sourceType:'VoiceDraft',trial:{op:'blocked'},voiceV1:{id,values:changed}});
 expect(editor.graph().nodes[1]).toStrictEqual(source);
 expect(links).toEqual([
  {id:expect.any(String),source:'start',target:source.id,port:'next'},
  ...(route?[{id:expect.any(String),source:copy.id,target:source.id,port:route.port}]:[]),
 ]);
 expect(editor.graph().edges).toEqual(links);
 editor.unmount();
 const reopened=reopen(editor.graph());
 choose(copy.label);
 expect(fields()).toEqual(changed);
 if(route)expect(screen.getByLabelText('Destino '+(hasKeys?'Tecla 9 · Retorno':route.label))).toHaveValue(source.id);
 choose(source.label);
 expect(fields()).toEqual(original);
 if(route)expect(screen.getByLabelText('Destino '+route.label)).toHaveValue('');
 change(screen.getByLabelText('Nome do bloco'),'Revisão '+id);
 expect(reopened.graph().nodes[1]).toStrictEqual({...source,label:'Revisão '+id});
 expect(reopened.graph().nodes[2]).toStrictEqual(copy);
 expect(reopened.graph().edges).toEqual(links);
 expect(editor.graph().nodes[1]).toStrictEqual(source);
});

it.each([109,110])('preserves DTMF destinations for JRC-%i and requires explicit reassignment after a digit is reused',code=>{
 const editor=insert(code);
 const node=editor.graph().nodes[1]!;
 fill({...menu,...(code===109?recording:spoken)});
 addKey(1,'2','Recepção');
 addKey(2,'4','Triagem');
 function connect(port:string,reason:string){
  fireEvent.click(screen.getByLabelText('Conectar '+node.label+' '+port));
  place(90);
  fill({reason});
  const target=editor.graph().nodes.at(-1)!.id;
  choose(node.label);
  return target;
 }
 const first=connect('Tecla 2 · Recepção','Destino da primeira opção');
 const second=connect('Tecla 4 · Triagem','Destino da segunda opção');
 const invalid=connect('Erro','Entrada incorreta');
 const silent=connect('Tempo limite','Nenhuma resposta');
 const original=structuredClone(editor.graph());
 const firstLink=original.edges.find(edge=>edge.target===first)!;
 const secondLink=original.edges.find(edge=>edge.target===second)!;
 expect(firstLink.port).toMatch(/^dtmf-/);
 expect(secondLink.port).not.toBe(firstLink.port);
 editor.unmount();

 const restored=reopen(original);
 choose(node.label);
 change(screen.getByLabelText('Tecla 1'),'7');
 change(screen.getByLabelText('Descrição 1'),'Entrada');
 expect(screen.getByLabelText('Destino Tecla 7 · Entrada')).toHaveValue(first);
 expect(restored.graph().edges).toEqual(original.edges);
 fireEvent.click(screen.getByText('Remover tecla 2'));
 addKey(2,'4','Agenda');
 expect(screen.getByLabelText('Destino Tecla 4 · Agenda')).toHaveValue('');
 const pending=restored.graph();
 expect(pending.edges.find(edge=>edge.id===secondLink.id)).toEqual({...secondLink,port:expect.stringMatching(/^review-/)});
 restored.unmount();

 const review=reopen(pending);
 choose(node.label);
 const assign=screen.getByLabelText('Associar à saída');
 const nextPort=(screen.getByText('Tecla 4 · Agenda',{selector:'option'}) as HTMLOptionElement).value;
 expect(nextPort).toMatch(/^dtmf-/);
 expect(nextPort).not.toBe(secondLink.port);
 change(assign,nextPort);
 expect(review.graph().edges).toEqual(original.edges.map(edge=>edge.id===secondLink.id?{...edge,port:nextPort}:edge));
 review.unmount();

 const verified=reopen(review.graph());
 choose(node.label);
 expect(screen.queryByLabelText('Associar à saída')).toBeNull();
 expect(screen.getByLabelText('Destino Tecla 7 · Entrada')).toHaveValue(first);
 expect(screen.getByLabelText('Destino Tecla 4 · Agenda')).toHaveValue(second);
 expect(screen.getByLabelText('Destino Erro')).toHaveValue(invalid);
 expect(screen.getByLabelText('Destino Tempo limite')).toHaveValue(silent);
 fireEvent.click(screen.getByText('Testar este trecho da URA'));
 fireEvent.click(screen.getByLabelText('Teclar 4'));
 expect(screen.getByLabelText('Simulador de URA')).toHaveTextContent('Destino da segunda opção');
 fireEvent.click(screen.getByText('Reiniciar simulação'));
 fireEvent.click(screen.getByLabelText('Teclar 7'));
 expect(screen.getByLabelText('Simulador de URA')).toHaveTextContent('Destino da primeira opção');
 expect(verified.graph()).toEqual(review.graph());
});
