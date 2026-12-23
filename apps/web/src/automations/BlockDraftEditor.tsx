import {useRef,useState} from 'react';
import type {FlowNode} from '@jrc/contracts';
import {draftBlockName,draftIssue,fieldLimit,getDraftDefinition,readBlockDraft,type DraftConfig,type DraftField} from './block-draft.js';
import './block-draft.css';

type Props={
 node:FlowNode;
 editable:boolean;
 names:readonly string[];
 onChange:(data:Record<string,unknown>)=>void;
};
const formats:Record<string,string>={text:'Texto',email:'E-mail',phone:'Telefone',cpf:'CPF',cnpj:'CNPJ'};
type Focus={id:string;input:HTMLInputElement|HTMLTextAreaElement};

export function BlockDraftEditor({node,editable,onChange,names}:Props){
 const [error,warn]=useState('');
 const [active,focus]=useState('');
 const target=useRef<Focus|null>(null);
 const draft=readBlockDraft(node.data);
 if(!draft||node.type!=='unsupported')return <p role="alert">Configuração incompatível. Confira o bloco original antes de continuar.</p>;
 const spec=getDraftDefinition(draft.id)!;
 const save=(patch:Partial<DraftConfig>)=>{
  if(!editable)return;
  const next={...node.data,blockDraftV1:{...draft,...patch}};
  if(!readBlockDraft(next)){warn('Confira os campos antes de salvar.');return}
  warn('');
  onChange(next);
 };
 const fields=new Map<string,{f:DraftField;apply:(value:string)=>void}>();
 const renderField=(f:DraftField,value:string,apply:(value:string)=>void,row='',suffix='')=>{
  const id=row+'-'+f.key;
  const write=(v:string)=>{
   if(!editable)return;
   const issue=draftIssue(f,v);
   if(issue){warn(issue);return}
   apply(v);
  };
  fields.set(id,{f,apply:write});
  const props={
   'aria-label':f.label+suffix,value,maxLength:fieldLimit(f),autoComplete:'off',
   onFocus:(e:React.FocusEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
    target.current={id,input:e.currentTarget};
    focus(id);
   },
   onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>write(e.currentTarget.value)
  };
  return <label key={f.key}>{f.label+suffix}
   {f.kind==='choice'?<select aria-label={f.label+suffix} value={value} onChange={e=>write(e.currentTarget.value)}
    onFocus={()=>{target.current=null;focus('')}}>
    <option value="">Selecione</option>
    {f.choices?.map(choice=><option key={choice} value={choice}>{formats[choice]??choice}</option>)}
   </select>:f.kind==='long'?<textarea {...props} rows={3}/>:<input {...props} placeholder={f.kind==='variable'?'nome_da_variavel':undefined}/>}
  </label>;
 };
 const main=spec.fields.map(f=>renderField(f,draft.values[f.key]??'',v=>save({values:{...draft.values,[f.key]:v}})));
 const groups=spec.groups.map(g=>{
  const rows=draft.groups[g.key]??[];
  function put(next:typeof rows){save({groups:{...draft!.groups,[g.key]:next}})}
  return <section key={g.key} aria-label={g.label}>
   <h4>{g.label}</h4>
   {rows.map((r,i)=><div className="draft-row" key={r.id}>
    {g.fields.map(f=>renderField(f,r.values[f.key]??'',value=>{
     const values={...r.values,[f.key]:value};
     put(rows.map(el=>el.id===r.id?{...el,values}:el));
    },r.id,' '+(i+1)))}
    <button type="button" className="remove-row" aria-label={'Remover '+g.singular+' '+(i+1)}
     onClick={()=>put(rows.filter(el=>el.id!==r.id))}>Remover {g.singular}</button>
   </div>)}
   <button type="button" disabled={rows.length>=20} onClick={()=>put([...rows,{id:crypto.randomUUID(),values:{}}])}>Adicionar {g.singular}</button>
   {rows.length>=20&&<p>Limite de 20 itens.</p>}
  </section>;
 });
 const current=fields.get(active);
 const variables=[...new Set(names.filter(n=>!draftIssue({key:'name',kind:'variable',label:''},n)&&n))];
 const insert=(name:string)=>{
  const field=target.current;
  if(!name||!current||field?.id!==active||!editable)return;
  const input=field.input;
  const text=input.value;
  const start=input.selectionStart??text.length,end=input.selectionEnd??start;
  const bare=current.f.kind==='variable'||current.f.kind==='path';
  const inserted=bare?name:'{{'+name+'}}';
  current.apply(bare?inserted:text.slice(0,start)+inserted+text.slice(end));
  input.focus();
  const cursor=(bare?0:start)+inserted.length;
  queueMicrotask(()=>{if(input.isConnected)input.setSelectionRange(cursor,cursor)});
 };
 return <fieldset className="jrc-draft-editor" disabled={!editable}>
  <legend>{draftBlockName(node.data)}</legend>
  <p className="draft-status">Rascunho sem execução. Configure os campos e ligue as saídas. A publicação depende da integração.</p>
  <p>Use <code>{'{{variavel}}'}</code> nos textos. Dê nomes sem chaves às variáveis de saída. Guarde senhas e chaves fora do fluxo.</p>
  {variables.length>0&&<label className="draft-variables">Inserir variável
   <select aria-label="Inserir variável" disabled={!current} value="" onChange={e=>insert(e.currentTarget.value)}>
    <option value="">{current?'Em '+current.f.label:'Selecione um campo'}</option>
    {variables.map(n=><option key={n} value={n}>{n}</option>)}
   </select>
  </label>}
  {error&&<p role="alert">{error}</p>}
  {main}
  {groups}
 </fieldset>;
}
