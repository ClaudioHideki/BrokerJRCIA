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

it('uses typed variables only in this run, including leading zeroes captured before the terminator',()=>{
 const graph={nodes:[
  make('Entrada','111',{audio:'Início',digits:'6',terminator:'#',variable:'codigo'}),
  make('Verificar','086',{field:'codigo',compare:'Igual',value:'0017'}),
  make('Correta','090',{reason:'Fim do roteiro'}),make('Incorreta','090',{})
 ],edges:[link('Entrada','success','Verificar'),link('Verificar','yes','Correta'),link('Verificar','no','Incorreta')]};
 const {panel,graph:after,before,change}=start(graph,false);
 for(const digit of '0017#')click('Teclar '+digit);
 click('Avaliar condição');
 expect(panel).toHaveTextContent('Correta');
 expect(panel).toHaveTextContent('Fim do roteiro');
 expect(panel).not.toHaveTextContent('0017');
 expect(after).toEqual(before);
 expect(change).not.toHaveBeenCalled();
});

it('branches through numeric assignment and list operations without displaying values in the trace',()=>{
 const {panel}=start({nodes:[
  make('Definir','085',{variable:'nomes',value:'["Somente no teste"]'}),
  make('Inserir','095',{source:'{{nomes}}',operation:'Adicionar',value:'Novo'}),
  make('Total','095',{source:'nomes',operation:'Contar',variable:'quantidade'}),
  make('Meta','085',{variable:'minimo',value:'1'}),
  make('Decidir','087',{field:'quantidade',other:'minimo',compare:'Maior'}),
  make('Aprovado','090',{})
 ],edges:[link('Definir','next','Inserir'),link('Inserir','success','Total'),link('Total','success','Meta'),
          link('Meta','next','Decidir'),link('Decidir','yes','Aprovado')]});
 click('Atribuir valor');
 click('Adicionar item');
 click('Contar itens');
 click('Atribuir valor');
 click('Avaliar condição');
 expect(panel).toHaveTextContent('Aprovado');
 expect(panel).not.toHaveTextContent('Somente no teste');
});

it('compares a fixed UTC instant to an overnight window and respects a calendar closure',()=>{
 const {panel}=start({nodes:[
  make('Plantão','088',{timezone:'America/Sao_Paulo',days:'Segunda-feira',start:'22:00',end:'02:00'}),
  make('Aberta','090',{}),make('Fechada','090',{})
 ],edges:[link('Plantão','open','Aberta'),link('Plantão','closed','Fechada')]});
 const clock=()=>fireEvent.change(within(panel).getByLabelText('Data e hora de teste em UTC'),{target:{value:'2026-12-29T04:59'}});
 clock();
 click('Avaliar horário');
 expect(panel).toHaveTextContent('Aberta');
 click('Reiniciar simulação');
 clock();
 click('Simular exceção de fechamento');
 expect(panel).toHaveTextContent('Fechada');
});

it('cancels an active step immediately, even with a partial input and an available continuation',()=>{
 const {panel}=start();
 click('Teclar 2');
 click('Simular desligamento');
 expect(panel).toHaveTextContent('Fim da simulação');
 expect(panel).toHaveTextContent('0 s');
 expect(within(panel).queryByRole('button',{name:'Avançar 3 segundos'})).toBeNull();
});
it('accepts a minimal synthetic response, routes its selected field and leaves the draft untouched',()=>{
 const graph={nodes:[
  make('Serviço','100',{method:'GET',service:'Consulta',path:'/privado',responsePath:'pedido.nome',variable:'nome',waitSpeech:'Aguarde um momento'}),
  make('Condição','086',{field:'nome',compare:'Igual',value:'Exemplo'}),
  make('Encontrado','090',{})
 ],edges:[link('Serviço','success','Condição'),link('Condição','yes','Encontrado')]};
 const {panel,change,before}=start(graph);
 expect(panel).not.toHaveTextContent('/privado');
 expect(panel).toHaveTextContent('Aguarde um momento');
 fireEvent.change(within(panel).getByLabelText('Resposta JSON fictícia'),{target:{value:'{"pedido":{"nome":"Exemplo"}}'}});
 click('Aplicar resposta fictícia');
 click('Avaliar condição');
 expect(panel).toHaveTextContent('Encontrado');
 expect(panel).not.toHaveTextContent('Exemplo');
 expect(change).not.toHaveBeenCalled();
 expect(graph).toEqual(before);
});
it('retries a silent transcription, then follows timeout with the configured virtual delay',()=>{
 const {panel}=start({nodes:[
  make('Reconhecimento','114',{speech:'Diga o motivo',voice:'Voz local',language:'pt-BR',seconds:'4',attempts:'2'}),
  make('Expirado','090',{})
 ],edges:[link('Reconhecimento','timeout','Expirado')]});
 expect(panel).toHaveTextContent('Voz local');
 expect(panel).toHaveTextContent('pt-BR');
 click('Simular silêncio');
 expect(panel).toHaveTextContent('4 s');
 expect(panel).not.toHaveTextContent('Expirado');
 click('Simular silêncio');
 expect(panel).toHaveTextContent('8 s');
 expect(panel).toHaveTextContent('Expirado');
});
it('keeps the call on the SIP step between request acceptance and final notification',()=>{
 const {panel}=start({nodes:[make('Ramal','136',{destination:'Destino'}),make('Concluída','090',{})],
  edges:[link('Ramal','success','Concluída')]});
 click('Simular aceite do REFER');
 expect(panel).not.toHaveTextContent('Concluída');
 click('Confirmar transferência SIP');
 expect(panel).toHaveTextContent('Concluída');
});

