// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent, render, screen, within} from '@testing-library/react';
import {it, expect, vi} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog, validateAutomationGraph, type FlowGraph} from '@jrc/contracts';
import {FlowCanvas} from './FlowCanvas.js';

Object.defineProperties(HTMLDialogElement.prototype,{
 showModal:{configurable:true,value(this:HTMLDialogElement){this.open=true}},
 close:{configurable:true,value(this:HTMLDialogElement){this.open=false}},
});

function editor(items=catalog){
 const initial:FlowGraph={nodes:[{id:'s',type:'start',label:'Início',data:{},position:{x:50,y:80}}],edges:[]};
 let current=initial;
 function Editor(){
  const [graph,set]=useState(initial);
  return <FlowCanvas graph={graph} catalog={items} editable onChange={next=>{current=next;set(next)}}
    httpContext={{organizationId:'org',rootAutomationId:'root',client:{request:vi.fn().mockResolvedValue({data:[],nextCursor:null})} as never}}/>;
 }
 render(<Editor/>);
 const region=screen.getByRole('region',{name:'Biblioteca de blocos'});
 const library=within(region);
 const add=(name:string)=>fireEvent.click(library.getByRole('button',{name}));
 const ids=()=>Array.from(region.querySelectorAll('[data-block-id]'),b=>b.getAttribute('data-block-id'));
 return {library,add,ids,graph:()=>current,last:()=>current.nodes.at(-1)!};
}
const fill=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));

it('abre com categorias recolhidas e mostra as opções da categoria selecionada',()=>{
 const {ids,add,graph,library}=editor();
 expect(ids()).toEqual([]);
 for(const name of ['Texto e menu','MÍDIA E ANEXO','INTELIGÊNCIA ARTIFICIAL','CANAIS','PROGRAMAÇÃO','ORGANIZAÇÃO','VTEX','ZENDESK','JIRA','RD STATION','GLPI','TOPDESK']){
   expect(library.getByRole('button',{name})).toHaveAttribute('aria-expanded','false');
 }
 add('Texto e menu');expect(ids()).toHaveLength(8);
 add('PROGRAMAÇÃO');expect(ids()).toEqual(['JRC-027','JRC-028','JRC-029','JRC-030']);
 fill('Buscar bloco','payload');expect(ids()).toContain('JRC-027');
 fill('Buscar bloco','');expect(ids()).toHaveLength(4);
 add('VTEX');expect(ids()).toHaveLength(8);
 add('URA');expect(ids()).toEqual([]);add('INTEGRAÇÃO');expect(ids()).toContain('JRC-100');
 add('Chatbot');expect(ids()).toEqual([]);
 expect(library.queryByText('Buscar produto')).toBeNull();
 expect(graph().nodes).toHaveLength(1);
});

it('começa sem regra nem saída e conserva a configuração apenas no script editado',()=>{
 const {add,last,graph}=editor();
 add('PROGRAMAÇÃO');
 add('Script');
 expect(last().data.scriptV1).toMatchObject({template:'',variable:''});
 expect(validateAutomationGraph(graph()).length).toBeGreaterThan(0);
 click('Editar script');
 expect(screen.getByLabelText('Modelo de texto')).toHaveValue('');
 expect(screen.getByLabelText('Salvar resultado em')).toHaveValue('');
 fill('Modelo de texto','Olá {{nome}}');fill('Salvar resultado em','saudacao');click('Aplicar ao bloco');
 add('Script');
 expect(last().data.scriptV1).toMatchObject({template:'',variable:''});
 expect(graph().nodes[1]!.data.scriptV1).toMatchObject({template:'Olá {{nome}}',variable:'saudacao'});
});

it('separa os payloads das APIs e não escolhe destino ou credencial',async()=>{
 const {add,last,graph}=editor();
 add('PROGRAMAÇÃO');
 add('API');
 expect(last().data).toMatchObject({credentialId:'',url:'',target:''});
 fill('Método HTTP','POST');fill('Corpo JSON','{"item":"{{pedido}}"}');
 add('API');
 expect(last().data).toMatchObject({method:'GET',credentialId:'',url:'',target:''});
 expect(last().data.bodyJson).toBeUndefined();
 expect(graph().nodes[1]!.data).toMatchObject({method:'POST',bodyJson:'{"item":"{{pedido}}"}',retryAttempts:0});
 click('Trocar função do bloco');
 expect(screen.getByLabelText('Nova função').querySelectorAll('option').length).toBeLessThanOrEqual(14);
 click('Configurar API');
 expect(await screen.findByLabelText('Corpo JSON')).toHaveValue('{"item":"{{pedido}}"}');
});

it('mantém a restrição da organização ao filtrar as funções',()=>{
 const {library,add}=editor(catalog.filter(b=>b.type!=='http'));
 add('PROGRAMAÇÃO');
 expect(library.getByRole('button',{name:'API'})).toBeDisabled();
 expect(library.getByRole('button',{name:'API v2'})).toBeDisabled();
});
