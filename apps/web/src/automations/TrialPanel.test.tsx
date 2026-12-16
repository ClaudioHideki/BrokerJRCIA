// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {render,fireEvent} from '@testing-library/react';
import {TrialPanel} from './TrialPanel.js';
import type {Branch} from './diagram-family.js';

it('runs the draft locally with undo, variables and reset',()=>{
 const graph={nodes:[
  {type:'start',id:'a',label:'Olá',data:{trial:{op:'next'}}},
  {id:'b',label:'Motivo',data:{trial:{op:'menu',provisional:true},text:'Selecione',options:[{label:'Atendimento'}]}},
  {id:'c',label:'Fila',data:{trial:{op:'set',variable:'destino',value:'comercial'}}},
  {id:'d',label:'Fim',data:{trial:{op:'handoff'}}}
 ],edges:[{source:'a',target:'b',port:'next'},{source:'b',target:'c',port:'option-1'},{source:'c',target:'d',port:'next'}]};
 const branches=[{item:{draft:{graph}},depth:0}] as unknown as Branch[];
 const page=render(<TrialPanel branches={branches} close={vi.fn()}/>);
 fireEvent.click(page.getByRole('button',{name:'1 · Atendimento'}));
 expect(page.getByText('Transferência simulada')).toBeVisible();
 expect(page.getByText('destino')).toBeTruthy();
 fireEvent.click(page.getByText('Voltar'));
 expect(page.queryByText('destino')).toBeNull();
 fireEvent.click(page.getByText('Reiniciar'));
 expect(page.getByText('Aguardando resposta')).toBeVisible();
});
