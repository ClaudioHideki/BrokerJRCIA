// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {fireEvent,render} from '@testing-library/react';
import {LigoReview} from './LigoReview.js';

it('keeps source local until explicit confirmation and discards it on tenant change',async()=>{
  const save=vi.fn(), id='a'.repeat(24);
  const view=render(<LigoReview key="org-a" disabled={false} onCreate={save}/>);
  const raw=JSON.stringify([{bot:'Teste',nav:'',nodes:[{id,type:'StartPoint',fields:[]}],edges:[]}]);
  const file={size:raw.length,text:async()=>raw};
  fireEvent.change(view.getByLabelText('Mapa da Ligo'),{target:{files:[file]}});
  const button=await view.findByText('Criar rascunho da Ligo');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(view.getByLabelText('Revisão de origem'),{target:{value:'r3'}});
  fireEvent.click(button);
  expect(save).toHaveBeenCalledWith('Ligo · Principal',expect.objectContaining({nodes:[expect.objectContaining({id})]}),{bot:id,group:id,revision:'r3'});
  view.rerender(<LigoReview key="org-b" disabled={false} onCreate={save}/>);
  expect(view.queryByText('Criar rascunho da Ligo')).toBeNull();
  view.unmount();
});

it('previews related groups and sends only reviewed graphs with shared origin',async()=>{
 const save=vi.fn(), a='1'.repeat(24),b='2'.repeat(24)
 const node=(id:string,type:string)=>({id,type,fields:['Rótulo local','conteúdo privado']})
 const raw=JSON.stringify([{bot:'Demo',nav:'',nodes:[node(a,'StartPoint'),node(b,'Group')],edges:[]},{bot:'Demo',nav:'Demo / Outro',nodes:[node(b,'StartPoint')],edges:[]}])
 const view=render(<LigoReview disabled={false} onCreate={vi.fn()} onBatch={save}/>)
 fireEvent.change(view.getByLabelText('Mapa da Ligo'),{target:{files:[{size:raw.length,text:async()=>raw}]}})
 fireEvent.click(await view.findByText('Importar 2 diagramas sem textos'))
 expect(save.mock.calls[0]?.[0].map((v:{ligo:unknown})=>v.ligo)).toEqual([{bot:a,group:a,revision:'r2'},{bot:a,group:b,revision:'r2'}])
 expect(JSON.stringify(save.mock.calls)).not.toContain('conteúdo privado')
 fireEvent.click(view.getByText('Importar mapa com títulos e opções'))
 expect(save.mock.calls[1]?.[0][0].graph.nodes[1].label).toBe('Outro')
 expect(save.mock.calls[1]?.[0][0].ligo.revision).toBe('r2')
 view.unmount()
})

it('requires confirmation, supports undo and discards choices on inventory replacement',async()=>{
 const save=vi.fn(),[a,b,c,d]=['1','2','3','4'].map(s=>s.repeat(24)) as [string,string,string,string]
 const view=render(<LigoReview disabled={false} onCreate={save}/>)
 const file=(name:string,data:unknown)=>fireEvent.change(view.getByLabelText(name),{target:{files:[{size:200,text:async()=>JSON.stringify(data)}]}})
 file('Mapa da Ligo',[{bot:'Demo',nav:'',nodes:[a,b,c,d].map((id,i)=>({id,type:['StartPoint','Conditional','Text','Text'][i],fields:[]})),edges:[[a,b],[b,c],[b,d]].map(([from,to],i)=>[[a,b,c][i],'Edge from '+from+' to '+to])}])
 await view.findByLabelText('Inventário R2')
 const inventory=[{diagrama:0,id:b,tipo:'Conditional',quantidade:1,comparacoes:[{ordem:1,variavel:'old',operador:'==',valor:'private-source',id_destino:c}]}]
 file('Inventário R2',inventory)
 const apply=await view.findByText('Aplicar condição à prévia')
 expect(apply).toBeDisabled()
 const change=(label:string,value:string)=>fireEvent.change(view.getByLabelText(label),{target:{value}})
 change('Variável no Broker','answer');change('Valor literal no Broker','sim')
 expect(apply).toBeDisabled()
 change('Destino se não corresponder',d);fireEvent.click(apply)
 expect(save).not.toHaveBeenCalled()
 fireEvent.click(view.getByText('Criar rascunho da Ligo'))
 expect(save.mock.calls[0]![1].nodes[1].type).toBe('condition')
 expect(JSON.stringify(save.mock.calls)).not.toContain('private-source')
 fireEvent.click(view.getByText('Desfazer condição'))
 expect(view.getByText('Conditional → Revisar')).toBeVisible()
 fireEvent.click(view.getByText('Aplicar condição à prévia'))
 expect(view.getByText('Conditional → condition')).toBeVisible()
 file('Inventário R2',inventory)
 expect(await view.findByText('Conditional → Revisar')).toBeVisible()
 view.unmount()
})

