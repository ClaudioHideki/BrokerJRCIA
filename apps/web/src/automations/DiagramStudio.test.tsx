// @vitest-environment jsdom
import React from 'react';
import {welcomeFlow} from '@jrc/contracts';
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {MemoryRouter} from 'react-router';
import {expect,it,vi,afterEach} from 'vitest';
import {FlowCanvas} from '../flows/FlowCanvas.js';
import type {AutomationDefinitionV1} from '@jrc/contracts';

afterEach(cleanup);
it('opens a group and lets readers follow the actual branch without editing',async()=>{
 const graph={nodes:[{type:'start',id:'A',label:'Início',position:{x:20,y:30},data:{}},
 {type:'unsupported',id:'B',label:'Obra',position:{x:330,y:30},data:{sourceType:'Group',sourceGroup:'A'}}],
 edges:[{id:'edge',source:'A',target:'B',port:'next'}]};
 const bot=(id:string,nodes:typeof graph.nodes)=>({id,organizationId:'tenant',name:id,draft:{revision:2,graph:{nodes,edges:[]}}} as unknown as AutomationDefinitionV1);
 const main=bot('principal',graph.nodes),group=bot('obra',[{...graph.nodes[0]!,id:'B'}]);
 const onChange=vi.fn();
 render(<MemoryRouter><FlowCanvas editable={false} graph={graph} onChange={onChange}
 studio={{item:main,branches:[{item:main,depth:0},{item:group,depth:1}],dirty:false,close:vi.fn(),suffix:''}}/></MemoryRouter>);
 expect(screen.getByRole('link',{name:'Abrir grupo Obra'}).getAttribute('href')).toBe('/automations/obra/edit');
 fireEvent.click(screen.getByRole('button',{name:/Diagramas/}));
 expect(screen.getByRole('link',{name:/obra/})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Configurar Início'}));
 expect(screen.getByRole('button',{name:/Ir para Obra/})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:/Ir para Obra/}));
 expect(screen.getByRole('button',{name:/Voltar para Início/})).toBeTruthy();
 expect(onChange).not.toHaveBeenCalled();
});

function studio(editable=false){
 const graph=welcomeFlow();
 graph.nodes.push(
  {id:'one',type:'variable',label:'Identificador',data:{variable:'protocolo',value:'conteudo privado'},position:{x:400,y:500}},
  {id:'two',type:'tag',label:'Atendimento',data:{resourceId:'private-resource'},position:{x:700,y:500}}
 );
 const item={id:'demo',draft:{graph,revision:1},name:'Demo'} as AutomationDefinitionV1;
 const onChange=vi.fn();
 const {container}=render(<MemoryRouter><FlowCanvas studio={{item,branches:[{item,depth:0}],dirty:false,suffix:'?channel=meta',close:vi.fn()}}
  editable={editable} graph={graph} onChange={onChange} catalog={['variable','tag'].map(type=>({type,label:type,description:type}))}/></MemoryRouter>);
 return {onChange,container};
}
const button=(name:string)=>screen.getByRole('button',{name});
it('navigates the draft resources without exposing values or changing the graph as visitor',()=>{
 const {onChange,container}=studio();
 fireEvent.click(button('Variáveis'));
 const drawer=()=>container.querySelector('.jrc-list')!;
 expect(drawer().textContent).toContain('protocolo');
 expect(drawer().textContent).not.toContain('conteudo privado');
 expect(screen.queryByText('Criar variável')).toBeNull();
 fireEvent.click(button('Tags'));
 expect(drawer().textContent).toContain('Atendimento');
 expect(drawer().textContent).not.toContain('private-resource');
 expect(screen.queryByText('Adicionar tag')).toBeNull();
 expect(screen.getByRole('link',{name:'Versões anteriores'}).getAttribute('href')).toBe('/automations/demo/versions?channel=meta');
 expect(onChange).not.toHaveBeenCalled();
});
it('uses native draft nodes for writable shortcuts and keeps editor style separate',()=>{
 const {onChange,container}=studio(true);
 fireEvent.click(button('Personalizar editor'));
 fireEvent.click(button('Compacto'));
 expect(container.querySelector('.jrc-studio')?.getAttribute('data-style')).toBe('compact');
 expect(onChange).not.toHaveBeenCalled();
 fireEvent.click(button('Variáveis'));
 fireEvent.click(button('Criar variável'));
 expect(onChange.mock.calls[0]![0].nodes.at(-1).type).toBe('variable');
 fireEvent.click(button('Tags'));
 fireEvent.click(button('Adicionar tag'));
 expect(onChange.mock.calls[1]![0].nodes.at(-1).type).toBe('tag');
});

it('starts a native text script from the scripts drawer and opens its inspector',()=>{
 const {onChange,container}=studio(true);
 fireEvent.click(button('Scripts'));
 fireEvent.click(button('Criar script'));
 const draft=onChange.mock.calls[0]![0];
 expect(draft.nodes.at(-1).data).toEqual({variable:'',scriptV1:{op:'template',variable:'',template:'',transform:'none'}});
 expect(container.querySelector('.jrc-studio')?.getAttribute('data-drawer')).toBe('details');
});
