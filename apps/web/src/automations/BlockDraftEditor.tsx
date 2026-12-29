import {useId,useMemo,useRef,useState} from 'react';
import type {FlowNode} from '@jrc/contracts';
import {draftBlockName,draftButtonFields,draftIssue,draftOptionFields,fieldLimit,getDraftDefinition,readBlockDraft,
 type DraftConfig,type DraftField,type DraftOptions} from './block-draft.js';
import './block-draft.css';
import {references} from './ligo-palette.js';

type Props={
 node:FlowNode;
 nodes?:readonly FlowNode[];
 editable:boolean;
 names:readonly string[];
 onChange:(data:Record<string,unknown>)=>void;
};
const formats:Record<string,string>={text:'Texto',email:'E-mail',phone:'Telefone',cpf:'CPF',cnpj:'CNPJ'};
type Focus={id:string;input:HTMLInputElement|HTMLTextAreaElement};
const variableField:DraftField={key:'name',kind:'variable',label:''};
const family=new Map<string,string>(references.map(([id,,category])=>[id,category]));
const shareable=new Set(['project','issueType','priority','team','branch','entity','status','category','seller','service',
 'queue','bot','survey','assistant','model','collection','channel','template','remote','event']);
// Only suggest identifiers already present in the same drawing. This is not a
// remote provider catalog. Never copy contacts, message content or credentials.
function suggestions(nodes:Props['nodes'],current:string,id:string|undefined){
 const byField=new Map<string,Set<string>>();
 for(const node of nodes??[]){
  if(node.id===current||node.type!=='unsupported'||!id)continue;
  const other=readBlockDraft(node.data);
  if(!other||family.get(id)!==family.get(other.id))continue;
  for(const [key,value] of Object.entries(other.values)){
   if(!shareable.has(key)||!value||value.length>100||/[{@}:]/.test(value))continue;
   if(!byField.has(key))byField.set(key,new Set());
   byField.get(key)!.add(value);
  }
 }
 return byField;
}

