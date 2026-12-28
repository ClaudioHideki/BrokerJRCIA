// @vitest-environment jsdom
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog,type FlowGraph} from '@jrc/contracts';
import {BlockLibrary} from './BlockLibrary.js';
import {ConfigureBlock,newDraft} from './ConfigureBlock.js';
import {basicBlocks,libraryBlocks,voiceBlocks,type LibraryBlock} from './block-library.js';
import {references} from './ligo-palette.js';
import {blankBlockDraft,readBlockDraft} from './block-draft.js';

const rows=libraryBlocks(catalog,true);
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const write=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const search=(value:string)=>write('Buscar bloco',value);
function mount(opts:Partial<React.ComponentProps<typeof BlockLibrary>>={}){
 const insert=vi.fn();
 const view=render(<BlockLibrary {...{rows,editable:true,atLimit:false,hasStart:true,insert,...opts}}/>);
 return {...view,insert};
}

it('starts with compact essentials from the organization, using the same insertion and drag contracts',()=>{
 const {insert}=mount({rows:libraryBlocks(catalog.filter(c=>c.type!=='http'),false)});
 const quick=within(screen.getByRole('group',{name:'Atalhos essenciais'}));
 expect(screen.getByRole('button',{name:'Essencial'})).toHaveAttribute('aria-pressed','true');
 expect(quick.queryByRole('button',{name:'API'})).toBeNull();
 const button=quick.getByRole('button',{name:'Texto'});
 const setData=vi.fn();
 fireEvent.dragStart(button,{dataTransfer:{setData}});
 expect(setData).toHaveBeenCalledWith('application/x-jrc-block','JRC-001');
 fireEvent.click(button);
 expect(insert).toHaveBeenCalledWith(expect.objectContaining({id:'JRC-001',type:'message'}));
 click('Avançado');
 expect(screen.queryByRole('group',{name:'Atalhos essenciais'})).toBeNull();
 click('PROGRAMAÇÃO');
 expect(screen.getByRole('button',{name:'API'})).toBeDisabled();
 click('Essencial');
 expect(screen.getByRole('group',{name:'Atalhos essenciais'})).toBeVisible();
});

it('searches names, terms in any order, categories, fields, codes and aliases with no accidental activation',()=>{
 const {insert}=mount();
 search('glpi solicitante ticket');
 expect(screen.getByRole('button',{name:'Criar ticket'})).toHaveAttribute('data-block-id','JRC-064');
 search('jrc020');
 fireEvent.keyDown(screen.getByLabelText('Buscar bloco'),{key:'Enter'});
 expect(insert).toHaveBeenCalledWith(expect.objectContaining({id:'JRC-020',draft:true}));
 search('transferir atendente');
 expect(screen.getByRole('button',{name:'Humano'})).toBeEnabled();
 search('Menu IA');
 expect(screen.getByRole('button',{name:'Menu IA'})).toHaveAccessibleDescription(/rascunho/i);
 search('WhatsApp Flow');
 expect(screen.getByRole('button',{name:'WhatsApp Flow'})).toHaveAccessibleDescription(/prévia/i);
 fireEvent.click(screen.getByLabelText('Só disponíveis'));
 expect(screen.getByText('Nenhum bloco encontrado')).toBeVisible();
 fireEvent.keyDown(screen.getByLabelText('Buscar bloco'),{key:'Enter'});
 expect(insert).toHaveBeenCalledOnce();
 click('URA');
 expect(screen.getByRole('group',{name:'Atalhos essenciais'})).toBeVisible();
 search('teclas menu tts');
 expect(screen.getByRole('button',{name:'Menu - TTS'})).toHaveAccessibleDescription(/sem execução de telefonia/i);
});

it('keeps all 142 references discoverable and creates independent blank drafts without presets',()=>{
 const {container}=mount();
 const seen:string[]=[];
 for(const [voice,all] of [[false,rows],[true,voiceBlocks]] as const){
  if(voice)click('URA');
  click('Avançado');
  click('Abrir categorias');
  const list=container.querySelectorAll<HTMLButtonElement>('[data-block-id^="JRC-"]');
  expect(list).toHaveLength(voice?60:82);
  for(const button of list)seen.push(button.dataset.blockId!);
  for(const row of all.filter(r=>r.draft)){
   const first=newDraft(row),second=newDraft(row);
   expect(first).toEqual(second);
   const a=first[voice?'voiceV1':'blockDraftV1'] as {values:Record<string,string>};
   const b=second[voice?'voiceV1':'blockDraftV1'] as {values:Record<string,string>};
   expect(a.values).not.toBe(b.values);
   expect(a.values).toEqual({});
  }
  expect(basicBlocks([...all],voice).length).toBeLessThanOrEqual(13);
 }
 expect(seen).toEqual(references.map(([id])=>id));
});

it.each([{editable:false},{atLimit:true}])('keeps keyboard, click and drag unavailable for %j',opts=>{
 const {insert}=mount(opts);
 const button=within(screen.getByRole('group',{name:'Atalhos essenciais'})).getByRole('button',{name:'Texto'});
 expect(button).toBeDisabled();
 expect(button).toHaveAttribute('draggable','false');
 fireEvent.click(button);
 search('JRC-001');
 fireEvent.keyDown(screen.getByLabelText('Buscar bloco'),{key:'Enter'});
 expect(insert).not.toHaveBeenCalled();
});

function configure(){
 const data=blankBlockDraft('JRC-020');
 readBlockDraft(data)!.values={subject:'Revisão',body:'Olá, {{nome}}'};
 const node={id:'n',data,label:'Contato',position:{x:0,y:0},type:'unsupported'};
 const graph:FlowGraph={nodes:[node],edges:[]};
 const save=vi.fn();
 render(<ConfigureBlock {...{node,graph,rows,editable:true,save,
  defaults:(row:LibraryBlock)=>row.draft?newDraft(row):{}}}/>);
 click('Trocar função do bloco');
 return {save,node};
}
it('finds functions beyond essentials and keeps a saved configuration when cancelled or reselected',()=>{
 const {save,node}=configure();
 write('Pesquisar função','produto vtex');
 expect(screen.getByLabelText('Nova função').querySelector('option[value="JRC-043"]')).not.toBeNull();
 write('Nova função','JRC-043');
 click('Cancelar troca');
 expect(save).not.toHaveBeenCalled();
 click('Trocar função do bloco');
 write('Pesquisar função','jrc020');
 write('Nova função','JRC-020');
 click('Aplicar nova função');
 expect(save).not.toHaveBeenCalled();
 expect(readBlockDraft(node.data)!.values.subject).toEqual('Revisão');
});

it('optionally keeps the original linked block when changing to an incompatible function',()=>{
 const {save,node}=configure();
 write('Pesquisar função','jrc043');
 write('Nova função','JRC-043');
 fireEvent.click(screen.getByLabelText('Manter original e criar bloco separado'));
 click('Aplicar nova função');
 const graph=save.mock.calls[0]![0] as FlowGraph;
 expect(graph.nodes[0]).toEqual(node);
 expect(graph.nodes[1]!.id).not.toEqual(node.id);
 expect(readBlockDraft(graph.nodes[1]!.data)!.values).toEqual({});
 expect(graph.edges).toEqual([]);
});
