import { useEffect, useMemo, useRef, useState } from 'react';
import type { AutomationGraphV1 } from '@jrc/contracts';
import { parseLigo, buildLigoDraft, type Diagram } from './ligo.js';

type Props={disabled:boolean;onCreate:(name:string,graph:AutomationGraphV1)=>void};
export function LigoReview({disabled,onCreate}:Props){
  const [maps,setMaps]=useState<Diagram[]>([]);
  const [index,setIndex]=useState(0);
  const [copy,setCopy]=useState(false);
  const [search,setSearch]=useState('');
  const [error,setError]=useState('');
  const [name,setName]=useState('');
  const version=useRef(0);
  useEffect(()=>()=>{version.current++;},[]);
  function select(next:number,source=maps){
    setIndex(next);setCopy(false);setSearch('');
    setName(('Ligo · '+source[next]!.name).slice(0,120));
  }
  async function read(file:File){
    const id=++version.current;
    setMaps([]);setError('');
    try{
      if(file.size>2_000_000)throw new Error();
      const next=parseLigo(await file.text());
      if(version.current===id){setMaps(next);select(0,next);}
    }catch{
      if(version.current===id)setError('Escolha um mapa.json R2 completo, de até 2 MB.');
    }
  }
  const source=maps[index];
  const graph=useMemo(()=>{
    if(!source)return null;
    try{return buildLigoDraft(source,copy);}catch{return null;}
  },[source,copy]);
  return <section aria-label="Revisão Ligo R2">
    <p>Selecione o mapa.json de um bot. A leitura é local. Cada diagrama gera um rascunho independente.</p>
    <label>Mapa da Ligo<input type="file" accept=".json" disabled={disabled} onChange={event=>{
      const file=event.target.files?.[0];event.target.value='';if(file)void read(file);
    }}/></label>
    {error&&<p role="alert">{error}</p>}
    {source&&<>
      <label>Diagrama ({maps.length})<select disabled={disabled} value={index} onChange={e=>select(Number(e.target.value))}>
        {maps.map((g,i)=><option key={g.root} value={i}>{g.name} · {g.nodes.length} blocos</option>)}
      </select></label>
      <label><input type="checkbox" disabled={disabled} checked={copy} onChange={e=>setCopy(e.target.checked)}/>
        Incluir textos literais e opções de menu. Confira dados pessoais e segredos antes de salvar.</label>
      {!graph?<p role="alert">Diagrama incompatível com os limites do Broker.</p>:<>
        <p role="status">{graph.nodes.length} blocos · {graph.edges.length} ligações · {graph.nodes.filter(n=>n.type==='unsupported').length} blocos para substituir</p>
        <p>As saídas sem opção identificada requerem revisão no editor. Scripts, APIs e regras globais não serão ativados.</p>
        <label>Buscar bloco por tipo ou ID<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <ol style={{maxHeight:300,overflow:'auto',overflowWrap:'anywhere'}}>
          {graph.nodes.map((node,i)=>{
            const original=source.nodes[i]!;
            if(![node.id,original.type,node.label].join(' ').toLowerCase().includes(search.toLowerCase()))return null;
            const target=maps.findIndex(g=>g.root===node.id);
            return <li key={node.id}><strong>{original.type} → {node.type==='unsupported'?'Revisar':node.type}</strong>
              <br/><small>{node.id}</small>
              {node.data.text!=null&&<p>{String(node.data.text)}</p>}
              {node.type==='menu'&&<p>{original.fields.slice(2).join(' · ')}</p>}
              {original.type==='Group'&&target>=0&&<button type="button" disabled={disabled} onClick={()=>select(target)}>Abrir {maps[target]!.name}</button>}
            </li>;
          })}
        </ol>
        <label>Nome do rascunho<input maxLength={120} value={name} disabled={disabled} onChange={e=>setName(e.target.value)}/></label>
        <button className="flows-primary" type="button" disabled={disabled||!name.trim()} onClick={()=>onCreate(name.trim(),graph)}>Criar rascunho da Ligo</button>
      </>}
    </>}
  </section>;
}
