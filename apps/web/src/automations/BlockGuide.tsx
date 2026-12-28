import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {blockGuide} from './block-manual.js';
import {matchesBlock, normalizeBlockSearch, type LibraryBlock} from './block-library.js';
import './BlockGuide.css';

export function BlockGuide({rows,initial,close,editable,host}:{host?:ShadowRoot;rows:LibraryBlock[];initial:LibraryBlock;close:()=>void;editable:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 const article=useRef<HTMLElement>(null);
 const [query,search]=useState('');
 const [row,select]=useState(initial);
 useEffect(()=>{
   const el=ref.current!;
   const previous=(host??document).activeElement;
   if(el.showModal)el.showModal();else el.setAttribute('open','');
   return ()=>{el.close?.();if(previous instanceof HTMLElement&&previous.isConnected)previous.focus()};
 },[host]);
 const term=normalizeBlockSearch(query);
 const found=rows.filter(r=>matchesBlock(r,term));
 const guide=blockGuide(row);
 function open(next:LibraryBlock){select(next);if(article.current)article.current.scrollTop=0;}
 return createPortal(<dialog className="jrc-flow-book" ref={ref} aria-label="Manual do Flow JRC"
   onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close()}}}
   onClick={e=>e.stopPropagation()}>
   <header><div><b>JRC</b> Manual do Flow</div><button type="button" onClick={close} aria-label="Fechar manual">Voltar ao mapa ×</button></header>
   <div className="guide-columns">
    <nav aria-label="Índice do manual">
      <input type="search" aria-label="Procurar no manual" placeholder="Procurar no manual" value={query}
       onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&found.length===1){e.preventDefault();open(found[0]!)}}}/>
      <div key={term}>{found.length===0&&<p>Nenhum bloco encontrado.</p>}
       {found.map(r=><button type="button" key={r.id} aria-label={r.category+' '+r.name} aria-current={r.id===row.id} onClick={()=>open(r)}>
        <small>{r.category}</small>{r.name}</button>)}
      </div>
    </nav>
    <article ref={article} tabIndex={0} aria-live="polite">
      <small>{row.category}</small>
      <h2>{row.name}</h2>
      <strong className="guide-access">{!row.type?'Somente consulta':row.preview?'Prévia no Playground':!editable?'Acesso de leitura':row.draft?'Rascunho sem execução':'Disponível no editor'}</strong>
      {row.type&&<p>{row.hint}</p>}
      <h3>{row.type?'Como configurar':'Disponibilidade'}</h3>
      <ol>{guide.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
      {guide.example&&<><h3>Exemplo em JSON</h3><pre><code>{guide.example}</code></pre></>}
      <aside><b>{row.type?'Como testar':'Limite atual'}</b><p>{guide.verify}</p></aside>
      {row.type&&!row.draft&&<details><summary>Como montar e salvar um bot</summary><p>Em Flows e automações, escolha Criar bot e Do zero. Para reaproveitar um arquivo do Broker, escolha Importar JSON e confira a prévia.</p><p>Em Blocos, selecione o tipo e dê um nome ao bloco. Ligue as saídas. Variáveis recebem nomes sem chaves e são lidas no texto com {'{{nome}}'}. Salve o mapa e teste o rascunho antes de publicar. O vínculo com a caixa é uma etapa separada.</p></details>}
    </article>
   </div>
 </dialog>,host??document.body);
}
