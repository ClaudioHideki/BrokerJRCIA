// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {render,fireEvent,waitFor} from '@testing-library/react';
import {TrialPanel} from './TrialPanel.js';
import type {ApiClient} from '../api/client.js';
import type {Branch} from './diagram-family.js';

it('runs the draft locally with undo, variables and reset',()=>{
 const graph={nodes:[
  {type:'start',id:'a',label:'Olá',data:{trial:{op:'next'}}},
  {id:'b',label:'Motivo',data:{trial:{op:'menu',provisional:true},text:'Selecione',options:[{label:'Atendimento'}]}},
  {id:'c',label:'Fila',data:{trial:{op:'set',variable:'destino',value:'comercial'}}},
  {id:'d',label:'Fim',data:{trial:{op:'handoff'}}}
 ],edges:[{source:'a',target:'b',port:'next'},{source:'b',target:'c',port:'option-1'},{source:'c',target:'d',port:'next'}]};
 const branches=[{item:{id:'draft-local',draft:{graph}},depth:0}] as unknown as Branch[];
 const page=render(<TrialPanel branches={branches} close={vi.fn()}/>);
 fireEvent.click(page.getByRole('button',{name:'1 · Atendimento'}));
 expect(page.getByText('Transferência simulada')).toBeVisible();
 expect(page.getByText('destino')).toBeTruthy();
 fireEvent.click(page.getByText('Voltar'));
 expect(page.queryByText('destino')).toBeNull();
 fireEvent.click(page.getByText('Reiniciar'));
 expect(page.getByText('Aguardando resposta')).toBeVisible();
});

it('uses saved revisions for the server and refuses to substitute a local result on failure',async()=>{
 const branches=[{item:{id:'bot',draft:{revision:3,graph:{nodes:[{type:'start',id:'a',label:'start',data:{trial:{op:'end'}}}],edges:[]}}},depth:0}] as unknown as Branch[];
 const request=vi.fn().mockRejectedValueOnce(Error('stale'));
 const view=render(<TrialPanel branches={branches} close={vi.fn()} client={{request} as unknown as ApiClient}/>);
 await waitFor(()=>expect(view.getByText(/Não foi possível testar/)).toBeVisible());
 expect(view.queryByText('Conversa concluída')).toBeNull();
 expect(request.mock.calls[0]?.[0]).toBe('/v1/automations/bot/grouped-preview');
 expect(JSON.parse(request.mock.calls[0]?.[1].body)).toEqual({diagrams:[{id:'bot',revision:3}],answers:[],hours:true,outcome:'ok'});
});

it('tests a detached branch from a selected block and returns to the normal start',()=>{
 const graph={nodes:[
  {id:'a',type:'start',label:'Início',data:{trial:{op:'end'}}},
  {id:'b',type:'unsupported',label:'Fila alternativa',data:{trial:{op:'handoff'}}}
 ],edges:[]};
 const branches=[{item:{id:'bot',name:'Teste',draft:{graph}},depth:0}] as unknown as Branch[];
 const view=render(<TrialPanel branches={branches} close={vi.fn()}/>);
 const picker=view.getByRole('combobox',{name:'Começar por'});
 const choice=view.getByRole('option',{name:/Fila alternativa/}) as HTMLOptionElement;
 fireEvent.change(picker,{target:{value:choice.value}});
 expect(view.getByText('Transferência simulada')).toBeVisible();
 expect(view.getByText(/Trecho isolado/)).toBeVisible();
 fireEvent.change(picker,{target:{value:''}});
 expect(view.getByText('Conversa concluída')).toBeVisible();
});

it('offers only the saved shortcuts and simulates an idle session without a timer',()=>{
 const start={id:'s',type:'start',label:'Menu',data:{trial:{op:'menu'},options:[{label:'Escolher'}],
  behaviorV1:{week:[],idle:[{minute:3,message:'Ainda está aí?'}],expire:10,triggers:[{words:['Sair'],to:['s','x']}]}}};
 const graph={nodes:[start,{id:'x',label:'Fim',data:{trial:{op:'end'}}}],edges:[{source:'s',target:'x',port:'option-1'}]};
 const branches=[{item:{id:'bot',name:'Teste',draft:{graph}},depth:0}] as unknown as Branch[];
 const view=render(<TrialPanel branches={branches} close={vi.fn()}/>);
 fireEvent.change(view.getByLabelText('Inatividade'),{target:{value:'3'}});
 expect(view.getByText('Ainda está aí?')).toBeVisible();
 fireEvent.change(view.getByLabelText('Inatividade'),{target:{value:'10'}});
 expect(view.getByText('Sessão encerrada por inatividade')).toBeVisible();
 fireEvent.click(view.getByText('Reiniciar'));
 fireEvent.change(view.getByLabelText('Rota de fuga'),{target:{value:'Sair'}});
 expect(view.getByText('Conversa concluída')).toBeVisible();
});


it('displays a detached entry and allows exercising unavailable agents from that entry',()=>{
 const graph={nodes:[
  {id:'s',type:'start',label:'Início',data:{trial:{op:'blocked'}}},
  {id:'h',label:'Atender',data:{trial:{op:'handoff',checkOnline:true,offline:['s','f']}}},
  {id:'f',label:'Formulário',data:{trial:{op:'form',fields:[{variable:'email',format:'email',prompt:'Seu e-mail'}]}}}
 ],edges:[]};
 const branches=[{item:{id:'bot',name:'Teste',draft:{graph}},depth:0}] as unknown as Branch[];
 const view=render(<TrialPanel branches={branches} close={vi.fn()}/>);
 expect(view.getByText(/Início sem conexão/)).toBeVisible();
 const choice=view.getByRole('option',{name:/Atender/}) as HTMLOptionElement;
 fireEvent.change(view.getByLabelText('Começar por'),{target:{value:choice.value}});
 fireEvent.change(view.getByLabelText('Disponibilidade da equipe'),{target:{value:'offline'}});
 expect(view.getByText('Seu e-mail')).toBeVisible();
 fireEvent.change(view.getByLabelText('Resposta de teste'),{target:{value:'x'}});
 fireEvent.click(view.getByText('Responder'));
 expect(view.getByText(/E-mail inválido/)).toBeVisible();
});
