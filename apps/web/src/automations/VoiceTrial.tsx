import {useEffect,useState} from 'react';
import type {FlowGraph,FlowNode} from '@jrc/contracts';
import {fieldIssue,hasSensitiveValue,keyDigits} from './voice-draft-fields.js';

type Voice={id:string;values:Record<string,string>;keys:Array<{id:string;digit:string;label:string}>};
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
 collected:number;
 trace:string[];
 stop:string;
};
const begin=(id:string):Position=>({id,elapsed:0,invalid:0,collected:0,trace:[],stop:''});
const pad=['1','2','3','4','5','6','7','8','9','*','0','#'];
const positive=(s:string|undefined)=>s&&/^[1-9]\d*$/.test(s)&&Number.isSafeInteger(Number(s))?Number(s):0;

// This preview follows existing edges manually. It has neither a dispatch
// callback nor an adapter. No audio playback, timer or entered number is stored.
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
 const transfer=code==='JRC-129'||code==='JRC-130'||code==='JRC-132';
 const audio=code==='JRC-083'||code==='JRC-109'||code==='JRC-111';
 const recording=audio?'audio':'speech';
 const prompt=value[recording]?.trim();
 const keys=block?.keys??[];
 const hasInvalidKeys=!keys.length||keys.some(k=>!keyDigits.includes(k.digit)||hasSensitiveValue(k.label))
   ||new Set(keys.map(k=>k.digit)).size!==keys.length;
 function advance(port:string,event:string,seconds=0){
  const dest=edges.filter(e=>e.source===here.id&&e.port===port);
  const elapsed=here.elapsed+seconds;
  const trace=[...here.trace,label+' · '+event];
  const stop=dest.length>1?'Mais de um destino para esta saída. Revise as ligações.':
   !dest.length?'Saída sem destino. Ligue esta opção a outro bloco.':
   !Number.isSafeInteger(elapsed)?'Revise a duração da espera.':
   trace.length>=60?'Limite de 60 passos. Confira possíveis ciclos.':'';
  set({...begin(stop?here.id:dest[0]!.target),trace,elapsed:Number.isSafeInteger(elapsed)?elapsed:here.elapsed,stop});
 }
 function press(digit:string){
  if(menu){
   const key=keys.find(k=>k.digit===digit);
   if(key){advance('dtmf-'+key.id,'Opção '+digit);return}
  }else if(capture){
   if(digit===value.terminator&&here.collected>0){advance('success','Coleta concluída');return}
   if(/^\d$/.test(digit)){
    if(here.collected+1===count)advance('success','Coleta concluída');
    else set({...here,collected:here.collected+1});
    return;
   }
  }
  if(here.invalid+1>=attempts)advance('error','Tecla inválida');
  else set({...here,collected:0,invalid:here.invalid+1});
 }
 const timeout=(text:string)=><button type="button" onClick={()=>advance('timeout',text,delay)}>{text}</button>;
 function controls(){
  if(here.stop)return <p>{here.stop}</p>;
  if(!node)return <p>Destino ausente ou repetido. Confira o desenho.</p>;
  if(code==='JRC-090')return <p>Fim da simulação.</p>;
  if(value.seconds&&!delay)return <p>Revise o tempo em segundos.</p>;
  if(code==='JRC-097')return delay?<button type="button" onClick={()=>advance('next','Espera',delay)}>
   Avançar {delay} {delay===1?'segundo':'segundos'}</button>:<p>Informe a duração da espera.</p>;
  if(code==='JRC-089')return <button type="button" onClick={()=>advance('next','Direcionador')}>Seguir destino</button>;
  if(transfer){
   if(!value.queue?.trim()||hasSensitiveValue(value.queue))return <p>Confira a fila de destino.</p>;
   return <>
    <p>Fila simulada · {value.queue}</p>
    <button type="button" onClick={()=>advance('success','Transferência simulada')}>Simular transferência aceita</button>
    <button type="button" onClick={()=>advance('error','Falha na transferência')}>Simular falha</button>
    {timeout('Simular fila sem resposta')}
   </>;
  }
  if(menu||capture||code==='JRC-083'||code==='JRC-084'){
   if(menu&&hasInvalidKeys)return <p>Configure as teclas com valores válidos e distintos.</p>;
   if(capture&&(!count||count>64||(value.terminator&&!['*','#'].includes(value.terminator))))
    return <p>Para o teste, configure de 1 a 64 dígitos e revise a tecla de término.</p>;
   if(!prompt||fieldIssue(recording,prompt))return <p>Confira {audio?'o nome do áudio':'o texto falado'}.</p>;
   if(value.attempts&&!positive(value.attempts))return <p>Confira o limite de tentativas.</p>;
   return <>
    <p>{audio?'Áudio referenciado, sem reprodução.':prompt}</p>
    {menu||capture?<><small>{delay?'Silêncio de '+delay+' s':'Silêncio manual sem prazo'} · {attempts} tentativa(s) para entrada inválida.</small>
     {capture&&<small>{here.collected} de {count} dígitos{value.terminator?' · terminar com '+value.terminator:''}</small>}
     {here.invalid>0&&<p>Tecla inválida. Restam {attempts-here.invalid} tentativa(s).</p>}
     <div role="group" className="voice-keypad" aria-label="Teclado DTMF">
      {pad.map(key=><button type="button" key={key} aria-label={'Teclar '+key} onClick={()=>press(key)}>{key}</button>)}
     </div>
     {timeout('Simular silêncio')}</>:<>
      <button type="button" onClick={()=>advance('next','Apresentação simulada')}>Prosseguir sem áudio</button>
      <button type="button" onClick={()=>advance('error','Falha na apresentação')}>Simular falha</button>
     </>}
   </>;
  }
  return <p>Apenas desenho. Este bloco não tem simulação de voz.</p>;
 }
 return <section className="jrc-voice-trial" aria-label="Simulador de URA">
  <strong>Simulador de URA · {here.elapsed} s</strong>
  <small>Somente neste desenho, sem chamadas nem envios. Use dados fictícios. Editar o mapa encerra o teste.</small>
  <div key={here.trace.length} className="voice-step" aria-live="polite">
   <strong>{label}</strong>
   {controls()}
  </div>
  {here.trace.length>0&&<details><summary>Percurso · {here.trace.length}</summary>
   <ol>{here.trace.map((event,i)=><li key={i}>{event}</li>)}</ol>
  </details>}
  <button type="button" onClick={()=>set(begin(start))}>Reiniciar simulação</button>
  <button type="button" onClick={()=>set(null)}>Fechar simulação de voz</button>
 </section>;
}
