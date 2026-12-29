import {useEffect,useState} from 'react';
import type {FlowGraph,FlowNode} from '@jrc/contracts';
import {fieldIssue,hasSensitiveValue,keyDigits} from './voice-draft-fields.js';
import {assign,discard,startSession,trialFor,type Session,type Voice} from './voice-trial.js';

type Props={
 start:string;
 nodes:readonly FlowNode[];
 edges:FlowGraph['edges'];
 read:(data:FlowNode['data'])=>Voice|undefined;
};
type Position={
 id:string;
 elapsed:number;
 invalid:number;
 collected:string;
 session:Session;
 answer:string;
 issue:string;
 trace:string[];
 stop:string;
};
const begin=(id:string):Position=>({id,elapsed:0,invalid:0,collected:'',trace:[],stop:'',session:startSession(),answer:'',issue:''});
const pad=['1','2','3','4','5','6','7','8','9','*','0','#'];
const positive=(s:string|undefined)=>s&&/^[1-9]\d*$/.test(s)&&Number.isSafeInteger(Number(s))?Number(s):0;

// This preview follows existing edges manually. It has neither a dispatch
// callback nor an adapter. Captures belong to one in-memory rehearsal.
export function VoiceTrial({start,nodes,edges,read}:Props){
 const [position,set]=useState<Position|null>(null);
 useEffect(()=>{set(null)},[nodes,edges,start]);
 if(!position)return <button className="voice-run" type="button" onClick={()=>set(begin(start))}>Testar este trecho da URA</button>;
 const here=position;
 const matches=nodes.filter(n=>n.id===here.id);
 const node=matches.length===1?matches[0]:undefined;
 const block=node?.type==='unsupported'?read(node.data):undefined;
 const label=node&&!hasSensitiveValue(node.label)?node.label:'Bloco a revisar';
 const value=block?.values??{};
 const delay=positive(value.seconds);
 const attempts=positive(value.attempts)||1;
 const code=block?.id;
 const menu=code==='JRC-109'||code==='JRC-110';
 const capture=code==='JRC-111'||code==='JRC-112';
 const count=positive(value.digits);
 const audio=code==='JRC-083'||code==='JRC-109'||code==='JRC-111';
 const recording=audio?'audio':'speech';
 const prompt=value[recording]?.trim();
 const keys=block?.keys??[];
 const hasInvalidKeys=!keys.length||keys.some(k=>!keyDigits.includes(k.digit)||hasSensitiveValue(k.label))
   ||new Set(keys.map(k=>k.digit)).size!==keys.length;
 function advance(port:string,event:string,seconds=0,session=here.session){
  if(port==='issue'){set({...here,issue:event});return}
  if((menu||capture)&&(port==='timeout'||port==='error'))session=discard(session,value.variable);
  const elapsed=here.elapsed+seconds;
  if(!Number.isSafeInteger(elapsed)){set({...here,stop:'Revise a duração da espera.'});return}
  if(port==='stop'){set({...begin(here.id),elapsed,trace:here.trace,stop:event});return}
  const retry=port==='retry';
  const dest=retry?[{target:here.id}]:edges.filter(e=>e.source===here.id&&e.port===port);
  const trace=[...here.trace,label+' · '+event];
  const stop=dest.length>1?'Mais de um destino para esta saída. Revise as ligações.':
   !dest.length?'Saída sem destino. Ligue esta opção a outro bloco.':
   trace.length>=60?'Limite de 60 passos. Confira possíveis ciclos.':'';
  set({...begin(stop?here.id:dest[0]!.target),session,trace,elapsed,stop});
 }
 function press(digit:string){
  const save=(text:string)=>assign(here.session,value.variable,text);
  const finish=(digits:string)=>advance('success','Coleta concluída',0,save(digits));
  if(menu){
   const key=keys.find(k=>k.digit===digit);
   if(key){advance('dtmf-'+key.id,'Opção reconhecida',0,save(digit));return}
  }else if(capture){
   if(digit===value.terminator&&here.collected.length>0){finish(here.collected);return}
   if(/^\d$/.test(digit)){
    if(here.collected.length+1===count)finish(here.collected+digit);
    else set({...here,collected:here.collected+digit});
    return;
   }
  }
  if(here.invalid+1>=attempts)advance('error','Tecla inválida');
  else set({...here,collected:'',invalid:here.invalid+1});
 }
 function controls(){
  if(here.stop)return <p>{here.stop}</p>;
  if(!node)return <p>Destino ausente ou repetido. Confira o desenho.</p>;
  if(!block)return <p>Confira o rascunho de voz antes de continuar.</p>;
  if(code==='JRC-090')return <p>Fim da simulação. {value.reason&&!fieldIssue('reason',value.reason)&&value.reason}</p>;
  if(value.seconds&&!delay)return <p>Revise o tempo em segundos.</p>;
  if(code==='JRC-097')return delay?<button type="button" onClick={()=>advance('next','Espera',delay)}>
   Avançar {delay} {delay===1?'segundo':'segundos'}</button>:<p>Informe a duração da espera.</p>;
  if(code==='JRC-089')return <button type="button" onClick={()=>advance('next','Direcionador')}>Seguir destino</button>;
  if(menu||capture||code==='JRC-083'||code==='JRC-084'){
   if(menu&&hasInvalidKeys)return <p>Configure as teclas com valores válidos e distintos.</p>;
   if(capture&&(!count||count>64||(value.terminator&&!['*','#'].includes(value.terminator))))
    return <p>Para o teste, configure de 1 a 64 dígitos e revise a tecla de término.</p>;
   if(!prompt||fieldIssue(recording,prompt))return <p>Confira {audio?'o nome do áudio':'o texto falado'}.</p>;
   if(value.attempts&&!positive(value.attempts))return <p>Confira o limite de tentativas.</p>;
   if(['voice','language','fallback','variable'].some(key=>fieldIssue(key,value[key]??'')))
    return <p>Revise a locução e o nome da variável antes do teste.</p>;
   return <>
    <p>{audio?'Áudio referenciado, sem reprodução · '+prompt:prompt}</p>
    {!audio&&<small>Sem síntese · {value.voice||'voz padrão'} · {value.language||'idioma padrão'}</small>}
    {code==='JRC-084'&&value.fallback&&<p>Orientação prevista na falha · {value.fallback}</p>}
    {menu||capture?<><small>{delay?'Silêncio de '+delay+' s':'Silêncio manual sem prazo'} · {attempts} tentativa(s) para entrada inválida.</small>
     {capture&&<small>{here.collected.length} de {count} dígitos{value.terminator?' · terminar com '+value.terminator:''}</small>}
     {here.invalid>0&&<p>Tecla inválida. Restam {attempts-here.invalid} tentativa(s).</p>}
     <div role="group" className="voice-keypad" aria-label="Teclado DTMF">
      {pad.map(key=><button type="button" key={key} aria-label={'Teclar '+key} onClick={()=>press(key)}>{key}</button>)}
     </div>
     <button type="button" onClick={()=>advance('timeout','Silêncio',delay)}>Simular silêncio</button></>:<>
      <button type="button" onClick={()=>advance('next','Apresentação simulada')}>Prosseguir sem áudio</button>
      <button type="button" onClick={()=>advance('error',code==='JRC-084'&&value.fallback?
       'Falha de síntese com orientação alternativa':'Falha na apresentação')}>Simular falha</button>
     </>}
   </>;
  }
  const trial=trialFor(block,here.session,here.elapsed);
  if(typeof trial==='string')return <p>{trial}</p>;
  return <>
   <small>{trial.hint}</small>
   {trial.input&&<label>{trial.input}
    <input type={code==='JRC-088'?'datetime-local':'text'} maxLength={500} autoComplete="off" value={here.answer}
     spellCheck={false} placeholder={trial.example} onChange={e=>{
      const answer=e.target.value;
      if(hasSensitiveValue(answer)||answer.length>500)set({...here,answer:'',issue:'Use até 500 caracteres de teste, sem credenciais.'});
      else set({...here,answer,issue:''});
     }}/>
   </label>}
   {here.issue&&<p role="alert">{here.issue}</p>}
   {Object.entries(trial.actions).map(([action,text])=><button type="button" key={action} onClick={()=>{
    const out=trial.run(action,here.answer);
    advance(out.port,out.event,out.seconds,out.session);
   }}>{text}</button>)}
  </>;
 }
 return <section className="jrc-voice-trial" aria-label="Simulador de URA">
  <strong>Simulador de URA · {here.elapsed} s</strong>
  <small>Somente neste desenho, sem chamadas nem envios. Use dados fictícios. Editar o mapa encerra o teste.</small>
  <div key={here.trace.length} className="voice-step" aria-live="polite">
   <strong>{label}</strong>
   {controls()}
   {!here.stop&&block&&code!=='JRC-090'&&<button type="button" onClick={()=>advance('stop','Fim da simulação. Chamada interrompida.')}>Simular desligamento</button>}
  </div>
  {here.trace.length>0&&<details><summary>Percurso · {here.trace.length}</summary>
   <ol>{here.trace.map((event,i)=><li key={i}>{event}</li>)}</ol>
  </details>}
  <button type="button" onClick={()=>set(begin(start))}>Reiniciar simulação</button>
  <button type="button" onClick={()=>set(null)}>Fechar simulação de voz</button>
 </section>;
}
