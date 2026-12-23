// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent, render, screen, within} from '@testing-library/react';
import {expect,it} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog, validateAutomationGraph,type FlowGraph} from '@jrc/contracts';
import {FlowCanvas} from './FlowCanvas.js';

const initial:FlowGraph={nodes:[{type:'start',id:'s',label:'Início',data:{},position:{x:50,y:50}}],edges:[]};
function setup(graph=initial,editable=true){
 let latest=graph;
 function Editor(){
  const [value,set]=useState(graph);
  return <FlowCanvas graph={value} editable={editable} catalog={catalog} onChange={next=>{latest=next;set(next);}}/>;
 }
 render(<Editor/>);
 const panel=screen.getByRole('region',{name:'Biblioteca de blocos'});
 function add(name:string){
  fireEvent.change(within(panel).getByLabelText('Buscar bloco'),{target:{value:name}});
  fireEvent.click(within(panel).getByRole('button',{name}));
 }
 return {current:()=>latest,add,panel};
}
const fill=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
it('configura um menu vazio e mantém o destino da opção renumerada após mover e reabrir',()=>{
 const {add,current}=setup({nodes:[...initial.nodes,{type:'end',id:'fim',label:'Fim',data:{},position:{x:750,y:50}}],edges:[]});
 add('Menu');
 const menu=current().nodes.find(n=>n.type==='menu')!;
 expect(menu.data).toMatchObject({text:'',variable:'',options:[{value:'1',label:''},{value:'2',label:''}]});
 expect(screen.queryByLabelText('Destino Opção 2')).toBeNull();
 fill('Mensagem do menu','Qual setor?');fill('Variável','setor');
 fill('Texto da opção 1','Comercial');fill('Texto da opção 2','Suporte');
 click('Adicionar opção');fill('Texto da opção 3','Financeiro');
 fill('Número da opção 2','8');click('Mover opção 8 para cima');
 for(const choice of ['8','1','3'])fill('Destino Opção '+choice,'fim');
 click('Configurar Fim');click('Configurar '+menu.label);
 expect(screen.getByLabelText('Texto da opção 8')).toHaveValue('Suporte');
 expect(screen.getByLabelText('Destino Opção 8')).toHaveValue('fim');
 const ready=current();
 expect(validateAutomationGraph({...ready,edges:[...ready.edges,{id:'in',source:'s',port:'next',target:menu.id}]})).toEqual([]);
});
it('recolhe por categoria, mantém busca e abre o manual por bloco e a paleta de URA separada',()=>{
 const {panel,current}=setup();
 click('Abrir categorias');
 click('Recolher categorias');
 expect(panel.querySelectorAll('[data-block-id]')).toHaveLength(0);
 click('Texto e menu');
 expect(panel.querySelectorAll('[data-block-id]')).toHaveLength(8);
 click('Manual de Menu');
 expect(screen.getByRole('dialog',{name:'Manual do Flow JRC'})).toHaveTextContent('30 opções');
 click('Fechar manual');
 click('URA');
 click('Abrir categorias');
 click('Manual de Menu - TTS');
 expect(screen.getByRole('dialog')).toHaveTextContent('Rascunho sem execução');
 click('Fechar manual');
 expect(panel.querySelectorAll('[data-block-id]')).toHaveLength(60);
 expect(panel.querySelectorAll('[aria-expanded]')).toHaveLength(11);
 expect(within(panel).getByRole('button',{name:'Menu - TTS'})).toBeEnabled();
 fill('Buscar bloco','audio');
 expect(panel.querySelectorAll('[data-block-id]')).toHaveLength(8);
 click('Chatbot');click('Texto e menu');
 expect(within(panel).getByRole('button',{name:'Texto'})).toBeEnabled();
 expect(current()).toEqual(initial);
});
it('orienta payloads, scripts e variáveis no próprio editor, sem abrir o provedor nem alterar o rascunho',()=>{
 const {panel,current}=setup(initial,false);
 click('Abrir categorias');
 expect(panel.querySelectorAll('a[href*="digitalcontact"]')).toHaveLength(0);
 expect(within(panel).getAllByRole('button',{name:/^Manual de /}).length).toBeGreaterThanOrEqual(82);
 fill('Buscar bloco','api v2');click('Manual de API v2');
 const book=screen.getByRole('dialog',{name:'Manual do Flow JRC'});
 expect(book).toHaveTextContent('Corpo JSON');
 expect(book).toHaveTextContent('{{pedido}}');
 expect(book.querySelector('a')).toBeNull();
 fireEvent.change(within(book).getByLabelText('Procurar no manual'),{target:{value:'script'}});
 fireEvent.click(within(book).getByRole('button',{name:'PROGRAMAÇÃO Script'}));
 expect(book).toHaveTextContent('Salvar resultado em');
 expect(book).toHaveTextContent('{{nome}}');
 click('Fechar manual');
 expect(screen.getByLabelText('Buscar bloco')).toHaveValue('api v2');
 expect(current()).toEqual(initial);
});
it('mantém nota fora das rotas, permite editar, vincular e escolher o destino do direcionador sem conector',()=>{
 const {add,current}=setup();
 add('Anotação');
 expect(current().edges).toHaveLength(0);
 fill('Texto da anotação','Rever antes de publicar');
 fill('Cor da anotação','#abcdef');
 expect(screen.getByText('Rever antes de publicar',{selector:'p'})).toBeVisible();
 add('Direcionador');
 expect(current().edges[0]?.source).toBe('s');
 expect(screen.queryByRole('button',{name:'Conectar Direcionador Continuar'})).toBeNull();
 add('Encerrar');
 click('Configurar Direcionador');
 expect(screen.getByLabelText('Bloco de destino')).not.toHaveTextContent('Anotação');
 fill('Bloco de destino',current().nodes[3]!.id);
 click('Configurar Anotação');
 fill('Referência visual',current().nodes[2]!.id);
 expect(current().nodes[1]?.data).toMatchObject({text:'Rever antes de publicar',color:'#abcdef',linkedNodeId:current().nodes[2]?.id});
 expect(validateAutomationGraph(current())).toEqual([]);
});
it('captura uma resposta do Texto mantendo o identificador e o texto, com validação e ociosidade decimal',()=>{
 const {add,current}=setup();
 add('Texto');fill('Mensagem','Qual a data?');
 const id=current().nodes[1]!.id;
 fireEvent.click(screen.getByLabelText('Salvar resposta'));
 fill('Variável','data');
 click('Validar resposta por tipo');fill('Tipo de resposta','date-br');
 fireEvent.click(screen.getByLabelText('Ligar temporizador'));
 expect(current().nodes[1]?.data.timeoutSeconds).toBe(1800);
 expect(screen.queryByLabelText('Limitar tempo de resposta')).toBeNull();
 fill('Minutos para ativação','');
 expect(screen.getByLabelText('Minutos para ativação')).toHaveValue(null);
 fireEvent.blur(screen.getByLabelText('Minutos para ativação'));
 expect(screen.getByLabelText('Minutos para ativação')).toHaveValue(30);
 fill('Minutos para ativação','1.5');
 expect(current().nodes[1]).toMatchObject({id,type:'input',data:{variable:'data',inputType:'date-br',timeoutSeconds:90,text:'Qual a data?'}});
 expect(current().edges[0]?.target).toBe(id);
 click('Encerrar por ociosidade');
 expect(current().edges.some(e=>e.source===id&&e.port==='timeout'&&e.target===current().nodes.at(-1)!.id)).toBe(true);
});
it('edita temporizador e tratamento de erro com mensagem de escape',()=>{
 const {add,current}=setup();
 add('Temporizador');fill('Mensagem inicial','Aguarde');fill('Mensagem durante a espera','Um instante');fill('Mensagem final','Pronto');
 expect(current().nodes[1]?.data.timerMessagesV1).toEqual({enter:'Aguarde',waiting:'Um instante',finish:'Pronto'});
 add('Menu');fireEvent.click(screen.getByLabelText('Limitar respostas inválidas'));
 fill('Mensagem de finalização','Vamos encerrar');click('Usar mensagem de escape');
 const m=current().nodes[2]!;
 expect(current().edges).toContainEqual(expect.objectContaining({source:m.id,port:'exhausted',target:current().nodes[3]!.id}));
 expect(current().nodes[3]).toMatchObject({type:'message',data:{text:'Vamos encerrar'}});
 expect(current().nodes[4]?.type).toBe('end');
 click('Desfazer');expect(current().nodes).toHaveLength(3);
});
it('configura erro, opção e temporizador do Menu sem ativar um prazo oculto nem perder o destino',()=>{
 const {add,current}=setup();
 add('Menu');
 fireEvent.click(screen.getByLabelText('Limitar respostas inválidas'));
 expect(screen.getByLabelText('Mensagem de opção inválida')).toBeInTheDocument();
 fill('Armazenar opção escolhida','LABEL');
 expect(current().nodes[1]?.data.timeoutSeconds).toBeUndefined();
 fireEvent.click(screen.getByLabelText('Ligar temporizador'));
 expect(current().nodes[1]?.data).toMatchObject({choiceStorage:'LABEL',timeoutSeconds:1800,menuConfigVersion:2});
 fill('Minutos para ativação','0.5');
 expect(current().nodes[1]?.data.timeoutSeconds).toBe(30);
 click('Encerrar por ociosidade');
 expect(screen.getByLabelText('Limitar respostas inválidas')).toBeDisabled();
 expect(screen.getByLabelText('Mensagem de erro e prazo do menu')).toBeDisabled();
 expect(current().edges.filter(e=>e.port==='timeout')).toHaveLength(1);
});
it('adiciona outra regra à saída negativa preservando o destino de escape',()=>{
 const {add,current}=setup();
 add('Condicional'); const id=current().nodes[1]!.id;
 fill('Comparação','in');fill('Valor','azul, verde');add('Encerrar');const end=current().nodes[2]!.id;
 click('Configurar Condicional');fill('Destino Não',end);click('Adicionar regra');
 const tail=current().nodes.at(-1)!;
 expect(tail.type).toBe('condition');
 expect(current().edges.filter(e=>e.port==='no')).toEqual(expect.arrayContaining([
  expect.objectContaining({source:id,target:tail.id}),expect.objectContaining({source:tail.id,target:end}),
 ]));
});
