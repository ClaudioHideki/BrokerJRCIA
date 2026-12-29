import {useEffect,useRef,useState} from 'react';
import {AiKnowledgeSchema,type AiKnowledge} from '@jrc/contracts';
import type {ApiClient} from '../../api/client.js';
import {PublishedMaterials} from './PublishedMaterials.js';

export type BotMaterialSource={id:string;label:string;knowledge:unknown};
type Props={profile:AiKnowledge;sources:readonly BotMaterialSource[];onChange:(profile:AiKnowledge)=>void;client?:ApiClient|undefined};
const unsafe=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]|bearer\s+\S+|-----BEGIN [^-]*PRIVATE KEY|(?:authorization|password|senha|access_token|api[_-]?key|secret)\s*["']?\s*[:=]\s*\S|https?:\/\/[^\s/]+@/iu;

export function BotMaterials({profile,sources,onChange,client}:Props){
  const [selection,select]=useState('');
  const [error,warn]=useState('');
  const reader=useRef<FileReader|null>(null);
  useEffect(()=>{
    return ()=>{reader.current?.abort();reader.current=null;};
  },[profile]);
  const allowed=sources.flatMap(({id,label,knowledge})=>{
    const parsed=AiKnowledgeSchema.safeParse(knowledge);
    return parsed.success&&parsed.data.organizationId===profile.organizationId&&parsed.data.automationId===profile.automationId
      ?[{id,label,knowledge:parsed.data}]:[];
  });
  const selected=allowed.find(source=>source.id===selection);
  function append(text:string,faq:AiKnowledge['faq']=[]){
    const addition=text.trim();
    if(unsafe.test(addition)||faq.some(entry=>unsafe.test(entry.question)||unsafe.test(entry.answer))){
      warn('Revise o arquivo e remova dados de acesso ou caracteres inválidos.');
      return;
    }
    if(!addition&&!faq.length){warn('O material está vazio.');return;}
    const next={...profile,text:[profile.text,addition].filter(Boolean).join('\n\n'),faq:[...profile.faq,...faq]};
    if(!AiKnowledgeSchema.safeParse(next).success){
      warn('Revise os campos e mantenha a base em até 16 KiB e 20 perguntas.');return;
    }
    warn('');select('');onChange(next);
  }
  function addFile(file:File){
    reader.current?.abort();
    if(!/\.(?:txt|md)$/iu.test(file.name)){warn('Escolha um arquivo TXT ou Markdown.');return;}
    if(file.size>16384){warn('O arquivo excede o limite de 16 KiB.');return;}
    const current=new FileReader();reader.current=current;
    current.onload=()=>{if(reader.current===current&&typeof current.result==='string')append(current.result);};
    current.onerror=()=>{if(reader.current===current)warn('Não foi possível ler o arquivo.');};
    current.readAsText(file,'UTF-8');
  }
  return <details>
    <summary>Materiais deste bot</summary>
    <p>Use um arquivo TXT ou Markdown em UTF-8. Revise o texto antes de salvar. A cópia acompanha a versão do bloco.</p>
    <label>Adicionar arquivo de texto<input type="file" accept=".txt,.md" onChange={event=>{
      const file=event.target.files?.[0];event.target.value='';if(file)addFile(file);
    }}/></label>
    {allowed.length>0&&<>
      <label>Material de outro bloco<select value={selected?.id??''} onChange={event=>select(event.target.value)}>
        <option value="">Escolha o bloco</option>
        {allowed.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
      <p>Adiciona o texto e as perguntas. Mantém a personalidade e as orientações atuais.</p>
      <button type="button" disabled={!selected} onClick={()=>{
        if(selected)append(selected.knowledge.text,selected.knowledge.faq);
      }}>Adicionar material</button>
    </>}
    {client&&<PublishedMaterials client={client} profile={profile} append={append}/>}
    {error&&<p role="alert">{error}</p>}
  </details>;
}