const groupHelp:Record<string,string>={
 cards:'Use até 15 cartões no carrossel. Na referência, título e descrição aparecem abreviados após 13 caracteres. Cada cartão comporta até quatro botões.',
 buttons:'Use até três botões com textos de até 20 caracteres. No menu local, defina valores únicos para todos ou deixe todos em branco.',
 intents:'Use nomes distintos e fixos. Escreva exemplos separados por linha. Cada intenção tem sua própria saída no desenho.',
 inputs:'Use um nome único por parâmetro. Preencha o valor diretamente ou insira uma variável.',
 outputs:'Use um caminho como dados.status e uma variável diferente para cada valor extraído.'
};
const optionHelp:Record<string,string>={
 'JRC-003':'O teste procura frases de exemplo. Na escala local de 0 a 1, uma confiança abaixo do limite pede esclarecimento. Para converter em IA, deixe a taxa em branco.',
 'JRC-005':'O menu de texto aceita botões com destino em Bloco. A escolha grava a posição do cartão. Para simular links use https://portal.example.invalid/.',
 'JRC-006':'Para a pesquisa local, use um limite fixo de 1 a 100 tentativas. Na escala de 0 a 10, cada tentativa precisa de espaço para validar a nota no diagrama.',
 'JRC-008':'O menu de texto exige captura de resposta e aceita botões com destino em Bloco. Para simular links use https://portal.example.invalid/.',
 'JRC-009':'Escolha uma origem. No teste, use https://midia.example.invalid/ ou o nome da variável Base64. O teste confere o tipo declarado sem baixar nem abrir o arquivo.',
 'JRC-015':'O teste compara intenções fictícias. Para gerar texto com IA no Flow, deixe as opções de direcionamento em branco.',
 'JRC-020':'Use dados fictícios. O teste mostra o HTML como texto e confere os endereços antes de simular o recibo.',
 'JRC-022':'A retomada simulada exige o mesmo contato, identificador e empresa.',
 'JRC-023':'No teste, use uma variável com uma página em https://portal.example.invalid/. A página não será carregada.',
 'JRC-032':'Se autorizar a exportação, adicione um campo por variável com valor no formato {{nome}}. O teste confere a lista de variáveis permitidas, inclusive no resumo.',
 'JRC-036':'O ID do produto complementa o SKU na simulação do carrinho.',
 'JRC-037':'O ID do produto permite conferir a variação. A posição identifica a linha na simulação.',
 'JRC-038':'Confira os textos do menu na prévia. A consulta HTTP exige retirar as opções de navegação.',
 'JRC-040':'O ID do produto é um filtro da consulta ao adaptador.',
 'JRC-041':'A consulta aceita a escolha de detalhes. A mensagem do catálogo fica em prévia e impede a conversão.',
 'JRC-042':'Confira as variáveis de checkout e total no recibo simulado. A prévia não gera um link de compra.',
 'JRC-043':'A consulta aceita a escolha de detalhes. Os textos de busca e navegação ficam em prévia e impedem a conversão.',
 'JRC-062':'A coleta local aceita de 1 a 100 tentativas e uma mensagem de erro. O Flow guarda a resposta sem criar um lead.',
};
export function BlockDraftEditor({node,nodes,editable,onChange,names}:Props){
 const [error,warn]=useState('');
 const [active,focus]=useState('');
 const [search,filter]=useState('');
 const target=useRef<Focus|null>(null);
 const draft=readBlockDraft(node.data);
 const listId=useId();
 const choices=useMemo(()=>suggestions(nodes,node.id,draft?.id),[nodes,node.id,draft?.id]);
 if(!draft||node.type!=='unsupported')return <p role="alert">Configuração incompatível. Confira o bloco original antes de continuar.</p>;
 const spec=getDraftDefinition(draft.id)!;
 const options=(node.data.draftOptionsV1 as DraftOptions|undefined)??{id:draft.id,values:{},groups:{}};
 const singleUrl=options.values.layout==='Um botão de URL';
 const extras=draftOptionFields(draft.id);
 const save=(patch:Partial<DraftConfig>,extra:DraftOptions=options)=>{
  if(!editable)return;
  const next:FlowNode['data']={...node.data,blockDraftV1:{...draft,...patch}};
  if(Object.keys(extra.values).length||Object.keys(extra.groups).length)next.draftOptionsV1=extra;
  else delete next.draftOptionsV1;
  if(!readBlockDraft(next)){warn('Confira os campos antes de salvar.');return}
  warn('');
  onChange(next);
 };
 const fields=new Map<string,{f:DraftField;label:string;apply:(value:string)=>void}>();
 const renderField=(f:DraftField,value:string,apply:(value:string)=>void,row='',suffix='',fixed=false)=>{
  const id=node.id+':'+row+'-'+f.key;
  const label=f.label+suffix;
  const write=(v:string)=>{
   if(!editable)return;
   const issue=draftIssue(f,v);
   if(issue){warn(issue);return}
   apply(v);
  };
  if(!fixed&&f.kind!=='path')fields.set(id,{f,label,apply:write});
  const props={
   'aria-label':label,value,maxLength:fieldLimit(f),autoComplete:'off',
   inputMode:f.numeric?'numeric' as const:undefined,
   onFocus:(e:React.FocusEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
    target.current={id,input:e.currentTarget};
    focus(id);
   },
   onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>write(e.currentTarget.value)
  };
  const destinations=f.key==='block'?nodes?.filter(n=>n.id!==node.id):undefined;
  const suggested=!row&&choices.get(f.key);
  const list=suggested?listId+'-'+f.key:undefined;
  return <label key={f.key}>{label}
   {f.kind==='choice'||destinations?<select aria-label={label} value={value} onChange={e=>write(e.currentTarget.value)}
    onFocus={()=>{target.current=null;focus('')}}>
    <option value="">Selecione</option>
    {destinations&&value&&!destinations.some(n=>n.id===value)&&<option value={value}>Destino indisponível</option>}
    {destinations?.map(n=><option key={n.id} value={n.id}>{n.label||n.id}</option>)}
    {f.choices?.map(choice=><option key={choice} value={choice}>{formats[choice]??choice}</option>)}
   </select>:f.kind==='long'?<textarea {...props} rows={3}/>:<input {...props} list={list} placeholder={f.kind==='variable'?'nome_da_variavel':undefined}/>}
   {suggested&&<><datalist id={list}>{[...suggested].map(v=><option key={v} value={v}/>)}</datalist>
    <small>Digite um valor ou escolha entre os usados neste desenho.</small></>}
   {f.hint&&<small>{f.hint}</small>}
   {f.key==='operation'&&value&&<small>{value==='Consultar'
    ?'A consulta exige uma pergunta e uma coleção.'
    :'A indexação exige uma referência de arquivo e uma coleção. Revise os campos antes de continuar.'}</small>}
   {f.referenceLimit&&value.length>f.referenceLimit&&
    <small className="draft-limit">{f.label} acima de {f.referenceLimit} caracteres. Revise antes de usar neste formato.</small>}
   {f.kind==='long'&&<small className="draft-count">{value.length} / {fieldLimit(f)}</small>}
  </label>;
 };
 const main=spec.fields.map(f=>renderField(f,draft.values[f.key]??'',v=>save({values:{...draft.values,[f.key]:v}})));
 const optional=extras.map(f=>renderField(f,options.values[f.key]??'',v=>{
  if(f.key==='layout'&&v==='Um botão de URL'&&((draft.groups.buttons?.length??0)>1||
   Object.values(options.groups).some(items=>items.some(b=>b.type&&b.type!=='URL')))){
   warn('Deixe apenas um botão e ajuste o tipo para URL antes de mudar o formato.');
   return;
  }
  const values={...options.values};
  if(v)values[f.key]=v;else delete values[f.key];
  save({},{...options,values});
 },'options'));
 function buttons(row:string,n:number,carousel:boolean){
  const items=Object.hasOwn(options.groups,row)?options.groups[row]!:[{}];
  function update(next:typeof items){
   const groups={...options.groups};
   if(next.length===1&&!Object.keys(next[0]!).length)delete groups[row];else groups[row]=next;
   save({},{...options,groups});
  }
  return <div className="draft-actions">
   {items.map((item,i)=>{
    const suffix=carousel?' '+(i+1)+' do cartão '+n:' '+n;
    return <div className="draft-action" key={i}>
     {draftButtonFields(carousel,i,item.type,singleUrl).map(f=>renderField(f,item[f.key]??'',v=>{
      const values:Record<string,string>=f.key==='type'?(item.text?{text:item.text}:{}):{...item};
      if(v)values[f.key]=v;else delete values[f.key];
      update(items.map((other,j)=>i===j?values:other));
     },row+'-action-'+i,suffix,f.key==='block'))}
     {i>0&&<button type="button" className="remove-row" aria-label={'Remover botão'+suffix}
       onClick={()=>update(items.filter((_,j)=>j!==i))}>Remover botão</button>}
    </div>;
   })}
   {carousel&&<button type="button" aria-label={'Adicionar botão ao cartão '+n} disabled={items.length>=4}
     onClick={()=>update([...items,{}])}>Adicionar botão</button>}
  </div>;
 }
 const groups=spec.groups.map(g=>{
  const rows=draft.groups[g.key]??[];
  const max=g.key==='cards'?15:g.key==='buttons'?(singleUrl?1:3):20;
  function put(next:typeof rows,settings=options.groups){
   save({groups:{...draft!.groups,[g.key]:next}},{...options,groups:settings});
  }
  function move(i:number,step:number){
   const sorted=[...rows];
   sorted.splice(i,1);
   sorted.splice(i+step,0,rows[i]!);
   put(sorted);
  }
  function duplicate(i:number){
   const original=rows[i]!;
   const copy={id:crypto.randomUUID(),values:{...original.values}};
   const settings={...options.groups};
   if(Object.hasOwn(settings,original.id))settings[copy.id]=settings[original.id]!.map(v=>({...v}));
   put([...rows.slice(0,i+1),copy,...rows.slice(i+1)],settings);
  }
  return <section key={g.key} aria-label={g.label}>
   <h4>{g.label} <small>{rows.length} / {max}</small></h4>
   <p>{groupHelp[g.key]}</p>
   {rows.map((r,i)=><div className="draft-row" key={r.id}>
    {g.fields.map(f=>renderField(f,r.values[f.key]??'',value=>{
     const values={...r.values,[f.key]:value};
     put(rows.map(el=>el.id===r.id?{...el,values}:el));
    },r.id,' '+(i+1),g.route===f.key))}
    {(g.key==='cards'||g.key==='buttons')&&buttons(r.id,i+1,g.key==='cards')}
    <div className="draft-row-tools">
     <button type="button" aria-label={'Mover '+g.singular+' '+(i+1)+' para cima'} disabled={i===0} onClick={()=>move(i,-1)}>↑</button>
     <button type="button" aria-label={'Mover '+g.singular+' '+(i+1)+' para baixo'} disabled={i===rows.length-1} onClick={()=>move(i,1)}>↓</button>
     <button type="button" aria-label={'Duplicar '+g.singular+' '+(i+1)} disabled={rows.length>=max} onClick={()=>duplicate(i)}>Duplicar</button>
     <button type="button" className="remove-row" aria-label={'Remover '+g.singular+' '+(i+1)}
      onClick={()=>{
       const settings={...options.groups};delete settings[r.id];
       put(rows.filter(el=>el.id!==r.id),settings);
      }}>Remover</button>
    </div>
   </div>)}
   <button type="button" disabled={rows.length>=max} onClick={()=>put([...rows,{id:crypto.randomUUID(),values:{}}])}>Adicionar {g.singular}</button>
   {rows.length>=max&&<p>Limite de {max===1?'1 item':max+' itens'}. Os itens já salvos continuam editáveis.</p>}
  </section>;
 });
 const current=fields.get(active);
 const variables=[...new Set(names.filter(n=>n&&!draftIssue(variableField,n)))];
 const insert=(name:string)=>{
  const field=target.current;
  if(!name||draftIssue(variableField,name)||!current||field?.id!==active||!editable)return;
  const input=field.input;
  const text=input.value;
  const start=input.selectionStart??text.length,end=input.selectionEnd??start;
  const replace=current.f.kind==='variable'||current.f.numeric;
  const inserted=current.f.kind==='variable'?name:'{{'+name+'}}';
  current.apply(replace?inserted:text.slice(0,start)+inserted+text.slice(end));
  filter('');
  input.focus();
  const cursor=(replace?0:start)+inserted.length;
  queueMicrotask(()=>{if(input.isConnected)input.setSelectionRange(cursor,cursor)});
 };
 return <fieldset className="jrc-draft-editor" disabled={!editable}>
  <legend>{draftBlockName(node.data)}</legend>
  <p className="draft-status">Rascunho sem execução. Configure os campos e ligue as saídas. A publicação depende da integração.</p>
  <p>Use <code>{'{{variavel}}'}</code> nos textos. Dê nomes sem chaves às variáveis de saída. Guarde senhas e chaves fora do fluxo.</p>
  {(variables.length>0||current)&&<div className="draft-variables">
   {current&&<div className="draft-variable-name">
    <input aria-label="Filtrar variáveis" type="search" autoComplete="off" maxLength={64} value={search}
     placeholder="Filtrar ou digitar nome" onChange={e=>filter(e.target.value)}/>
    <button type="button" aria-label="Usar nome digitado" disabled={!search||!!draftIssue(variableField,search)}
     onClick={()=>insert(search)}>Inserir</button>
   </div>}
   {variables.length>0&&<select aria-label="Inserir variável" disabled={!current} value="" onChange={e=>insert(e.currentTarget.value)}>
    <option value="">{current?'Inserir em '+current.label:'Selecione um campo para inserir variável'}</option>
    {variables.filter(n=>n.toLowerCase().includes(search.trim().toLowerCase())).map(n=><option key={n} value={n}>{n}</option>)}
   </select>}
   {current&&search&&!variables.includes(search)&&<small>Um nome novo deve receber um valor no fluxo antes de ser usado.</small>}
  </div>}
  {error&&<p role="alert">{error}</p>}
  {main}
  {(extras.length>0||draft.id==='JRC-005')&&<section aria-label="Opções do rascunho">
   <h4>Opções do rascunho</h4>
   <p>{optionHelp[draft.id]??'O desenho guarda estas opções. A conversão fica bloqueada enquanto estes campos estiverem preenchidos.'}</p>
   {optional}
  </section>}
  {groups}
 </fieldset>;
}
