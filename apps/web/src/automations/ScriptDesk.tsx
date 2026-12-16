import { useRef, useState } from "react";
import { FlowScriptSchema, runFlowScript, readGroupedRule, type FlowNode } from "@jrc/contracts";
import "./script-desk.css";

export function outputNames(nodes: readonly FlowNode[]) {
  const result = new Set<string>();
  for (const {data} of nodes) {
    const rule = readGroupedRule(data);
    const fields = rule?.op === "form" ? rule.fields.map(field => field.variable)
      : rule && "variable" in rule && rule.op !== "post" ? [rule.variable] : [];
    for (const v of [data.variable, data.target, data.errorVariable, ...fields]) {
      if (typeof v === "string" && /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(v) && !["constructor","prototype"].includes(v)) result.add(v);
    }
  }
  return [...result].sort();
}

export function ScriptDesk({node,names,apply}:{
  node:FlowNode; names:string[]; apply?:((data:FlowNode["data"])=>void)|undefined;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [variable,setVariable] = useState("");
  const [template,setTemplate] = useState("");
  const [transform,setTransform] = useState("none");
  const [query,setQuery] = useState("");
  const [picker,setPicker] = useState(false);
  const [samples,setSamples] = useState<Record<string,string>>({});
  const script = FlowScriptSchema.safeParse(node.data.scriptV1).data;
  const native = script?.op==="template";
  const special = script?.op==="context" || script?.op==="translate";
  const [keep,setKeep] = useState(false);
  function open() {
    setKeep(!!script && !native);
    setVariable(String(node.data.variable || "resultado"));
    setTemplate(native ? script.template : script?.op==="set" ? script.value : "{{message}}");
    setTransform(native ? script.transform : "none");
    setSamples({}); setQuery(""); setPicker(false);
    modal.current?.showModal();
  }
  const parsed = FlowScriptSchema.safeParse(keep && script ? script.op==="set"?{...script,value:template,variable}:{...script,variable} : {op:"template",variable,template,transform}).data;
  const keys = keep ? (script?.op==="context"?["destino","contact"]:script?.op==="translate"?["message"]:[])
    : [...new Set(Array.from(template.matchAll(/\{\{(\w+)\}\}/g),m=>m[1]!))].slice(0,32);
  const val = (key:string)=>Object.hasOwn(samples,key)?samples[key]:undefined;
  const result = parsed ? runFlowScript(parsed,val("message")??"",val("destino")??"",val("contact")??"",val) : undefined;
  function insert(name:string) {
    const el=field.current!;
    const token="{{"+name+"}}";
    const pos=el.selectionStart;
    setTemplate(template.slice(0,pos)+token+template.slice(el.selectionEnd));
    setPicker(false); setQuery("");
    requestAnimationFrame(()=>{el.focus(); el.setSelectionRange(pos+token.length,pos+token.length)});
  }
  return <>
    <button type="button" className="script-launch" onClick={open}>{apply?"Editar script":"Experimentar script"}</button>
    <dialog ref={modal} className="script-desk" aria-label="Editor de script" onKeyDown={e=>e.stopPropagation()}>
      <header><div><small>JRC FLOW · SCRIPT</small><h2>{node.label}</h2></div>
        <button type="button" aria-label="Fechar editor de script" onClick={()=>modal.current?.close()}>×</button>
      </header>
      <p>{apply?"Aplique a regra e salve o mapa para manter a alteração.":"Modo de leitura. Seus testes ficam apenas nesta janela."}</p>
      <div className="script-grid"><section>
        <label>Salvar resultado em<input value={variable} maxLength={64} onChange={e=>setVariable(e.target.value)}/></label>
        {script && !native && <label>Operação<select value={keep?"keep":"template"} onChange={e=>setKeep(e.target.value==="keep")}>
          <option value="keep">{special?(script.op==="context"?"Montar contexto":"Traduzir opção"):"Valor fixo"}</option>
          <option value="template">Compor texto com variáveis</option>
        </select></label>}
        {keep && special ? <p>{script.op==="context"?"Cria o JSON com destino e contato.":"Converte o número da opção na resposta cadastrada."} Para mudar a regra, escolha Compor texto.</p> :
        <>
          <label>{keep?"Valor fixo":"Modelo de texto"}<textarea ref={field} spellCheck={false} rows={6} maxLength={1000} value={template} onChange={e=>setTemplate(e.target.value)}/></label>
          <button type="button" aria-expanded={picker} onClick={()=>setPicker(!picker)}>Adicionar variáveis</button>
          {picker && <section className="script-picker">
            <input type="search" aria-label="Filtrar variáveis" placeholder="Procurar" value={query} onChange={e=>setQuery(e.target.value)}/>
            {[...new Set(["message", ...names])].filter(k=>k.toLowerCase().includes(query.trim().toLowerCase())).map(k=>
              <button type="button" key={k} onClick={()=>{setKeep(false);insert(k)}}>{k}</button>)}
          </section>}
          <label>Transformar resultado<select value={transform} onChange={e=>{setKeep(false);setTransform(e.target.value)}}>
            <option value="none">Manter texto</option><option value="upper">Maiúsculas</option>
            <option value="lower">Minúsculas</option><option value="trim">Remover espaços nas pontas</option>
          </select></label>
          <small>Ao inserir variáveis ou transformar o resultado, a operação passa a compor texto. Use {"{{nome}}"} para inserir uma variável. Até 32 referências. Sem execução de JavaScript.</small>
        </>}
        {!parsed&&<p role="alert">Verifique o nome da saída e o modelo. Comece com uma letra e use letras, números ou sublinhado.</p>}
      </section><section>
        <h3>Teste do bloco</h3><p>Use dados fictícios. Os valores de teste não são salvos.</p>
        {keys.map(k=><label key={k}>Teste · {k}<input maxLength={250} value={val(k)??""} onChange={e=>setSamples({...samples,[k]:e.target.value})}/></label>)}
        <h4>Resultado</h4>
        <output>{result===undefined?"Confira a regra e preencha as entradas.":result||"Texto vazio"}</output>
      </section></div>
      <footer><button type="button" onClick={()=>modal.current?.close()}>Cancelar</button>
        {apply&&<button type="button" disabled={!parsed} onClick={()=>{
          if(parsed){apply({...node.data,variable,scriptV1:parsed});modal.current?.close()}
        }}>Aplicar ao bloco</button>}
      </footer>
    </dialog>
  </>;
}
