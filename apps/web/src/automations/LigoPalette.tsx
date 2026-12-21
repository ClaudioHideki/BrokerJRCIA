import { useLayoutEffect, useRef, useState } from "react";
import { references } from "./ligo-palette.js";

import {native,normalizeBlockSearch} from './block-library.js';
export {normalizeBlockSearch} from './block-library.js';
const guidance: Record<string,string> = {
  redirect:"Selecione o bloco de destino no painel. A ligação do direcionador não usa conector no mapa.",
  annotation:"Escolha cor, texto e referência visual. A nota não faz parte da conversa.",
  message:"Escreva a mensagem e confira as variáveis no texto.",
  menu:"Crie as opções e indique um destino para cada resposta.",
  input:"Escreva a pergunta, escolha a variável de resposta e verifique entradas inválidas.",
  media:"Configure a mídia e confira o tipo de arquivo. A simulação não envia anexos.",
  delay:"Defina o tempo de espera e avance o relógio na simulação.",
  "ai-generate":"Configure a instrução e a saída. Experimente com uma resposta simulada.",
  handoff:"Escolha o destino do atendimento e confira o encaminhamento simulado.",
  variable:"Escolha a variável de saída, insira campos no modelo e experimente com valores fictícios.",
  http:"Selecione método, credencial e endereço HTTPS autorizado. Configure o retorno e teste as rotas de sucesso e erro com uma resposta simulada.",
  subflow:"Selecione o fluxo de destino e confira as saídas de retorno.",
  condition:"Defina a comparação e confira os dois caminhos com valores diferentes.",
  survey:"Edite a pergunta e a variável de nota. Ligue cada uma das cinco opções a um destino.",
};
export function LigoPalette({
  catalog,
  editable,
  onAdd,
  onPreview,
  onSurvey,
  expanded = false,
  onOpenChange,
}: {
  expanded?: boolean;
  onOpenChange?: (value:boolean)=>void;
  catalog: readonly {
    type: string;
    label: string;
    version?: number;
    availability?: string;
  }[];
  editable: boolean;
  onAdd: (type: string) => void;
  onSurvey?: (() => void) | undefined;
  onPreview?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(expanded);
  const [group, setGroup] = useState("");
  const [origin, setOrigin] = useState("Chatbot");
  const [query, setQuery] = useState("");
  const term = normalizeBlockSearch(query);
  const [mode,setMode]=useState("");
  const results = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const list = results.current;
    if (!list) return;
    list.scrollTop = 0;
    const panel = list.closest<HTMLElement>(".flows-palette");
    const first = list.firstElementChild;
    if (!panel || !first) return;
    // The results and the surrounding palette scroll independently. Keep
    // keyboard focus in the search field and leave the canvas and page alone.
    panel.scrollTop = 0;
    const bounds = panel.getBoundingClientRect();
    const row = first.getBoundingClientRect();
    if (row.bottom > bounds.bottom) panel.scrollTop = Math.ceil(row.bottom - bounds.bottom) + 4;
  }, [open, origin, group, mode, query]);
  const rows = references.flatMap(([id,module,category,name])=>{
    if(module!==origin || (group&&category!==group))return [];
    const type=native[id];
    const item=module==="Chatbot"&&type?catalog.find(c=>c.version===1&&c.type===type&&(!c.availability||c.availability==="AVAILABLE")):undefined;
    const kind=item?"native":id==="JRC-024"&&onPreview?"preview":"reference";
    const aliases=type==="http"?"webhook https":type==="variable"?"variáveis modelo":"";
    if((mode&&mode!==kind)||!normalizeBlockSearch([id,category,name,aliases,item?.label].join(" ")).includes(term))return [];
    return [{id,category,name,item}];
  });
  return (
    <details
      className="ligo-palette"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary
        onClick={(e) => {
          e.preventDefault();
          setOpen(!open);
          onOpenChange?.(!open);
        }}
      >
        Referência Ligo · {references.length} blocos
      </summary>
      {open && (
        <>
          <label>
            Biblioteca de origem
            <select value={origin} onChange={(e) => { setGroup(""); setMode(""); setOrigin(e.target.value); }}>
              <option>Chatbot</option>
              <option>URA</option>
            </select>
          </label>
          {origin==="Chatbot"&&<label>Disponibilidade do bloco
            <select value={mode} onChange={e=>setMode(e.target.value)}>
              <option value="">Todos os blocos</option>
              <option value="native">Com bloco JRC</option>
              <option value="preview">Prévia</option>
              <option value="reference">Somente consulta</option>
            </select>
          </label>}
          {expanded && <label>
            Categoria de bloco
            <select value={group} onChange={e=>setGroup(e.target.value)}>
              <option value="">Todas as categorias</option>
              {Array.from(new Set(references.filter(r=>r[1]===origin).map(r=>r[2]))).map(c=><option key={c}>{c}</option>)}
            </select>
          </label>}
          <label>
            Pesquisar referência
            <input
              type="search"
              value={query}
              placeholder="Nome, categoria ou ID"
              maxLength={120}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("");
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          </label>
          <small role="status">
            {rows.length === 0
              ? "Nenhum bloco encontrado"
              : rows.length === 1
                ? "1 resultado"
                : rows.length + " resultados"}
          </small>
          <p>
            {origin === "URA"
              ? "Referência de voz. Telefonia adiada."
              : "Os atalhos inserem blocos JRC para configurar. Confira as saídas antes de salvar."}
          </p>
          <ul ref={results}>
            {rows.map(({id,category,name,item}) => {
              return (
                <li key={id}>
                  <small>
                    {category} · {id}
                  </small>
                  <strong>{name}</strong>
                  {id==="JRC-029"&&<small>Atribuir variável sem executar JavaScript</small>}
                  {item&&<details>
                    <summary>Como configurar e testar</summary>
                    <p>{guidance[item.type]}</p>
                    <p>Selecione uma saída e depois o destino, ou use Próximos passos. Salve o rascunho e teste no Playground.</p>
                  </details>}
                  {id === "JRC-024" && onPreview ? (
                    <button
                      type="button"
                      disabled={!editable}
                      onClick={onPreview}
                    >
                      Criar prévia de WhatsApp Flow
                    </button>
                  ) : item ? (
                    <button
                      type="button"
                      disabled={!editable}
                      onClick={() => {
                        if (!editable) return;
                        onAdd(item.type);
                      }}
                    >
                      Adicionar {item.label}
                    </button>
                  ) : (
                    <small>Somente consulta</small>
                  )}
                </li>
              );
            })}
          </ul>
          {origin==='Chatbot'&&onSurvey&&!term&&!mode&&!group&&catalog.some(i=>i.type==='menu'&&i.version===1&&i.availability==='AVAILABLE')&&
            <div><strong>Mais blocos JRC</strong><p>{guidance.survey}</p>
              <button type="button" disabled={!editable} onClick={()=>onSurvey()}>Adicionar pesquisa de 1 a 5</button></div>}
        </>
      )}
    </details>
  );
}