it('JRC-083 and JRC-084 inspect the selected recording, synthesis settings and fallback without playing audio',()=>{
 const {panel}=start({nodes:[
  make('Locução','083',{audio:'Abertura'}),
  make('Orientação','084',{speech:'Olá',voice:'Clara',language:'pt-BR',fallback:'Consulte o menu'}),
  make('Alternativa','090',{}),make('Final','090',{})
 ],edges:[link('Locução','error','Alternativa'),link('Locução','next','Orientação'),
   link('Orientação','next','Final'),link('Orientação','error','Alternativa')]});
 expect(panel).toHaveTextContent('Abertura');
 click('Simular falha');
 expect(panel).toHaveTextContent('Alternativa');
 click('Reiniciar simulação');
 click('Prosseguir sem áudio');
 expect(panel).toHaveTextContent('Clara');
 expect(panel).toHaveTextContent('pt-BR');
 expect(panel).toHaveTextContent('Consulte o menu');
 expect(panel.querySelector('audio')).toBeNull();
 click('Simular falha');
 expect(panel).toHaveTextContent('Alternativa');
 click('Reiniciar simulação');
 click('Prosseguir sem áudio');
 click('Prosseguir sem áudio');
 expect(panel).toHaveTextContent('Final');
});

it('JRC-089 caps a loop of director jumps at step 60',()=>{
 const {panel}=start({nodes:[make('Retorno','089',{})],edges:[link('Retorno','next','Retorno')]});
 for(let i=0;i<60;i++)fireEvent.click(within(panel).getByText('Seguir destino'));
 expect(panel).toHaveTextContent('Limite de 60 passos');
 expect(within(panel).queryByText('Seguir destino')).toBeNull();
});

it('JRC-109 selects one stable option and saves a digit for a later condition, without replaying the menu',()=>{
 const {panel}=start({nodes:[
  make('Menu','109',{audio:'Boas-vindas',variable:'opcao'},[option]),
  make('Decisão','086',{field:'opcao',compare:'Igual',value:'"2"'}),
  make('Confirmado','090',{})
 ],edges:[link('Menu','dtmf-'+option.id,'Decisão'),link('Decisão','yes','Confirmado')]});
 click('Teclar 2');
 expect(within(panel).queryByText('Boas-vindas')).toBeNull();
 click('Avaliar condição');
 expect(panel).toHaveTextContent('Confirmado');
});

it('JRC-112 discards partial input and an older capture after silence',()=>{
 const {panel}=start({nodes:[
  make('Anterior','085',{variable:'codigo',value:'"7"'}),
  make('Coleta','112',{speech:'Digite',digits:'3',seconds:'2',variable:'codigo'}),
  make('Comparar','086',{field:'codigo',compare:'Igual',value:'"7"'}),
  make('Ausente','090',{}),make('Incorreto','090',{})
 ],edges:[link('Anterior','next','Coleta'),link('Coleta','timeout','Comparar'),
  link('Comparar','no','Ausente'),link('Comparar','yes','Incorreto')]});
 click('Atribuir valor');
 click('Teclar 7');
 click('Simular silêncio');
 click('Avaliar condição');
 expect(panel).toHaveTextContent('Ausente');
 expect(panel).toHaveTextContent('2 s');
});

