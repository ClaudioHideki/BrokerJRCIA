import {useRef, useState} from 'react';
import {BlockGuide} from './BlockGuide.js';
import {basicBlocks,voiceBlocks,matchesBlock,normalizeBlockSearch,type LibraryBlock} from './block-library.js';
import './block-library.css';

const paths:Record<string,string>={
  library:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7M17.5 14v7',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  down:'M6 9l6 6 6-6',
  message:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 3v-3a2 2 0 0 1-2-2V7q0-3 3-3M7 9h10M7 13h6',
  menu:'M3 5h1M3 12h1M3 19h1M9 5h12M9 12h12M9 19h12',
  input:'M4 3h16v18H4zM9 9c0-4 7-4 6 0-.5 2-3 2-3 4M12 17h.01',
  delay:'M20 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0M9 2h6M12 2v4M12 10v4l3 2M18 7l2-2',
  media:'M3 4h18v16H3zM3 17l6-6 4 4 2-2 6 5M15 8h1',
  code:'M7 7l-5 5 5 5M17 7l5 5-5 5M14 3l-4 18',
  http:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  ai:'M10 3l2.5 6L19 12l-6.5 2.5L10 21l-2.5-6.5L1 12l6.5-3zM19 2v5M16.5 4.5h5',
  handoff:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21c0-9 16-9 16 0',
  cart:'M2 3h3l3 12h10l3-9H6M10 20h.1M17 20h.1M11 10h5',
  ticket:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM14 8v2m0 4v2',
  switch:'M4 5h5q3 0 3 3v8q0 3 3 3h6M4 19h5q3 0 3-3V8q0-3 3-3h6M18 2l3 3-3 3M18 16l3 3-3 3',
  end:'M4 4h16v16H4zM9 9h6v6H9z',
  redirect:'M3 18h3a4 4 0 0 0 4-4V9a3 3 0 0 1 3-3h7M15 2l5 4-5 4',
  annotation:'M4 3h16v12l-6 6H4zM14 21v-6h6M8 8h8M8 12h4',
  'JRC-005':'M5 7h14v10H5zM2 9v6M22 9v6',
  'JRC-006':'M3 17V7h4v10H3M10 17V3h4v14h-4M17 17v-6h4v6h-4M2 21h20',
  'JRC-008':'M3 5h18v14H3zM3 10h18M7 15h5',
  'JRC-010':'M12 2v13M7 10l5 5 5-5M3 15v6h18v-6',
  'JRC-024':'M6 2h12v20H6zM11 18h2',
};
function Icon({kind}:{kind:string}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]??paths.library}/></svg>;
}
function icon(row:LibraryBlock) {
  if(Object.hasOwn(paths,row.id))return row.id;
  if(row.name.includes('IA')||row.category==='INTELIGÊNCIA ARTIFICIAL')return 'ai';
  if(row.category==='VTEX')return 'cart';
  if(row.id==='JRC-029')return 'code';
  if(row.type==='condition'||row.type==='subflow')return 'switch';
  if(row.type&&!row.draft)return row.type;
  return row.category==='CANAIS'?'message':'ticket';
}
const colors:Record<string,string>={'TEXTO E MENU':'green','MÍDIA E ANEXO':'orange','INTELIGÊNCIA ARTIFICIAL':'teal','PROGRAMAÇÃO':'purple','ORGANIZAÇÃO':'slate','CANAIS':'blue','MAIS BLOCOS JRC':'blue'};
const groupName=(value:string)=>value==='TEXTO E MENU'?'Texto e menu':value;
const shortcutName:Record<string,string>={
 'JRC-004':'Pergunta','JRC-007':'Esperar','JRC-021':'Atendente','JRC-031':'Direcionar',
 'JRC-034':'Condição','native-media':'Mídia','native-schedule':'Horário',
 'JRC-085':'Variável','JRC-088':'Horário','JRC-090':'Desligar','JRC-112':'Captura TTS','JRC-129':'Fila'
};
export function BlockLibrary({rows,editable,hasStart,atLimit,insert,close}:{
  rows:LibraryBlock[];editable:boolean;hasStart:boolean;atLimit:boolean;
  insert:(row:LibraryBlock)=>void;close?:(()=>void)|undefined;
}) {
  const [guide,setGuide]=useState<{row:LibraryBlock;host?:ShadowRoot}|null>(null);
  const [voice,showVoice]=useState(false);
  const [advanced,showAdvanced]=useState(false);
  function resetView(next:boolean){
    showAdvanced(next);setQuery('');showCategories([]);
    const shelf=input.current?.closest('aside');if(shelf)shelf.scrollTop=0;
  }
  function selectMode(next:boolean) {
    showVoice(next);setOnly(false);resetView(false);
  }
  const [query,setQuery]=useState(''),[only,setOnly]=useState(false);
  const [opened,showCategories]=useState<string[]>([]);
  const [open,setOpen]=useState(true);
  const input=useRef<HTMLInputElement>(null);
  const term=normalizeBlockSearch(query);
  const enabled=(b:LibraryBlock)=>Boolean(b.type)&&!(b.type==='start'&&hasStart);
  const all=voice?voiceBlocks:rows;
  const results=all.filter(row=>(!only||(enabled(row)&&!row.draft&&!row.preview))&&matchesBlock(row,term));
  const shortcuts=term||advanced?[]:basicBlocks(results,voice);
  const categories=Array.from(new Set(results.map(row=>row.category)));
  const collapsed=categories.every(c=>!opened.includes(c));
  function place(row:LibraryBlock){
    if(editable&&!atLimit&&enabled(row)){setQuery('');insert(row)}
  }
  function pill(row:LibraryBlock,quick=false){
    const disabled=!editable||atLimit||!enabled(row);
    const reason=[!editable?'Somente leitura.':atLimit?'Limite de 150 blocos.':row.type==='start'&&hasStart?'O bot já tem um início.':'',
      groupName(row.category),row.name,row.hint].filter(Boolean).join(' · ');
    const action=<button type="button" key={row.id} data-tone={colors[row.category]??'rose'} className={quick?'jrc-shortcut':'jrc-block'}
      data-shortcut={quick?row.id:undefined} data-block-id={quick?undefined:row.id} data-node-type={row.type} aria-description={reason} title={reason} disabled={disabled}
      draggable={!disabled} onDragStart={e=>{
        if(disabled){e.preventDefault();return}
        e.dataTransfer.setData('application/x-jrc-block',row.id);
      }} onClick={()=>place(row)}>
      <Icon kind={icon(row)}/><span>{quick?shortcutName[row.id]??row.name:row.name}</span>
      {!quick&&(row.draft?<em className="draft-flag" aria-hidden="true">Rascunho</em>:row.preview?<em aria-hidden="true">Prévia</em>:!row.type?<em aria-hidden="true">Consulta</em>:null)}
    </button>;
    if(quick)return action;
    return <div className="jrc-entry" key={row.id}>{action}
      <button type="button" className="jrc-manual" aria-label={'Manual de '+row.name}
        title={'Manual do Flow JRC · '+row.name} onClick={event=>{
          const root=event.currentTarget.getRootNode();
          setGuide(root instanceof ShadowRoot?{row,host:root}:{row});
        }}>?</button>
    </div>;
  }
  return <section className="jrc-library" aria-label="Biblioteca de blocos">
    {guide&&<BlockGuide rows={all} initial={guide.row} {...(guide.host?{host:guide.host}:{})} editable={editable} close={()=>setGuide(null)}/>}
    <div className="jrc-library-head">
      <button type="button" className="jrc-library-title" aria-label={close?'Fechar biblioteca':'Blocos'} aria-expanded={open}
        onClick={close??(()=>setOpen(!open))}>
        <Icon kind="library"/><span><b>Blocos</b></span><Icon kind="down"/>
      </button>
      {open&&<>
        <div className="jrc-kind">
          <button type="button" aria-pressed={!voice} onClick={()=>selectMode(false)}>Chatbot</button>
          <button type="button" aria-pressed={voice} onClick={()=>selectMode(true)}>URA</button>
          {!term&&<button type="button" className="jrc-fold" onClick={()=>{
            showAdvanced(true);showCategories(collapsed?categories:[]);const shelf=input.current?.closest('aside');if(shelf)shelf.scrollTop=0;
          }}>{collapsed?'Abrir categorias':'Recolher categorias'}</button>}
        </div>
        <div className="jrc-library-mode" role="group" aria-label="Modo da biblioteca">
          <button type="button" aria-pressed={!advanced} onClick={()=>resetView(false)}>Essencial</button>
          <button type="button" aria-pressed={advanced} onClick={()=>resetView(true)}>Avançado</button>
        </div>
        <div className="jrc-block-search"><Icon kind="search"/>
          <input type="search" ref={input} placeholder={voice?'Buscar em toda a URA':'Buscar em todo o chatbot'} aria-label="Buscar bloco" value={query} maxLength={120}
            onChange={e=>{setQuery(e.target.value);const shelf=e.target.closest('aside');if(shelf)shelf.scrollTop=0}}
            onKeyDown={e=>{
              if(e.key==='Escape'&&query){e.stopPropagation();e.preventDefault();setQuery('')}
              if(e.key==='Enter'){e.preventDefault();if(term&&results.length===1)place(results[0]!)}
            }}/>
          {query&&<button type="button" aria-label="Limpar busca de blocos" onClick={()=>{setQuery('');input.current?.focus()}}>×</button>}
        </div>
        <div className="jrc-library-filter">
          {voice?<span>Rascunho · sem telefonia</span>:<label title="Ocultar prévias, rascunhos e funções indisponíveis"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>Só disponíveis</label>}
          <span aria-live="polite">{!editable?'Leitura':atLimit?'Limite de 150':term?results.length===1?'1 resultado':results.length+' resultados':''}</span>
        </div>
      </>}
    </div>
    {open&&<div className="jrc-block-list" key={term+'-'+String(only)}>
      {!results.length&&<span className="jrc-library-empty">Nenhum bloco encontrado</span>}
      {shortcuts.length>0&&<div className="jrc-essentials" role="group" aria-label="Atalhos essenciais">
        {shortcuts.map(row=>pill(row,true))}
      </div>}
      {term?results.map(row=>pill(row)):categories.map(category=>{
        const closed=!opened.includes(category);
        return <div className="jrc-block-group" key={category}>
          <button type="button" className="jrc-group-heading" aria-expanded={!closed}
            onClick={e=>{
              const heading=e.currentTarget;
              showAdvanced(true);showCategories(closed?[category]:opened.filter(name=>name!==category));
              if(closed)requestAnimationFrame(()=>heading.scrollIntoView?.({block:'nearest'}));
            }}>
            {groupName(category)}<Icon kind="down"/>
          </button>
          {!closed&&results.filter(row=>row.category===category).map(row=>pill(row))}
        </div>
      })}
    </div>}
  </section>;
}