it('prepares matched POST blocks with no external settings and preserves topology',async()=>{
 const save=vi.fn(),start='a'.repeat(24),id='b'.repeat(24)
 const view=render(<LigoReview disabled={false} onCreate={save}/>)
 const upload=(label:string,content:unknown)=>fireEvent.change(view.getByLabelText(label),{target:{files:[{size:100,text:async()=>JSON.stringify(content)}]}})
 upload('Mapa da Ligo',[{bot:'Teste',nav:'',nodes:[{id:start,type:'StartPoint',fields:[]},{id,type:'APIV2',fields:[]}],edges:[[start,'Edge from '+start+' to '+id,'']]}])
 await view.findByText('Preparar blocos API v2')
 upload('Inventário de APIs',[{id,tipo:'APIV2',metodo:'POST',payload:'not for import'}])
 await view.findByText('POST · configurar destino e saídas')
 fireEvent.click(view.getByText('Criar rascunho da Ligo'))
 expect(save.mock.calls[0]![1].nodes[1]).toMatchObject({id,type:'http',data:{method:'POST',url:'',credentialId:''}})
 expect(save.mock.calls[0]![1].edges).toHaveLength(1)
 expect(JSON.stringify(save.mock.calls)).not.toContain('not for import')
 view.unmount()
})

it('maps only operator-selected menu exits in the local preview and resets them with consent',async()=>{
 const save=vi.fn();
 const [start,menu,left,right]=['a','b','c','d'].map(v=>v.repeat(24)) as [string,string,string,string];
 const nodes=[{id:start,type:'StartPoint',fields:[]},{id:menu,type:'Menu',fields:['Menu','Assunto','Obras','Prazos']},
   {id:left,type:'Text',fields:['Text','Primeiro']},{id:right,type:'Text',fields:['Text','Segundo']}];
 const edges=[[start,menu],[menu,right],[menu,left]].map(([a,b],i)=>[String(i).repeat(24),'Edge from '+a+' to '+b]);
 const view=render(<LigoReview disabled={false} onCreate={save}/>);
 try{
   const raw=JSON.stringify([{bot:'Demo',nav:'',nodes,edges}]);
   fireEvent.change(view.getByLabelText('Mapa da Ligo'),{target:{files:[{size:raw.length,text:async()=>raw}]}});
   const consent=await view.findByLabelText(/Incluir textos literais/);
   expect(view.queryByLabelText(/Saída do menu/)).toBeNull();
   fireEvent.click(consent);
   const selectors=()=>view.getAllByLabelText(/Saída do menu/) as HTMLSelectElement[];
   expect(selectors().map(s=>s.value)).toEqual(['','']);
   fireEvent.change(selectors()[0]!,{target:{value:'option-2'}});
   expect(selectors()[1]!.querySelector('option[value="option-2"]')).toBeNull();
   fireEvent.change(selectors()[1]!,{target:{value:'option-1'}});
   expect(save).not.toHaveBeenCalled();
   fireEvent.click(view.getByText('Criar rascunho da Ligo'));
   expect(save.mock.calls[0]![1].edges.slice(1)).toMatchObject([{target:right,port:'option-2'},{target:left,port:'option-1'}]);
   fireEvent.change(selectors()[0]!,{target:{value:''}});
   expect(selectors().map(s=>s.value)).toEqual(['','option-1']);
   fireEvent.click(consent);
   fireEvent.click(consent);
   expect(selectors().map(s=>s.value)).toEqual(['','']);
 }finally{view.unmount()}
});