it('rejects a sensitive synthetic response before keeping it in the input or the next step',()=>{
 const {panel}=start({nodes:[
  make('Integração','105',{service:'Teste',model:'Local',source:'Texto',prompt:'Classificar',variable:'nome'}),
  make('Destino','090',{})
 ],edges:[link('Integração','success','Destino')]});
 const input=within(panel).getByLabelText('Resposta fictícia');
 fireEvent.change(input,{target:{value:'senha: exemplo'}});
 expect(input).toHaveValue('');
 expect(within(panel).getByRole('alert')).toBeVisible();
 click('Aplicar resposta fictícia');
 expect(panel).not.toHaveTextContent('Destino');
 expect(panel).not.toHaveTextContent('senha: exemplo');
});

it('keeps editor selection and scripted test data out of the visible trace even if the trial is retried',()=>{
 const {panel}=start({nodes:[make('Consulta','137',{service:'Teste',ticket:'local',variable:'status'})],edges:[]});
 fireEvent.change(within(panel).getByLabelText('Estado autorizado de teste'),{target:{value:'Confidencial'}});
 click('Simular identidade confirmada');
 expect(panel).toHaveTextContent('Saída sem destino');
 expect(panel).not.toHaveTextContent('Confidencial');
 click('Reiniciar simulação');
 expect(within(panel).getByLabelText('Estado autorizado de teste')).toHaveValue('');
});

it('allows the timeout edge before an attempted write and pauses if the provider never confirmed it',()=>{
 const fields={service:'teste',method:'POST',path:'/teste',seconds:'7'};
 const {panel}=start({nodes:[make('Consulta','100',fields),make('Alternativa','090',{})],
  edges:[link('Consulta','timeout','Alternativa')]});
 click('Prazo esgotado antes do envio');
 expect(panel).toHaveTextContent('Alternativa');
 expect(panel).toHaveTextContent('7 s');
 click('Reiniciar simulação');
 click('Sem confirmação após o envio');
 expect(panel).not.toHaveTextContent('Alternativa');
 expect(panel).toHaveTextContent('revisão');
 expect(panel).toHaveTextContent('7 s');
});
it('retains the completed call guard when a callback error edge returns to the same step',()=>{
 const fields={service:'teste',template:'aviso',language:'pt-BR'};
 const {panel}=start({nodes:[make('Retorno','104',fields),make('Aceito','090',{})],
  edges:[link('Retorno','error','Retorno'),link('Retorno','success','Aceito')]});
 click('Já atendido');
 click('Simular abandono elegível');
 expect(panel).not.toHaveTextContent('Aceito');
 expect(panel).toHaveTextContent('Percurso · 2');
});
it('JRC-083 prevents saving a signed audio URL or URL credentials while keeping plain references editable',()=>{
 const node=make('Áudio','083',{});
 const change=vi.fn();
 render(<VoiceDraftEditor node={node} nodes={[node]} edges={[]} editable names={[]} onChange={change}/>);
 const input=screen.getByLabelText('Nome do áudio');
 for(const raw of [
  'https://example.invalid/audio?signature=amostra',
  'https://example.invalid/audio?formato=ogg&X-Amz-Signature=amostra',
  'https://example.invalid/audio?s%69g=amostra',
  'https://example.invalid/audio?X-Goog-Signature=amostra',
  'https://amostra@example.invalid/audio',
  'https://usuario:amostra@example.invalid/audio',
  'audio?auth=amostra',
 ]){
  fireEvent.change(input,{target:{value:raw}});
  expect(change).not.toHaveBeenCalled();
  expect(input).toHaveValue('');
  expect(screen.getByRole('alert')).not.toHaveTextContent('amostra');
 }
 fireEvent.change(input,{target:{value:'Abertura'}});
 expect(change).toHaveBeenCalledWith(expect.objectContaining({voiceV1:expect.objectContaining({values:{audio:'Abertura'}})}));
});
it('JRC-083 masks a pre-existing signed URL in the editor, in the preview and when clearing the field',()=>{
 const raw='https://example.invalid/audio?formato=ogg&Signature=amostra';
 const {panel,view,change}=start({nodes:[make('Áudio','083',{audio:raw})],edges:[]});
 expect(screen.getByLabelText('Nome do áudio')).toHaveValue('');
 expect(view.container.innerHTML).not.toContain('amostra');
 expect(within(panel).queryByText('Prosseguir sem áudio')).toBeNull();
 expect(change).not.toHaveBeenCalled();
 click('Limpar Nome do áudio');
 expect(change).toHaveBeenCalledWith(expect.objectContaining({voiceV1:expect.objectContaining({values:{}})}));
});
