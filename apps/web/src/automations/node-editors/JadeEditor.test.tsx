// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import type {AiKnowledge,FlowNode} from '@jrc/contracts';
import {HttpQueryEditor} from './HttpQueryEditor.js';
import {AiKnowledgeEditor} from './AiKnowledgeEditor.js';

const org='11111111-1111-4111-8111-111111111111',root='22222222-2222-4222-8222-222222222222';
const node=(data:Record<string,unknown>):FlowNode=>({id:'query',type:'http',label:'Consulta',position:{x:0,y:0},data});
const client={request:vi.fn()};
const profile:AiKnowledge={version:1,organizationId:org,automationId:root,personality:'amável',restrictions:'',
  text:'Atendemos por aqui.',faq:[],fallback:'Quer falar com um atendente?'};
describe('editor do Flow para Jade',()=>{
  const source='33333333-3333-4333-8333-333333333333';
  const row={automationId:source,name:'Guia',runtimeStateVersion:2,version:4,checksum:'a'.repeat(64)};
  const page={schemaVersion:1,scope:{organizationId:org,rootAutomationId:root},data:[row],nextCursor:null};
  const version={schemaVersion:1,organizationId:org,automationId:source,version:4,checksum:row.checksum,
    publishedAt:'2026-04-20T15:00:00.000Z',graph:{nodes:[{id:'material',type:'ai-generate',label:'FAQ de suporte',position:{x:0,y:0},
      data:{knowledge:{...profile,automationId:source,text:'Use o portal da empresa.'}}}],edges:[]}};
  function published(request:ReturnType<typeof vi.fn>){
    const change=vi.fn();
    render(<AiKnowledgeEditor data={{knowledge:profile}} organizationId={org} automationId={root} editable
      model={undefined} onChange={change} client={{request} as never}/>);
    fireEvent.click(screen.getByText('Materiais deste bot'));
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Consultar bots publicados'}));
    return change;
  }
  it('imports a snapshot only from a catalogued bot version after a second scope check',async()=>{
    const request=vi.fn().mockResolvedValueOnce(page).mockResolvedValue({data:[version]});
    const change=published(request);
    await screen.findByRole('option',{name:'Guia · versão 4'});
    fireEvent.change(screen.getByLabelText('Bot e versão'),{target:{value:source+':4'}});
    await screen.findByRole('option',{name:'FAQ de suporte'});
    fireEvent.change(screen.getByLabelText('Bloco de origem'),{target:{value:'material'}});
    fireEvent.click(screen.getByRole('button',{name:'Adicionar material publicado'}));
    await waitFor(()=>expect(change).toHaveBeenCalledWith({...profile,text:'Atendemos por aqui.\n\nUse o portal da empresa.'}));
    expect(request.mock.calls[1]![0]).toBe('/v1/automations/'+source+'/versions');
  });
  it('rejects a foreign catalog before fetching any graph',async()=>{
    const request=vi.fn().mockResolvedValue({...page,scope:{...page.scope,organizationId:source}});
    const change=published(request);
    expect((await screen.findByRole('alert')).textContent).toMatch(/catálogo/iu);
    expect(screen.queryByText('Guia · versão 4')).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
  });
  it.each([{organizationId:root},{checksum:'f'.repeat(64)},{automationId:root},{version:5}])('rejects a changed or out-of-scope revision %o',async changes=>{
    const request=vi.fn().mockResolvedValueOnce(page).mockResolvedValue({data:[{...version,...changes}]});
    const change=published(request);
    await screen.findByRole('option',{name:'Guia · versão 4'});
    fireEvent.change(screen.getByLabelText('Bot e versão'),{target:{value:source+':4'}});
    expect((await screen.findByRole('alert')).textContent).toMatch(/versão/iu);
    expect(screen.queryByText('FAQ de suporte')).toBeNull();
    expect(change).not.toHaveBeenCalled();
  });
  it('explica que o CNPJ identifica a empresa e o telefone apenas reconhece o contato',()=>{
    render(<HttpQueryEditor node={node({jadeConfigVersion:1,operation:'ISSUE',target:'linkSeguro'})} editable
      client={client as never} organizationId={org} rootAutomationId={root} onChange={vi.fn()}/>);
    expect(screen.getByText(/Identificar empresa pelo CNPJ/iu)).toBeTruthy();
    expect(screen.getByText(/telefone é opcional/iu)).toBeTruthy();
  });
  it('shows a controlled ERP operation without loading HTTP credentials',()=>{
    const change=vi.fn();
    render(<HttpQueryEditor node={node({jadeConfigVersion:1,operation:'CHECK_TICKET',target:'situacao'})} editable
      client={client as never} organizationId={org} rootAutomationId={root} onChange={change}/>);
    expect(screen.getByText(/Consultar chamados/iu)).toBeTruthy();
    expect(screen.queryByText(/HTTPS|credencial|API v2/iu)).toBeNull();
    fireEvent.change(screen.getByLabelText('Guardar resultado em'),{target:{value:'resultado'}});
    expect(change).toHaveBeenCalledWith({jadeConfigVersion:1,operation:'CHECK_TICKET',target:'resultado'});
    expect(client.request).not.toHaveBeenCalled();
  });
  it('blocks unknown markers and mixed external configurations',()=>{
    for(const data of [{jadeConfigVersion:7,operation:'ISSUE',target:'ok'},
      {jadeConfigVersion:1,operation:'DELETE',target:'ok'},
      {jadeConfigVersion:1,operation:'CREATE_TICKET',target:'ok',url:'https://example.test'}]){
      const {unmount}=render(<HttpQueryEditor node={node(data)} editable client={client as never} organizationId={org}
        rootAutomationId={root} onChange={vi.fn()}/>);
      expect(screen.getByRole('alert').textContent).toMatch(/incompatível/iu);
      expect(screen.queryByRole('textbox')).toBeNull();
      unmount();
    }
  });
  it('shows the required confirmation and locks read-only nodes',()=>{
    render(<HttpQueryEditor node={node({jadeConfigVersion:1,operation:'SECOND_COPY',target:'comprovante'})}
      editable={false} client={client as never} organizationId={org} rootAutomationId={root} onChange={vi.fn()}/>);
    expect(screen.getByText(/confirmação/iu)).toBeTruthy();
    expect((screen.getByLabelText('Guardar resultado em') as HTMLInputElement).disabled).toBe(true);
  });
  it('copies approved material within a single bot without changing its personality',()=>{
    const change=vi.fn();
    const sources=[{id:'allowed',label:'Suporte',knowledge:{...profile,text:'Ligue o aparelho.',personality:'outro'}},
      {id:'forbidden',label:'Financeiro',knowledge:{...profile,organizationId:root}},
      {id:'otherBot',label:'Comercial',knowledge:{...profile,automationId:org}}];
    render(<AiKnowledgeEditor data={{knowledge:profile}} organizationId={org} automationId={root} editable
      model={undefined} onChange={change} sources={sources}/>);
    fireEvent.click(screen.getByText('Materiais deste bot'));
    expect(screen.queryByText('Financeiro')).toBeNull();
    expect(screen.queryByText('Comercial')).toBeNull();
    fireEvent.change(screen.getByLabelText('Material de outro bloco'),{target:{value:'allowed'}});
    fireEvent.click(screen.getByRole('button',{name:'Adicionar material'}));
    expect(change).toHaveBeenCalledWith({...profile,text:'Atendemos por aqui.\n\nLigue o aparelho.'});
  });
  it('adds local plain text only within the existing contract limit',async()=>{
    const change=vi.fn();
    render(<AiKnowledgeEditor data={{knowledge:profile}} organizationId={org} automationId={root} editable
      model={undefined} onChange={change}/>);
    fireEvent.click(screen.getByText('Materiais deste bot'));
    const files=screen.getByLabelText('Adicionar arquivo de texto');
    fireEvent.change(files,{target:{files:[new File(['a'.repeat(16384)],'grande.md')]}});
    await waitFor(()=>expect(screen.getByRole('alert').textContent).toMatch(/16 KiB/u));
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(files,{target:{files:[new File(['Atendimento comercial.'],'suporte.txt')]}});
    await waitFor(()=>expect(change).toHaveBeenCalledWith({...profile,text:'Atendemos por aqui.\n\nAtendimento comercial.'}));
  });
});
