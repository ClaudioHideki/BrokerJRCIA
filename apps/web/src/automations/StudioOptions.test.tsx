// @vitest-environment jsdom
import {describe,expect,it,vi} from 'vitest';
import {fireEvent,render,screen} from '@testing-library/react';
import {AutomationGraphV1Schema,validateAutomationGraph,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {StudioOptions,decodeStudio,encodeStudio,moveOptionFields} from './StudioOptions.js';
const node:FlowNode={id:'menu',label:'Menu',type:'menu',position:{x:0,y:0},data:{variable:'resp',text:'Teste',options:[{value:'1',label:'Atender'},{value:'2',label:'Voltar'}]}};
const graph:FlowGraph={nodes:[node],edges:[]};
describe('opções por bloco',()=>{
 it('preserva o grafo sem extensões e bloqueia publicação enquanto tiver opções em revisão',()=>{
  expect(encodeStudio(graph)).toBe(graph);
  const onChange=vi.fn();
  render(<StudioOptions node={node} graph={graph} editable names={['nome']} onChange={onChange}/>);
  fireEvent.click(screen.getByLabelText('Exibir botões de sugestão'));
  const draft={...graph,nodes:[{...node,data:onChange.mock.calls[0]![0]}]};
  const saved=encodeStudio(draft);
  expect(saved.nodes[0]?.type).toBe('unsupported');
  expect(AutomationGraphV1Schema.safeParse(saved).success).toBe(true);
  expect(validateAutomationGraph(saved).some(d=>d.nodeId==='menu')).toBe(true);
  expect(decodeStudio(JSON.parse(JSON.stringify(saved)))).toEqual(draft);
  expect(node.data.studioOptionsV1).toBeUndefined();
 });
 it('mantém sinônimos e legendas no número movido e os remove se excluir a opção',()=>{
  const data={...node.data,studioOptionsV1:{variant:'menu',values:{'caption_1':'A','synonyms_1':'B','caption_2':'C'}}};
  expect(moveOptionFields(data,'1','8').studioOptionsV1).toEqual({variant:'menu',values:{'caption_8':'A','synonyms_8':'B','caption_2':'C'}});
  expect(moveOptionFields(data,'1').studioOptionsV1).toEqual({variant:'menu',values:{'caption_2':'C'}});
 });
 it('não propaga segredos ou valores em modo de leitura',()=>{
  const onChange=vi.fn();
  render(<StudioOptions node={node} graph={graph} editable names={[]} onChange={onChange}/>);
  fireEvent.change(screen.getByLabelText('Descrição do evento'),{target:{value:'Authorization: Bearer example-value-1234567890'}});
  expect(onChange).not.toHaveBeenCalled();
 });
});
