import type {ApiClient} from '../api/client.js';
import {FlowBehaviorSchema,type GroupResult} from '@jrc/contracts';
import {useState,useEffect} from 'react';
import type {FlowNode} from '@jrc/contracts';
import {entryId,type Branch} from './diagram-family.js';
import {readRule,simulate} from './trial.js';
import './trial.css';

const messages={
 expired:'Sessão encerrada por inatividade',waiting:'Aguardando resposta',end:'Conversa concluída',handoff:'Transferência simulada',
 blocked:'Verifique o destino, as saídas e as variáveis deste bloco.',limit:'Limite de passos atingido',
 timeout:'Tempo esgotado. Transferência suspensa.',unknown:'Entrega incerta. Confira antes de repetir.',
 invalid:'Limite de três tentativas atingido.',error:'Falha simulada. Transferência suspensa.'
};
export function TrialPanel({branches,close,client}:{branches:Branch[];close:()=>void;client?:ApiClient|undefined}){
 const [point,choose]=useState('');
 const [agentsOnline,setAgentsOnline]=useState<boolean>();
 const checkAgents=branches.some(({item})=>item.draft.graph.nodes.some(n=>{
  const rule=readRule(n.data);
  return rule?.op==='handoff'&&rule.checkOnline;
 }));
 const entries=branches.map(({item})=>{
  const {nodes,edges}=item.draft.graph;
  const next=(id:string)=>nodes.find(n=>n.id===edges.find(e=>e.source===id&&e.port==='next')?.target);
  return {item,options:nodes.map((node,i)=>{
   const rule=readRule(node.data);
   const ctx=rule?.op==='set'&&rule.variable==='destino'?next(node.id):undefined;
   const post=ctx&&readRule(ctx.data)?.op==='context'?next(ctx.id):undefined;
   const api=post&&readRule(post.data);
   const title=api?.op==='post'?'API '+api.service+' · '+node.label:node.label;
   return {nodeId:node.id,shortcut:node.data.previewEntry===true?node.label:'',key:JSON.stringify([item.id,node.id]),title:(i+1)+' · '+title};
  })};
 });
 const selected=entries.find(e=>e.options.some(o=>o.key===point));
 const nodeId=selected?.options.find(o=>o.key===point)?.nodeId;
 const start=selected&&nodeId?{diagramId:selected.item.id,nodeId}:undefined;
 const [answers,respond]=useState<string[]>([]);
 const behavior=FlowBehaviorSchema.safeParse(branches[0]?.item.draft.graph.nodes.find(n=>n.type==='start')?.data.behaviorV1).data;
 const [idleMinutes,idle]=useState<number>();
 const [mode,setMode]=useState('on');
 const [day,setDay]=useState(1);
 const [time,setTime]=useState('09:00');
 const hours=mode!=='off';
 const localTime=mode==='week'?{day,minute:Number(time.slice(0,2))*60+Number(time.slice(3))}:undefined;
 const [outcome,setOutcome]=useState<'ok'|'error'|'timeout'|'unknown'>('ok');
 const [input,type]=useState('');
 const [back,scrollBack]=useState(false);
 const [remote,setRemote]=useState<{key:string;value:GroupResult|null}>();
 const [attempt,retry]=useState(0);
 const path='/v1/automations/'+branches[0]!.item.id+'/grouped-preview';
 const body=JSON.stringify({diagrams:branches.map(({item})=>({id:item.id,revision:item.draft.revision})),answers,hours,outcome,start,idleMinutes,localTime,agentsOnline});
 const key=attempt+'-'+body;
 useEffect(()=>{
  if(!client)return;
  const controller=new AbortController();
  void client.request<GroupResult>(path,{method:'POST',body,signal:controller.signal}).then(value=>{
   if(!controller.signal.aborted)setRemote({key,value});
  }).catch(()=>{if(!controller.signal.aborted)setRemote({key,value:null})});
  return ()=>controller.abort();
 },[client,path,body,key]);
 const result=client?(remote?.key===key?remote.value:undefined):
  simulate(branches.map(({item})=>({root:entryId(item)??'',...item.draft.graph})),answers,{hours,outcome,idleMinutes,localTime,agentsOnline,...(selected&&nodeId?{start:[entryId(selected.item)??'',nodeId] as [string,string]}:{})});
 if(!result)return <aside className="jrc-list jrc-trial" aria-label="Simular conversa">
  <button type="button" className="jrc-x" aria-label="Fechar simulação" onClick={close}>×</button>
  <h3>Simular conversa</h3>
  {result===null?<><p role="alert">Não foi possível testar esta revisão no servidor. Se o mapa mudou, reabra o editor.</p>
   <button type="button" onClick={()=>retry(attempt+1)}>Tentar novamente</button>
   <button type="button" onClick={reset}>Reiniciar</button></>:<p role="status">Processando no servidor…</p>}
 </aside>;
 const last=result.trace.at(-1);
 function reset(){idle(undefined);respond([]);type('');scrollBack(false)}
 function reply(value:string){if(value.trim()){idle(undefined);respond([...answers,value.trim()]);type('')}}
 const active=branches.find(({item})=>entryId(item)===last?.root)?.item;
 const diagnostic=result.diagnostic;
 const hint=diagnostic==='empty'?'Este diagrama tem apenas o início.':
  diagnostic==='detached'?'Início sem conexão. Os outros blocos não formam uma sequência.':'';
 const retryLabel=diagnostic==='email'?'E-mail inválido':diagnostic==='phone'?'Telefone inválido':'Opção inválida';
 const lines=result.trace.filter(e=>e.text||e.detail);
 return <aside className="jrc-list jrc-trial" aria-label="Simular conversa">
  <button type="button" className="jrc-x" aria-label="Fechar simulação" onClick={close}>×</button>
  <h3>Simular conversa</h3>
  <p>{client?'Servidor JRC · HTTP simulado':'Ensaio local'} · sem envios. Use dados fictícios.</p>
  <label className="trial-entry">Começar por
   <select aria-label="Começar por" value={point} onChange={e=>{choose(e.target.value);reset()}}>
    <option value="">Início da conversa</option>
    {entries.map(({item,options})=><optgroup key={item.id} label={item.name}>
     {options.map(o=><option key={o.key} value={o.key}>{o.title}</option>)}
    </optgroup>)}
   </select>
  </label>
  {entries.flatMap(e=>e.options.filter(o=>o.shortcut).map(o=>
   <button key={o.key} type="button" className="trial-shortcut" aria-pressed={o.key===point}
    onClick={()=>{choose(point===o.key?'':o.key);reset()}}>{point===o.key?'↩ Voltar ao início':'▶ Testar trecho · '+o.shortcut}</button>))}
  {start&&<small>Trecho isolado · começa sem variáveis anteriores. Não altera a entrada do bot.</small>}
  {checkAgents&&<label className="trial-entry">Disponibilidade da equipe
   <select aria-label="Disponibilidade da equipe" value={agentsOnline===false?'offline':'online'}
    onChange={e=>{setAgentsOnline(e.target.value==='online');reset()}}>
    <option value="online">Com atendentes</option>
    <option value="offline">Sem atendentes</option>
   </select>
  </label>}
  <div className="trial-settings">
   <select aria-label="Horário" value={mode} onChange={e=>{setMode(e.target.value);reset()}}>
    <option value="on">Em horário</option><option value="off">Fora do horário</option>
    {!!behavior?.week.length&&<option value="week">Escala semanal</option>}
   </select>
   <select aria-label="Retorno da API" value={outcome} onChange={e=>{setOutcome(e.target.value as typeof outcome);reset()}}>
    <option value="ok">API · Sucesso</option><option value="error">API · Erro</option>
    <option value="timeout">API · Timeout</option><option value="unknown">API · Incerto</option>
   </select>
  </div>
  {mode==='week'&&<div className="trial-settings">
   <select aria-label="Dia da semana" value={day} onChange={e=>{setDay(Number(e.target.value));reset()}}>
    {['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map((d,i)=><option key={d} value={i+1}>{d}</option>)}
   </select>
   <input aria-label="Hora local" type="time" value={time} onChange={e=>{if(e.target.value){setTime(e.target.value);reset()}}}/>
  </div>}
  {behavior&&result.status==='waiting'&&<div className="trial-settings">
   <select aria-label="Rota de fuga" value="" onChange={e=>reply(e.target.value)}>
    <option value="">Rota de fuga</option>
    {behavior.triggers.flatMap(t=>t.words.map(w=><option key={w} value={w}>{w}</option>))}
   </select>
   <select aria-label="Inatividade" value={idleMinutes??0} onChange={e=>idle(Number(e.target.value))}>
    <option value={0}>Inatividade</option>
    {behavior.idle.map(i=><option key={i.minute} value={i.minute}>{i.minute} min</option>)}
    <option value={behavior.expire}>{behavior.expire} min · encerrar</option>
   </select>
  </div>}
  {lines.length>2&&<button type="button" onClick={()=>scrollBack(!back)}>{back?'Ver últimas mensagens':'Ver conversa completa'}</button>}
  <div className="trial-chat" aria-live="polite">
   {(back?lines:lines.slice(-2)).map((e,i)=><div key={i}>{e.text&&<p>{e.text}</p>}{e.detail&&<b>{e.detail}</b>}</div>)}
   {result.provisional&&<small>Ordem das opções pendente de confirmação.</small>}
   {hint?<div className="trial-stop" role="status"><strong>{active?.name}</strong>{hint}</div>:
    <strong>{result.attempts?retryLabel+' · restam '+(3-result.attempts):messages[result.status]}</strong>}
  </div>
  {result.status==='waiting'&&<>
   {result.choices.map((choice,i)=><button key={i} type="button" onClick={()=>reply(String(i+1))}>{i+1} · {choice}</button>)}
   <form onSubmit={e=>{e.preventDefault();reply(input)}}>
    <input aria-label="Resposta de teste" value={input} maxLength={100} placeholder="Resposta de teste" onChange={e=>type(e.target.value)}/>
    <button type="submit" disabled={!input.trim()}>Responder</button>
   </form>
  </>}
  <div className="trial-settings">
   <button type="button" disabled={!answers.length} onClick={()=>{idle(undefined);respond(answers.slice(0,-1));type('')}}>Voltar</button>
   <button type="button" onClick={reset}>Reiniciar</button>
  </div>
  <details><summary>Variáveis · {Object.keys(result.vars).length}</summary>
   {Object.entries(result.vars).map(([key,value])=><p key={key}><b>{key}</b><br/>{value}</p>)}</details>
  <details><summary>{result.trace.length} passos · {last?.title}</summary>
   <ol>{result.trace.map((e,i)=><li key={i}>{e.title}</li>)}</ol>
  </details>
 </aside>;
}
function ValueField({label,value,commit,variable=false}:{label:string;value:string;commit:(value:string)=>void;variable?:boolean}){
 const [pending,setPending]=useState<string|null>(null);
 const valid=(v:string)=>!!v.trim()&&(!variable||(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(v)&&v!=='constructor'&&v!=='prototype'));
 return <label>{label}<input maxLength={variable?64:250} value={pending??value} aria-invalid={pending!==null}
  onChange={e=>{const v=e.target.value;if(valid(v)){setPending(null);commit(v)}else setPending(v)}}
  onBlur={()=>setPending(null)}/>{pending!==null&&<small>Inválido. O valor anterior será mantido.</small>}</label>
}
export function TrialFields({node,change}:{node:FlowNode;change:(data:FlowNode['data'])=>void}){
 const r=readRule(node.data);
 const native=node.type==='variable';
 const configure=(op:string)=>{
  if(op==='simple'){const {scriptV1:_,...rest}=node.data;change(rest);return}
  const variable=String(node.data.variable||'resultado');
  const scriptV1=op==='translate'?{op,variable,values:['Sim','Não']}:op==='context'?{op,variable}:{op,variable,value:'Valor'};
  change({...node.data,variable,scriptV1});
 };
 const mode=native&&<label>Regra da variável<select value={node.data.scriptV1?r?.op:'simple'} onChange={e=>configure(e.target.value)}>
  {r?.op==='template'&&<option value="template">Script · compor texto</option>}<option value="simple">Valor ou expressão</option><option value="set">Script · valor fixo</option>
  <option value="translate">Script · traduzir resposta</option><option value="context">Script · montar contexto</option>
 </select></label>;
 if(!r)return mode||null;
 const set=(patch:object)=>{
  const script={...r,...patch};
  change(native&&'variable' in script?{...node.data,variable:script.variable,scriptV1:script}:{...node.data,trial:script});
 };
 return <div className="trial-fields">{mode}
  {r.op==='handoff'&&r.offline&&<>
   <strong>Atendimento humano</strong>
   <label><input type="checkbox" checked={!!r.checkOnline} onChange={e=>set({checkOnline:e.target.checked})}/> Checar se há atendentes online</label>
   <p>{r.checkOnline?'Sem atendentes, seguir para o bloco de escape.':'A transferência não consulta a disponibilidade.'}</p>
  </>}
  {r.op==='form'&&<>
   <strong>Formulário · {r.fields.length} perguntas</strong>
   {r.fields.map((field,i)=><details key={i}>
    <summary>{i+1} · {field.prompt}</summary>
    <ValueField label="Pergunta" value={field.prompt} commit={prompt=>set({fields:r.fields.map((f,j)=>i===j?{...f,prompt}:f)})}/>
    <p>Salvar em <b>{field.variable}</b></p>
    <p>{field.format==='text'?'Qualquer texto':(field.format==='email'?'E-mail':'Telefone')+' · até 3 tentativas'}</p>
    {field.invalid&&<small>Após três erros, seguir para o bloco de escape.</small>}
   </details>)}
  </>}
  {r.op==='capture'&&r.format&&<p>Validação · {r.format==='text'?'Qualquer texto':r.format==='email'?'E-mail':'Telefone'} · 3 tentativas</p>}
  {r.op==='template'&&<p>Salvar em <b>{r.variable}</b> · modelo de texto</p>}
  {native&&r.op==='context'&&<ValueField variable label="Variável de saída" value={r.variable} commit={variable=>set({variable})}/>}
  {r.op==='post'?<p>POST · Serviço {r.service} · corpo em {r.variable}. Resposta simulada.</p>
   :r.op==='context'?<p>Gerar {r.variable} com as variáveis destino e contact. No ensaio, o contato é fictício.</p>
   :r.op==='set'||r.op==='translate'||r.op==='capture'?<>
    <strong>{r.op==='capture'?'Guardar resposta':r.op==='translate'?'Traduzir opção':'Atribuir valor'}{native?' · motor JRC':' · simulação'}</strong>
    <ValueField variable label="Variável de saída" value={r.variable} commit={variable=>set({variable})}/>
    {r.op==='set'&&<ValueField label="Valor do script" value={r.value} commit={value=>set({value})}/>}
    {r.op==='translate'&&r.values.map((v,i)=><ValueField key={i} label={'Resposta '+(i+1)} value={v}
     commit={replacement=>set({values:r.values.map((value,j)=>i===j?replacement:value)})}/>)}
    {r.op==='translate'&&<>
     <button type="button" disabled={r.values.length>=50} onClick={()=>set({values:[...r.values,'Nova opção']})}>Adicionar resposta</button>
     <button type="button" disabled={r.values.length<=1} onClick={()=>set({values:r.values.slice(0,-1)})}>Remover última resposta</button>
    </>}
   </>:r.op==='menu'&&r.provisional?<p>Confirme a ordem das saídas deste menu antes de usá-lo.</p>:null}
 </div>;
}
