import {useMemo,useState,type ReactNode} from 'react';
import {DataFieldPathSchema,DataJsonSchema} from '@jrc/contracts';
import {draftIssue} from './block-draft.js';
import './response-mapper.css';

export type Mapping={path:string;target:string};
type RecordBody=Record<string,unknown>;
type Example={error:string}|{body:RecordBody};
const sensitive=/^(__proto__|prototype|constructor)$|authorization|cookie|token|senha|password|secret|api.?key|credential|credencial|private.?key/i;
const secretValue=/bearer\s+\S+|-----BEGIN [^-]*PRIVATE KEY|(?:password|senha|token|authorization|secret|api.?key)\s*[:=]\s*\S|https?:\/\/[^/\s]+@/i;
const safe=(v:unknown):boolean=>typeof v==='string'?!secretValue.test(v):
 !v||typeof v!=='object'||Object.entries(v).every(([k,x])=>!sensitive.test(k)&&safe(x));

export function readExample(raw:string):Example{
 if(new TextEncoder().encode(raw).length>32768)return {error:'Limite de 32 KiB por exemplo.'};
 let body:unknown;
 try{body=JSON.parse(raw)}catch{return {error:'JSON inválido. Confira as aspas e as chaves.'}}
 if(!body||typeof body!=='object'||Array.isArray(body)||!DataJsonSchema.safeParse(body).success)
  return {error:'Informe um objeto JSON com campos válidos.'};
 if(!safe(body))return {error:'Remova dados de acesso do exemplo.'};
 return {body:body as RecordBody};
}

function fields(body:RecordBody){
 const entries:{path:string;kind:string}[]=[];
 function visit(value:RecordBody,prefix:string){
  for(const [key,child] of Object.entries(value)){
   const path=prefix+key;
   // A dotted key is not the same as a path. Arrays are mapped as one value.
   if(key.includes('.')||!DataFieldPathSchema.safeParse(path).success)continue;
   const nested=child!==null&&typeof child==='object'&&!Array.isArray(child);
   const kind=nested?'objeto':Array.isArray(child)?'lista':child===null?'nulo':
    typeof child==='number'?'número':typeof child==='boolean'?'lógico':'texto';
   entries.push({path,kind});
   if(nested)visit(child as RecordBody,path+'.');
  }
 }
 visit(body,'');
 return entries;
}

type Props={
 mappings:Mapping[];
 output:string;
 editable:boolean;
 intent?:boolean;
 scalarOnly?:boolean;
 initialExample?:string;
 validateExample?:(body:RecordBody)=>string;
 add:(mapping:Mapping)=>string;
 preview?:(body:RecordBody)=>ReactNode;
};

// The raw sample lives only in this component. Consumers can persist the selected
// field and variable, never a captured value, a header or an example payload.
export function ResponseMapper({mappings,output,editable,intent,add,preview,scalarOnly,initialExample='',validateExample}:Props){
 const [raw,setRaw]=useState(initialExample);
 const [path,select]=useState('');
 const [name,rename]=useState('');
 const [issue,warn]=useState('');
 const example=useMemo(()=>{
  if(!raw)return null;
  const result=readExample(raw);
  const error='body' in result?validateExample?.(result.body):'';
  return error?{error}:result;
 },[raw,validateExample]);
 const choices=useMemo(()=>example&&'body' in example?fields(example.body).filter(f=>!scalarOnly||!['objeto','lista'].includes(f.kind)):[],[example,scalarOnly]);
 const targetIssue=name&&(draftIssue({kind:'variable',label:'Variável',key:'variable'},name)||
  (sensitive.test(name)||/^(message|contact|destino)$/i.test(name)?'Escolha outro nome de variável.':'')||
  (name===output||mappings.some(item=>item.target===name)?'Essa variável já está em uso neste bloco.':''));
 const mapped=new Set(mappings.map(item=>item.path));
 const ready=editable&&path&&!mapped.has(path)&&choices.some(c=>c.path===path)&&name&&!targetIssue;
 return <div className="jrc-response-mapper">
  <label>Resposta fictícia em JSON
   <textarea rows={3} maxLength={32768} value={raw} spellCheck={false} autoComplete="off"
    placeholder={intent?'{"intent":"intent_1"}':'{"data":{"status":"ok"}}'}
    onChange={e=>{setRaw(e.target.value);select('');warn('')}}/>
  </label>
  {example&&('error' in example?<p role="status">{example.error}</p>:<>
   {editable&&(choices.length?<div className="jrc-map-fields">
    <label>Campo do retorno
     <select value={path} onChange={e=>{select(e.target.value);warn('')}}>
      <option value="">Selecione</option>
      {choices.map(c=><option value={c.path} disabled={mapped.has(c.path)} key={c.path}>
       {c.path} · {c.kind}{mapped.has(c.path)?' · já mapeado':''}
      </option>)}
     </select>
    </label>
    <label>Salvar campo em
     <input autoComplete="off" value={name} maxLength={64} placeholder="nome_da_variavel"
      onChange={e=>{rename(e.target.value);warn('')}}/>
    </label>
    <button type="button" disabled={!ready} onClick={()=>{
     if(!ready)return;
     const problem=add({path,target:name});
     warn(problem);
     if(!problem){select('');rename('')}
    }}>Adicionar ao mapeamento</button>
    {(targetIssue||issue)&&<small role="status">{targetIssue||issue}</small>}
   </div>:<small>Nenhum campo compatível com o Flow neste exemplo.</small>)}
   {preview?.(example.body)}
  </>)}
 </div>;
}
