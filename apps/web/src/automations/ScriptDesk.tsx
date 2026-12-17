import { useRef, useState } from "react";
import { FlowScriptSchema, runFlowScript, readGroupedRule, type FlowNode } from "@jrc/contracts";
import "./script-desk.css";
import "./ScriptDeskFields.css";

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

type Script = ReturnType<typeof FlowScriptSchema.parse>;
type Operation = Script["op"];
const operations:Record<Operation,string> = {
  template:"Compor texto com variáveis", set:"Valor fixo",
  translate:"Traduzir opção", context:"Montar contexto",
};

function readScriptJson(raw:string):unknown {
  if (raw.length > 100000) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

function diagnostic(path: PropertyKey | undefined) {
  if (path==="variable") return "Use um nome de até 64 caracteres para a saída. Comece com uma letra, use letras sem acentos, números ou sublinhado e evite constructor e prototype.";
  if (path==="template") return "Escreva um modelo de até 1.000 caracteres com no máximo 32 referências simples, como {{nome}}.";
  if (path==="values") return "Preencha de 1 a 50 respostas, com até 250 caracteres cada.";
  if (path==="value") return "Preencha o valor fixo com até 250 caracteres.";
  return "Confira os campos da operação. Use apenas template, set, translate ou context no campo op.";
}

export function ScriptDesk({node,names,apply}:{
  node:FlowNode; names:string[]; apply?:((data:FlowNode["data"])=>void)|undefined;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [variable,setVariable] = useState("");
  const [operation,setOperation] = useState<Operation>("template");
  const [template,setTemplate] = useState("");
  const [transform,setTransform] = useState("none");
  const [values,setValues] = useState<string[]>([""]);
  const [json,setJson] = useState<string | null>(null);
  const [query,setQuery] = useState("");
  const [picker,setPicker] = useState(false);
  const [samples,setSamples] = useState<Record<string,string>>({});
  const [canDiscard,setCanDiscard] = useState(false);

  function loadFields(rule?:Script) {
    setOperation(rule?.op ?? "template");
    setVariable(rule?.variable ?? String(node.data.variable || "resultado"));
    const initial = typeof node.data.value==="string" ? node.data.value : "{{message}}";
    setTemplate(rule?.op==="template" ? rule.template : rule?.op==="set" ? rule.value : initial);
    setTransform(rule?.op==="template" ? rule.transform : "none");
    setValues(rule?.op==="translate" ? rule.values : [""]);
    setPicker(false);
    setQuery("");
    setJson(null);
  }
  function open() {
    const script=FlowScriptSchema.safeParse(node.data.scriptV1).data;
    loadFields(script);
    setSamples({});
    setCanDiscard(false);
    if(node.data.scriptV1!==undefined && !script) setJson(JSON.stringify(node.data.scriptV1,null,2));
    modal.current?.showModal();
  }

  const draft = {op:operation,variable,...(
    operation==="template" ? {template,transform} : operation==="set" ? {value:template} :
    operation==="translate" ? {values} : {}
  )};
  const candidate=json===null ? draft : readScriptJson(json);
  const validation=FlowScriptSchema.safeParse(candidate);
  const parsed=validation.data;
  const keys=parsed?.op==="context" ? ["destino","contact"] : parsed?.op==="translate" ? ["message"]
    : parsed?.op==="template" ? [...new Set(Array.from(parsed.template.matchAll(/\{\{(\w+)\}\}/g),m=>m[1]!))] : [];
  const val=(key:string)=>Object.hasOwn(samples,key)?samples[key]:undefined;
  const result=parsed ? runFlowScript(parsed,val("message")??"",val("destino")??"",val("contact")??"",val) : undefined;
  function insert(name:string) {
    const el=field.current!;
    const token="{{"+name+"}}";
    const pos=el.selectionStart;
    setTemplate(template.slice(0,pos)+token+template.slice(el.selectionEnd));
    setOperation("template");
    setPicker(false); setQuery("");
    requestAnimationFrame(()=>{el.focus(); el.setSelectionRange(pos+token.length,pos+token.length)});
  }
  return <>
    <button type="button" className="script-launch" onClick={open}>{apply?"Editar script":"Experimentar script"}</button>
    <dialog ref={modal} className="script-desk" aria-label="Editor de script" onKeyDown={e=>e.stopPropagation()} onClose={()=>setSamples({})}>
      <header><div><small>JRC FLOW · SCRIPT</small><h2>{node.label}</h2></div>
        <button type="button" aria-label="Fechar editor de script" onClick={()=>modal.current?.close()}>×</button>
      </header>
      <p>{apply?"Aplique a regra e salve o mapa para manter a alteração.":"Modo de leitura. Seus testes ficam apenas nesta janela."}</p>
      <div className="script-grid"><section>
        {json===null ? <>
          <label>Salvar resultado em<input value={variable} maxLength={64} onChange={e=>setVariable(e.target.value)}/></label>
          <label>Operação<select value={operation} onChange={e=>{setOperation(e.target.value as Operation);setPicker(false);setQuery("")}}>
            {Object.entries(operations).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          {operation==="context" ? <p>Monte um texto JSON com os valores de <code>destino</code> e <code>contact</code>. Defina as duas variáveis antes deste bloco.</p>
          : operation==="translate" ? <>
            <p>O número recebido em <code>message</code> seleciona a resposta. Se não houver correspondência, o texto original é mantido.</p>
            {values.map((value,i)=><label key={i}>Resposta da opção {i+1}
              <input maxLength={250} value={value} onChange={e=>setValues(values.map((v,j)=>i===j?e.target.value:v))}/>
            </label>)}
            <div className="script-actions">
              <button type="button" disabled={values.length>=50} onClick={()=>setValues([...values,""])}>Adicionar opção</button>
              <button type="button" disabled={values.length<=1} onClick={()=>setValues(values.slice(0,-1))}>Remover última opção</button>
            </div>
          </> : <>
            <label>{operation==="set"?"Valor fixo":"Modelo de texto"}<textarea ref={field} spellCheck={false} rows={5} maxLength={operation==="set"?250:1000} value={template} onChange={e=>setTemplate(e.target.value)}/></label>
            <button type="button" aria-expanded={picker} onClick={()=>setPicker(!picker)}>Adicionar variáveis</button>
            {picker && <section className="script-picker">
              <input type="search" aria-label="Filtrar variáveis" placeholder="Procurar" value={query} onChange={e=>setQuery(e.target.value)}/>
              {[...new Set(["message", ...names])].filter(k=>k.toLowerCase().includes(query.trim().toLowerCase())).map(k=>
                <button type="button" key={k} onClick={()=>insert(k)}>{k}</button>)}
            </section>}
            {operation==="template" ? <>
              <label>Transformar resultado<select value={transform} onChange={e=>setTransform(e.target.value)}>
                <option value="none">Manter texto</option><option value="upper">Maiúsculas</option>
                <option value="lower">Minúsculas</option><option value="trim">Remover espaços nas pontas</option>
              </select></label>
              <small>Use {"{{nome}}"} para inserir uma variável já preenchida e {"{{message}}"} para a mensagem atual. Até 32 referências.</small>
            </> : <p>O valor é salvo exatamente como escrito. Inserir uma variável muda a operação para composição de texto.</p>}
          </>}
          <div className="script-actions"><button type="button" onClick={()=>{
            setCanDiscard(true);setJson(JSON.stringify(draft,null,2));setPicker(false);
          }}>Editar JSON</button></div>
        </> : <>
          <label>Regra em JSON<textarea rows={10} maxLength={100000} spellCheck={false} value={json}
            aria-invalid={!parsed} onChange={e=>setJson(e.target.value)}/></label>
          <small>Cole apenas o objeto da regra <code>scriptV1</code>. O campo <code>variable</code> define o nome da saída.</small>
          <div className="script-actions">
            <button type="button" disabled={!parsed} onClick={()=>{if(parsed)loadFields(parsed)}}>Voltar aos campos</button>
            {canDiscard&&<button type="button" onClick={()=>setJson(null)}>Descartar edição JSON</button>}
          </div>
        </>}
        {!validation.success&&<p role="alert">{candidate===undefined?"O JSON está incompleto ou inválido. Confira chaves, aspas e vírgulas.":diagnostic(validation.error.issues[0]?.path[0])}</p>}
        <small>O Flow interpreta as operações acima sem executar JavaScript.</small>
      </section><section>
        <h3>Teste do bloco</h3><p>Use dados fictícios. Os valores de teste não são salvos.</p>
        {keys.map(k=><label key={k}>Teste · {k}<input autoComplete="off" maxLength={parsed?.op==="context"?(k==="contact"?100:250):4096}
          value={val(k)??""} onChange={e=>setSamples({...samples,[k]:e.target.value})}/></label>)}
        <h4>Resultado</h4>
        <output>{result===undefined?"Confira a regra e preencha as entradas.":result||"Texto vazio"}</output>
        {parsed&&<p>Use <code>{"{{"+parsed.variable+"}}"}</code> em um bloco posterior.</p>}
        {parsed&&result===undefined&&<small>{parsed.op==="template"?"A variável deve existir nessa etapa. O resultado aceita até 4.096 caracteres.":parsed.op==="context"?"Preencha destino e contato.":"Informe a opção recebida."}</small>}
        {!!keys.length&&<div className="script-actions"><button type="button" onClick={()=>setSamples({})}>Limpar teste</button></div>}
      </section></div>
      <footer><button type="button" onClick={()=>modal.current?.close()}>Cancelar</button>
        {apply&&<button type="button" disabled={!parsed} onClick={()=>{
          if(parsed){apply({...node.data,variable:parsed.variable,scriptV1:parsed});modal.current?.close()}
        }}>Aplicar ao bloco</button>}
      </footer>
    </dialog>
  </>;
}
