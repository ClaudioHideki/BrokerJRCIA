import { useState } from "react";
import { Link } from "react-router";
import type { AutomationDefinitionV1 as Bot, FlowNode } from "@jrc/contracts";
import { outputNames } from "./ScriptDesk.js";
import "./bot-console.css";

const sections = ["Resumo","Identidade","Canais","Atendimento humano","Comportamento","Integrações","Inteligência artificial","Fraseologia","Forks","Scripts e variáveis"] as const;
export type BotSection = typeof sections[number];
type Section=BotSection;
function destination(node:FlowNode){
  if(node.type!=="http")return "";
  const method=["GET","POST","PUT","PATCH"].find(v=>node.data.method===v)??"HTTP";
  try {
    const url=new URL(String(node.data.url));
    if(url.protocol==="https:"&&!url.username&&!url.password)return method+" · "+url.origin;
  } catch { /* A draft may still have no URL. */ }
  return method+" · revisar destino";
}
function matches(section:Section,node:FlowNode) {
  const {type,data}=node;
  switch(section) {
    case "Canais": return type==="whatsapp-flow";
    case "Atendimento humano": return type==="handoff"||type==="directory-menu"||data.sourceType==="Human";
    case "Comportamento": return ["start","menu","input","schedule","condition","switch","delay"].includes(type)||["Conditional","Form","Redirect"].includes(String(data.sourceType));
    case "Integrações": return ["http","sql","domain"].includes(type);
    case "Inteligência artificial": return type.startsWith("ai-");
    case "Fraseologia": return ["message","input","menu"].includes(type)||typeof data.text==="string";
    case "Scripts e variáveis": return type==="variable"||outputNames([node]).length>0;
    default: return false;
  }
}

export function BotConsole({initialSection="Resumo",bot,family,company,suffix,admin,identity,close,boxes,assign,simulate}:{
  initialSection?:Section|undefined;bot:Bot;family:Bot[];company:string;suffix:string;admin:boolean;identity?:(()=>void)|undefined;close:()=>void;boxes:()=>void;assign?:(()=>void)|undefined;simulate?:(()=>void)|undefined;
}) {
  const [section,setSection]=useState<Section>(initialSection);
  const [term,setTerm]=useState("");
  const [metric,setMetric]=useState("");
  const diagrams=family.filter(b=>b.organizationId===bot.organizationId);
  const entries=diagrams.flatMap(b=>b.draft.graph.nodes.map(node=>({b,node})));
  const scripts=entries.filter(({node})=>node.data.scriptV1);
  const names=outputNames(entries.map(e=>e.node));
  const api=entries.filter(({node})=>node.type==="http");
  const home="/automations/"+encodeURIComponent(bot.id);
  const list=entries.filter(({node,b})=>(metric==="Scripts"?!!node.data.scriptV1:metric==="APIs"?node.type==="http":metric==="Blocos"?true:matches(section,node))&&[node.label,b.name,destination(node),...outputNames([node])].join(" ").toLowerCase().includes(term.trim().toLowerCase()));
  const select=(name:Section)=>{setMetric("");setTerm("");setSection(name)};
  return <section className="bot-console" aria-label="Visão do bot">
    <header><div><small>{company}</small><h2>{bot.name}</h2></div>
      <Link to={home+"/edit"+suffix}>{identity?"Editar fluxo":"Abrir fluxo"}</Link>
      <button onClick={close} type="button">Voltar aos bots</button>
    </header>
    <nav aria-label="Configuração do bot">{sections.map(s=><button key={s} type="button" aria-pressed={section===s} onClick={()=>select(s)}>{s}</button>)}</nav>
    <div className="bot-console-body">
      {section==="Resumo"?<>
        <h3>Estrutura do rascunho</h3>
        <div className="bot-kpis">{([["Diagramas",diagrams.length,"Comportamento"],["Blocos",entries.length,"Comportamento"],["Scripts",scripts.length,"Scripts e variáveis"],["Variáveis de saída",names.length,"Scripts e variáveis"],["APIs",api.length,"Integrações"]] as const).map(([label,count,target])=>
          <button key={label} type="button" onClick={()=>{if(label==="Diagramas"){document.getElementById("bot-diagrams")?.focus()}else{select(target);setMetric(label)}}}><b>{count}</b>{label}</button>)}</div>
        <p>Contagem dos diagramas carregados nesta lista. <Link to={home+"/executions"}>Consultar execuções do bot</Link></p>
        <h3 tabIndex={-1} id="bot-diagrams">Mapa e diagramas</h3>
        {diagrams.map(b=><Link className="bot-row" key={b.id} to={"/automations/"+encodeURIComponent(b.id)+"/edit"+suffix}>{b.name}<small>{b.draft.graph.nodes.length} blocos · r{b.draft.revision}</small></Link>)}
      </>:section==="Identidade"?<>
        <h3>{bot.name}</h3><p>{bot.description||"Sem descrição"}</p>
        <p>Revisão {bot.draft.revision} · {bot.activeVersion?"Versão "+bot.activeVersion:"Sem versão publicada"}</p>
        {identity&&<button type="button" onClick={identity}>Editar identidade</button>}
      </>:section==="Forks"?<>
        <h3>Versões do fluxo</h3><p>O histórico permite comparar revisões. A criação de forks independentes ainda não está disponível.</p>
        <Link to={home+"/versions"+suffix}>Versões anteriores</Link>
      </>:<>
        {section==="Canais"&&<p>{simulate&&<button type="button" onClick={simulate}>Simular vínculo com caixas</button>} {assign&&<button type="button" className="assign-open" onClick={assign}>Vincular caixas</button>} <button type="button" onClick={boxes}>Caixas vinculadas e operação</button> {admin&&<Link to="/channels/meta/connect">Números da Meta</Link>}</p>}
        {section==="Integrações"&&<p>Confira o método e o domínio. Abra o bloco para revisar o endereço completo, a credencial e a resposta. A prévia usa dados simulados.</p>}
        {section==="Fraseologia"&&<p>Mensagens nos blocos do mapa. A biblioteca de frases compartilhadas ainda não está disponível.</p>}
        {section==="Scripts e variáveis"&&<p>Selecione o bloco para {identity?"editar a regra e salvar o mapa":"consultar a regra ou experimentar um script em modo de leitura"}.</p>}
        {metric&&<p>{metric} · {list.length} <button type="button" onClick={()=>setMetric("")}>Limpar seleção</button></p>}
        <input type="search" value={term} onChange={e=>setTerm(e.target.value)} aria-label="Buscar nos diagramas" placeholder="Procurar bloco, diagrama ou variável"/>
        {!list.length&&<p>Nenhum bloco correspondente nos diagramas carregados.</p>}
        {list.map(({b,node})=>{
          const params=new URLSearchParams(suffix);params.set("node",node.id);
          return <Link key={b.id+":"+node.id} className="bot-row" to={"/automations/"+encodeURIComponent(b.id)+"/edit?"+params}>
            <span>{node.data.scriptV1?"Script · ":""}{node.label}</span>
            {node.type==="http"&&<b>{destination(node)}</b>}<small>{b.name} {outputNames([node]).join(", ")}</small></Link>;
        })}
      </>}
    </div>
  </section>;
}
