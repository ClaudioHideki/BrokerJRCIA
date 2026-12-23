// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog,AutomationGraphV1Schema,validateAutomationGraph,type FlowNode} from '@jrc/contracts';
import {libraryBlocks,voiceBlocks} from './block-library.js';
import {blankBlockDraft,draftFromImport,draftPorts,draftPortLabel,readBlockDraft,draftBlockName} from './block-draft.js';
import {BlockDraftEditor} from './BlockDraftEditor.js';
import {blockGuide} from './block-manual.js';
import {outputNames} from './ScriptDesk.js';

function node(data:FlowNode['data']):FlowNode{
 return {id:'draft',type:'unsupported',position:{x:0,y:0},label:'Novo',data};
}
function mount(id:string,editable=true){
 const first=blankBlockDraft(id),change=vi.fn();
 let latest=first;
 function Editor(){
  const [data,set]=useState(first);
  return <BlockDraftEditor node={node(data)} editable={editable} names={['pedido','nome']}
    onChange={v=>{change(v);latest=v;set(v)}}/>;
 }
 return {...render(<Editor/>),change,first,current:()=>latest};
}
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const write=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});

it('offers editable empty configurations without granting execution or overriding disabled native entries',()=>{
 const rows=libraryBlocks(catalog,true).filter(b=>b.id.startsWith('JRC-'));
 const drafts=rows.filter(b=>b.draft);
 expect(rows).toHaveLength(82);
 expect(drafts).toHaveLength(63);
 expect(rows.every(r=>r.type)).toBe(true);
 for(const row of drafts){
  const data=blankBlockDraft(row.id),review=readBlockDraft(data)!;
  expect(row.type).toBe('unsupported');
  expect(draftBlockName(data)).toBe(row.name);
  expect(review.values).toEqual({});
  expect(review.groups).toEqual({});
  expect(draftPorts(data)).toEqual(['success','error']);
  expect(blockGuide(row).steps.join(' ')).toContain('variáveis');
  const graph={nodes:[node(data)],edges:[]};
  expect(AutomationGraphV1Schema.safeParse(graph).success).toBe(true);
  expect(validateAutomationGraph(graph)).toContainEqual(expect.objectContaining({nodeId:'draft',code:'UNKNOWN_NODE_TYPE'}));
 }
 const empty=libraryBlocks([],false);
 for(const id of ['JRC-001','JRC-010','JRC-024','JRC-027','JRC-029']){
  expect(empty.find(r=>r.id===id)?.type).toBeUndefined();
  expect(()=>blankBlockDraft(id)).toThrow();
 }
 expect(voiceBlocks).toHaveLength(60);
 expect(voiceBlocks.every(r=>r.type==='unsupported'&&r.draft)).toBe(true);
 expect(()=>blankBlockDraft('JRC-083')).toThrow();
});

