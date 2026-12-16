import {useState} from 'react';
import type {FlowNode} from '@jrc/contracts';
import {entryId,type Branch} from './diagram-family.js';
import {readRule,simulate} from './trial.js';
import './trial.css';

const messages={
 waiting:'Aguardando resposta',end:'Conversa concluída',handoff:'Transferência simulada',
 blocked:'Verifique o destino, as saídas e as variáveis deste bloco.',limit:'Limite de passos atingido',
 timeout:'Tempo esgotado. Transferência suspensa.',unknown:'Entrega incerta. Confira antes de repetir.',
 invalid:'Limite de três tentativas atingido.',error:'Falha simulada. Transferência suspensa.'
};
export function TrialPanel({branches,close}:{branches:Branch[];close:()=>void}){
 const [answers,respond]=useState<string[]>([]);
 const [hours,setHours]=useState(true);
 const [outcome,setOutcome]=useState<'ok'|'error'|'timeout'|'unknown'>('ok');
 const [input,type]=useState('');
 const [back,scrollBack]=useState(false);
 const result=simulate(branches.map(({item})=>({root:entryId(item)??'',...item.draft.graph})),answers,{hours,outcome});
 const last=result.trace.at(-1);
 function reset(){respond([]);type('');scrollBack(false)}
 function reply(value:string){if(value.trim()){respond([...answers,value.trim()]);type('')}}
 const lines=result.trace.filter(e=>e.text||e.detail);
 return <aside className="jrc-list jrc-trial" aria-label="Simular conversa">
  <button type="button" className="jrc-x" aria-label="Fechar simulação" onClick={close}>×</button>
  <h3>Simular conversa</h3>
  <p>Desde o início · sem envios. Use dados fictícios. Fechar descarta as respostas.</p>
  <div className="trial-settings">
   <select aria-label="Horário" value={hours?'on':'off'} onChange={e=>{setHours(e.target.value==='on');reset()}}>
    <option value="on">Em horário</option><option value="off">Fora do horário</option>
   </select>
   <select aria-label="Retorno da API" value={outcome} onChange={e=>{setOutcome(e.target.value as typeof outcome);reset()}}>
    <option value="ok">API · Sucesso</option><option value="error">API · Erro</option>
    <option value="timeout">API · Timeout</option><option value="unknown">API · Incerto</option>
   </select>
  </div>
  {lines.length>2&&<button type="button" onClick={()=>scrollBack(!back)}>{back?'Ver últimas mensagens':'Ver conversa completa'}</button>}
  <div className="trial-chat" aria-live="polite">
   {(back?lines:lines.slice(-2)).map((e,i)=><div key={i}>{e.text&&<p>{e.text}</p>}{e.detail&&<b>{e.detail}</b>}</div>)}
   {result.provisional&&<small>Ordem das opções pendente de confirmação.</small>}
   <strong>{result.attempts?'Opção inválida · restam '+(3-result.attempts):messages[result.status]}</strong>
  </div>
  {result.status==='waiting'&&<>
   {result.choices.map((choice,i)=><button key={i} type="button" onClick={()=>reply(String(i+1))}>{i+1} · {choice}</button>)}
   <form onSubmit={e=>{e.preventDefault();reply(input)}}>
    <input aria-label="Resposta de teste" value={input} maxLength={100} placeholder="Resposta de teste" onChange={e=>type(e.target.value)}/>
    <button type="submit" disabled={!input.trim()}>Responder</button>
   </form>
  </>}
  <div className="trial-settings">
   <button type="button" disabled={!answers.length} onClick={()=>{respond(answers.slice(0,-1));type('')}}>Voltar</button>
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
 if(!r)return null;
 const set=(patch:object)=>change({...node.data,trial:{...r,...patch}});
 return <div className="trial-fields">
  {r.op==='post'?<p>POST · Serviço {r.service} · corpo em {r.variable}. Resposta simulada.</p>
   :r.op==='context'?<p>Gerar {r.variable} com destino e contato fictício.</p>
   :r.op==='set'||r.op==='translate'||r.op==='capture'?<>
    <strong>{r.op==='capture'?'Guardar resposta':r.op==='translate'?'Traduzir opção':'Atribuir valor'} · simulação</strong>
    <ValueField variable label="Variável de saída" value={r.variable} commit={variable=>set({variable})}/>
    {r.op==='set'&&<ValueField label="Valor do script" value={r.value} commit={value=>set({value})}/>}
    {r.op==='translate'&&r.values.map((v,i)=><ValueField key={i} label={'Resposta '+(i+1)} value={v}
     commit={replacement=>set({values:r.values.map((value,j)=>i===j?replacement:value)})}/>)}
   </>:r.op==='menu'&&r.provisional?<p>Confirme a ordem das saídas deste menu antes de usá-lo.</p>:null}
 </div>;
}
