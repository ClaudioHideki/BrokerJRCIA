// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {AutomationGraphV1Schema,validateAutomationGraph,type FlowNode} from '@jrc/contracts';
import {StudioOptions,encodeStudio,decodeStudio} from './StudioOptions.js';
import {blankBlockDraft,readBlockDraft} from './block-draft.js';
import {BlockDraftEditor} from './BlockDraftEditor.js';
import {planConnector} from './connector-contract.js';

function mount(type:string,initial:FlowNode['data']={}){
 let latest:FlowNode;
 const changed=vi.fn();
 function Section(){
  const [data,save]=useState(initial);
  const node={type,id:'item',label:'Teste',position:{x:30,y:40},data};
  latest=node;
  const update=(value:FlowNode['data'])=>{changed(value);save(value)};
  return type==='unsupported'
   ?<BlockDraftEditor node={node} nodes={[node]} names={[]} editable onChange={update}/>
   :<StudioOptions node={node} graph={{nodes:[node],edges:[]}} names={[]} editable onChange={update}/>;
 }
 return {...render(<Section/>),changed,node:()=>latest};
}
const fill=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
it.each([
 ['message','Sugestões para o webchat, uma por linha','Comprar\nAjuda'],
 ['message','Formato da resposta esperada','E-mail'],
 ['handoff','Calendário de atendimento','atendimento'],
 ['handoff','Observação interna','Pedido {{codigo}}'],
 ['http','Formato do retorno','API v2']
])('stores %s · %s without executable fallback',(kind,label,value)=>{
 const ui=mount(kind!);
 fill(label!,value!);
 const saved=encodeStudio({nodes:[ui.node()],edges:[]});
 expect(saved.nodes[0]?.type).toBe('unsupported');
 expect(AutomationGraphV1Schema.safeParse(saved).success).toBe(true);
 expect(validateAutomationGraph(saved).some(d=>d.nodeId==='item')).toBe(true);
 ui.unmount();
 mount(kind!,decodeStudio(JSON.parse(JSON.stringify(saved))).nodes[0]!.data);
 expect(screen.getByLabelText(label!)).toHaveValue(value);
});
it('keeps availability, history and holidays exclusive to handoff',()=>{
 const ui=mount('handoff');
 for(const field of ['Respeitar dias de folga','Verificar atendentes disponíveis','Incluir histórico na transferência']){
  const input=screen.getByLabelText(field);
  expect(input).not.toBeChecked();
  fireEvent.click(input);
  expect(input).toBeChecked();
 }
 ui.unmount();
 mount('message');
 expect(screen.queryByLabelText('Incluir histórico na transferência')).toBeNull();
});
it('keeps v1 return messages separate from v2 variables',()=>{
 mount('http');
 fill('Formato do retorno','API');
 fireEvent.click(screen.getByLabelText('Usar mensagens da resposta da API'));
 fill('Formato do retorno','API v2');
 expect(screen.queryByLabelText('Usar mensagens da resposta da API')).toBeNull();
 fill('Formato do retorno','API');
 expect(screen.getByLabelText('Usar mensagens da resposta da API')).toBeChecked();
});
it('retains URL and Base64 references as inert draft metadata and rejects signed links',()=>{
 const ui=mount('unsupported',blankBlockDraft('JRC-009'));
 fill('Origem do arquivo','Variável Base64');
 fill('Variável com o conteúdo Base64','fatura');
 fill('URL direta do arquivo ou variável','https://example.org/nota.pdf?signature=privado');
 expect(ui.changed).toHaveBeenCalledTimes(2);
 fill('URL direta do arquivo ou variável','https://example.org/nota.pdf');
 const saved=structuredClone(ui.node().data);
 expect(readBlockDraft(saved)?.values).toEqual({});
 expect(planConnector(saved)).toBeNull();
 ui.unmount();
 mount('unsupported',saved);
 expect(screen.getByLabelText('Variável com o conteúdo Base64')).toHaveValue('fatura');
 expect(screen.getByLabelText('URL direta do arquivo ou variável')).toHaveValue('https://example.org/nota.pdf');
});
