// @vitest-environment jsdom
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import type {FlowGraph,FlowNode} from '@jrc/contracts';
import {VoiceDraftEditor,blankVoice} from './VoiceDraftEditor.js';
const option={id:crypto.randomUUID(),digit:'2',label:'Triagem'};
function make(id:string,number:string,values:Record<string,string>,keys:typeof option[]=[]):FlowNode{
 const data=blankVoice('JRC-'+number);
 return {id,label:id,type:'unsupported',position:{x:0,y:0},data:{...data,voiceV1:{id:'JRC-'+number,values,keys}}};
}
const link=(source:string,port:string,target:string)=>({id:source+'-'+port,source,port,target});
function example():FlowGraph{
 return {nodes:[
  make('Escolha','110',{speech:'Tecle dois para continuar',seconds:'5',attempts:'2',variable:'tecla'},[option]),
  make('Pausa','097',{seconds:'3'}),
  make('Triagem','129',{queue:'Suporte'}),
  make('Final','090',{}),make('Sem resposta','090',{}),make('Inválida','090',{}),
 ],edges:[link('Escolha','dtmf-'+option.id,'Pausa'),link('Pausa','next','Triagem'),link('Triagem','success','Final'),
   link('Escolha','timeout','Sem resposta'),link('Escolha','error','Inválida')]};
}
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
function start(graph=example(),editable=true){
 const change=vi.fn();
 const before=structuredClone(graph);
 const view=render(<VoiceDraftEditor node={graph.nodes[0]!} nodes={graph.nodes} edges={graph.edges}
   editable={editable} names={[]} onChange={change}/>);
 click('Testar este trecho da URA');
 const panel=screen.getByRole('region',{name:'Simulador de URA'});
 return {panel,change,before,graph,view};
}
it('follows stable DTMF ports into a local wait, simulated queue and hang-up, without editing or dispatching',()=>{
 const {panel,change,before,graph}=start();
 expect(panel).toHaveTextContent('Tecle dois para continuar');
 click('Teclar 2');
 expect(panel).toHaveTextContent('Pausa');
 click('Avançar 3 segundos');
 expect(panel).toHaveTextContent('Suporte');
 click('Simular transferência aceita');
 expect(panel).toHaveTextContent('Final');
 expect(panel).toHaveTextContent('Fim da simulação');
 expect(panel).toHaveTextContent('3 s');
 expect(change).not.toHaveBeenCalled();
 expect(graph).toEqual(before);
 click('Reiniciar simulação');
 expect(within(panel).getByRole('button',{name:'Teclar 2'})).toBeEnabled();
});
it('keeps invalid input distinct from silence and never waits in real time',()=>{
 const {panel}=start();
 click('Teclar 9');
 expect(panel).toHaveTextContent('Tecla inválida');
 click('Teclar *');
 expect(panel).toHaveTextContent('Inválida');
 click('Reiniciar simulação');
 click('Simular silêncio');
 expect(panel).toHaveTextContent('Sem resposta');
 expect(panel).toHaveTextContent('5 s');
});
it('refuses ambiguous routes, unsupported integrations and incomplete menus',()=>{
 const graph=example();
 graph.edges.push({...link('Escolha','dtmf-'+option.id,'Final'),id:'duplicate'});
 const a=start(graph);
 click('Teclar 2');
 expect(a.panel).toHaveTextContent('Mais de um destino');
 a.view.unmount();
 const b=start({nodes:[make('Integração','100',{path:'privado'})],edges:[]});
 expect(b.panel).toHaveTextContent('Apenas desenho');
 expect(b.panel).not.toHaveTextContent('privado');
 b.view.unmount();
 const c=start({nodes:[make('Menu','109',{audio:'abertura'})],edges:[]});
 expect(c.panel).toHaveTextContent('Configure as teclas');
 expect(within(c.panel).queryByRole('button',{name:'Teclar 2'})).toBeNull();
});
it('keeps transfers without a target pending and isolates user edits while testing',()=>{
 const graph=example();
 const {panel,view}=start(graph);
 click('Teclar 2');click('Avançar 3 segundos');click('Simular falha');
 expect(panel).toHaveTextContent('Saída sem destino');
 view.rerender(<VoiceDraftEditor node={graph.nodes[0]!} nodes={graph.nodes} edges={[]}
   editable names={[]} onChange={vi.fn()}/>);
 expect(screen.queryByRole('region',{name:'Simulador de URA'})).toBeNull();
});
it('lets a reader inspect synthetic DTMF capture without showing the collected digits',()=>{
 const graph={nodes:[make('Coleta','112',{digits:'2',variable:'codigo',speech:'Digite o código'}),
  make('Última','090',{})],edges:[link('Coleta','success','Última')]};
 const {panel,change}=start(graph,false);
 click('Teclar 4');click('Teclar 6');
 expect(panel).toHaveTextContent('Fim da simulação');
 expect(panel).not.toHaveTextContent('46');
 expect(change).not.toHaveBeenCalled();
});