it('keeps the message, variables and field mappings independent on edits and reopening',()=>{
 const view=mount('JRC-020');
 write('Destinatário','{{email}}');
 write('Assunto','Pedido');
 write('Corpo do e-mail','Olá, ');
 fireEvent.focus(screen.getByLabelText('Corpo do e-mail'));
 write('Inserir variável','nome');
 write('Salvar resultado em','retorno');
 click('Adicionar mapeamento');
 write('Campo de resposta 1','status');
 write('Variável de destino 1','situacao');
 expect(view.first).toEqual(blankBlockDraft('JRC-020'));
 const saved=structuredClone(view.current());
 view.unmount();
 const updated=vi.fn();
 render(<BlockDraftEditor node={node(saved)} editable names={[]} onChange={updated}/>);
 expect(screen.getByLabelText('Corpo do e-mail')).toHaveValue('Olá, {{nome}}');
 expect(screen.getByLabelText('Variável de destino 1')).toHaveValue('situacao');
 click('Remover mapeamento 1');
 expect(readBlockDraft(updated.mock.calls[0]![0])?.groups.outputs).toEqual([]);
 expect(readBlockDraft(saved)?.groups.outputs).toHaveLength(1);
});
it('keeps route IDs stable when a previous intent is removed and its successor renamed',()=>{
 const view=mount('JRC-003');
 click('Adicionar intenção');
 click('Adicionar intenção');
 write('Nome da intenção 2','Consultar');
 const old=draftPorts(view.current())[3]!;
 expect(old.length).toBeLessThan(51);
 expect(draftPortLabel(view.current(),old)).toContain('Consultar');
 click('Remover intenção 1');
 write('Nome da intenção 1','Pedidos');
 expect(draftPorts(view.current())).toEqual(['success','error',old]);
 expect(draftPortLabel(view.current(),old)).toContain('Pedidos');
});
it('preserves only reviewed RD form fields on explicit conversion',()=>{
 const copy=draftFromImport('JRC-062',{sourceType:'RdStationInput',reviewFixture:{kind:'fields',fields:[{variable:'email',format:'email',prompt:'Qual é seu e-mail?'}]},privateData:'ignored'});
 expect(readBlockDraft(copy)?.values).toMatchObject({prompt:'Qual é seu e-mail?',variable:'email',format:'email'});
 expect(copy).not.toHaveProperty('privateData');
 expect(draftFromImport('JRC-062',{sourceType:'RdStationInput',reviewFixture:{kind:'fields',fields:[{variable:'nome',format:'text',prompt:'Bearer exemplo'}]}})).toEqual(blankBlockDraft('JRC-062'));
});
it('rejects secrets, malformed configs and writes under read-only access',()=>{
 const view=mount('JRC-051');
 write('Projeto','Bearer exemplo');
 expect(view.change).not.toHaveBeenCalled();
 expect(screen.getByRole('alert')).toBeVisible();
 write('Projeto','{{projeto}}');
 expect(view.change).toHaveBeenCalledOnce();
 const draft=readBlockDraft(view.current())!;
 for(const bad of [{...draft,values:{other:'evil'}},{...draft,id:'JRC-999'},{...draft,groups:{outputs:[null]}},{...draft,values:{project:'token=example'}}]){
  const data={...view.current(),blockDraftV1:bad};
  expect(readBlockDraft(data)).toBeNull();
  expect(draftPorts(data)).toEqual([]);
 }
 view.unmount();
 const ro=mount('JRC-051',false);
 expect(screen.getByLabelText('Projeto')).toBeDisabled();
 write('Projeto','LAB');
 expect(ro.change).not.toHaveBeenCalled();
});
it('exposes the named results of drafts and reviewed rules without exposing inputs or sample values',()=>{
 const shape=blankBlockDraft('JRC-051');
 const config=readBlockDraft(shape)!;
 config.values={project:'privateProject',variable:'ticket'};
 config.groups={outputs:[{id:'x',values:{path:'status',target:'situacao'}}]};
 const blocked={trial:{op:'blocked'}};
 const rule=node({...blocked,sourceType:'Script',reviewProgram:{steps:[
  ['set','resultado','literal'],['copy','resumo','entrada'],['phone','fone','valido'],['render','{nome}']
 ]}});
 const voice=node({...blocked,sourceType:'VoiceDraft',voiceV1:{id:'JRC-085',values:{variable:'opcao',value:'privateValue'},keys:[]}});
 expect(outputNames([node(shape),rule,voice,node({target:'secret',variable:'storedValue'})]))
   .toEqual(['fone','opcao','resultado','resumo','situacao','ticket','valido']);
 expect(outputNames([node({...blocked,sourceType:'Script',reviewProgram:{steps:[['billing','choose']]}})]))
   .toContain('id_cobranca');
});
it('never describes script review as voice',()=>{
 const guide=blockGuide({id:'native-review-program',category:'MAIS BLOCOS JRC',aliases:'',name:'Regra avançada',hint:'Revisão',draft:true,type:'unsupported'});
 expect(guide.steps.join(' ')).not.toContain('URA');
});
