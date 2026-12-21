import {useEffect,useRef,useState} from 'react';
import {automationNodePorts,type FlowGraph,type FlowNode} from '@jrc/contracts';

type Data=FlowNode['data'];
type Props={
 graph:FlowGraph;node:FlowNode;editable:boolean;has:(type:string)=>boolean;
 patch:(values:Partial<FlowNode>)=>void;save:(graph:FlowGraph)=>void;
 connect:(source:string,port:string,target:string)=>void;
};

export function noteInk(color:unknown) {
 if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))return '#18364d';
 const levels=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*levels[0]!+.7152*levels[1]!+.0722*levels[2]!>.179?'#000':'#fff';
}

function NoteEditor({graph,node,patch,editable}:Props){
 const modal=useRef<HTMLDialogElement>(null);
 const text=String(node.data.text??'');
 const [value,set]=useState('');
 const change=(key:string,next:string)=>{
   if(!editable)return;
   const data={...node.data,[key]:next};
   if(key==='linkedNodeId'&&!next)delete data.linkedNodeId;
   patch({data});
 };
 return <div className="jrc-manual-card">
  <small>Somente visual. Esta anotação não envia mensagens e não muda o caminho da conversa.</small>
  <label>Cor da anotação<input type="color" value={String(node.data.color??'#fff3b6')} onChange={e=>change('color',e.target.value)}/></label>
  <label>Texto da anotação<textarea rows={4} maxLength={4096} value={text} onChange={e=>change('text',e.target.value)}/></label>
  <button type="button" onClick={()=>{set(text);modal.current?.showModal()}}>Editar texto</button>
  <dialog ref={modal} aria-label="Editar anotação" className="jrc-manual-dialog">
   <label>Mensagem da anotação<textarea maxLength={4096} value={value} onChange={e=>set(e.target.value)}/></label>
   <button type="button" onClick={()=>{change('text',value);modal.current?.close()}}>Aplicar texto</button>
   <button type="button" onClick={()=>modal.current?.close()}>Cancelar</button>
  </dialog>
  <label>Referência visual<select value={String(node.data.linkedNodeId??'')} onChange={e=>change('linkedNodeId',e.target.value)}>
   <option value="">Sem referência</option>
   {graph.nodes.filter(n=>n.id!==node.id).map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
  </select></label>
 </div>;
}

export function AuthoringFields(props:Props) {
 const {graph,node,editable,patch,has,connect}=props;
 const {type,data}=node;
 const save=(d:Data)=>{if(editable)patch({data:d})};
 if(type==='annotation')return <NoteEditor {...props}/>;
 if(type==='redirect')return <div className="jrc-manual-card">
   <label>Bloco de destino<select value={graph.edges.find(e=>e.source===node.id&&e.port==='next')?.target??''}
    onChange={e=>{if(editable)connect(node.id,'next',e.target.value)}}>
    <option value="">Selecionar bloco</option>
    {graph.nodes.filter(n=>n.id!==node.id&&!['start','annotation'].includes(n.type)).map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
   </select></label>
   <small>O fluxo segue diretamente para o destino selecionado, sem desenhar uma seta de saída.</small>
 </div>;
 if(type==='delay'){
  const messages=(data.timerMessagesV1??{}) as Record<string,string>;
  return <div className="jrc-manual-card">
   <strong>Mensagens do temporizador</strong>
   <small>Deixe em branco para aguardar em silêncio. Mensagens recebidas durante a espera não reiniciam a contagem.</small>
   {Object.entries({enter:'Mensagem inicial',waiting:'Mensagem durante a espera',finish:'Mensagem final'}).map(([key,label])=>
    <label key={key}>{label}<textarea rows={2} maxLength={1000} value={messages[key]??''} onChange={e=>save({...data,timerMessagesV1:{...messages,[key]:e.target.value}})}/></label>)}
  </div>;
 }
 const capture=type==='input'&&data.captureOrigin==='text';
 if((type==='message'&&!data.jrcAttendanceProtocolVersion&&has('input'))||capture){
  const protectedCapture=capture&&(data.inputConfigVersion!==1||data.timeoutSeconds!==undefined||graph.edges.some(e=>e.source===node.id&&e.port!=='next'));
  return <div className="jrc-manual-card">
    <label><input type="checkbox" disabled={!editable||protectedCapture} checked={capture} onChange={e=>{
     if(!editable||protectedCapture)return;
     const next={...data};
     if(e.target.checked){
       const vars=new Set(graph.nodes.map(n=>n.data.variable));let name='resposta',suffix=2;
       while(vars.has(name))name='resposta'+suffix++;
       patch({type:'input',data:{...next,inputConfigVersion:1,variable:name,captureOrigin:'text'}});
     }else{
       delete next.captureOrigin;delete next.variable;delete next.inputConfigVersion;
       patch({type:'message',data:next});
     }
    }}/>Salvar resposta</label>
    <small>{protectedCapture?'A captura tem validação ou prazo. Remova essas configurações primeiro para preservar as saídas.':capture?'A próxima resposta será salva na variável escolhida.':'Ative para esperar a próxima resposta antes de continuar.'}</small>
  </div>;
 }
 return null;
}

function freePosition(nodes:FlowNode[],from:FlowNode) {
 const x=from.position.x<99650?from.position.x+280:from.position.x-280;
 let y=from.position.y;
 const dy=y>60000?-200:200;
 while(nodes.some(n=>Math.abs(n.position.x-x)<245&&Math.abs(n.position.y-y)<180))y+=dy;
 return {x,y};
}

function IdleDuration({seconds,editable,change}:{seconds:number;editable:boolean;change:(seconds:number)=>void}){
 // An existing duration outside the manual's range keeps its original unit when edited.
 const [minutes]=useState(()=>seconds%6===0&&seconds>=30&&seconds<=21600);
 const unit=minutes?60:1;
 const field=useRef<HTMLInputElement>(null);
 useEffect(()=>{
   const control=field.current;
   if(control&&control.valueAsNumber!==seconds/unit)control.value=String(seconds/unit);
 },[seconds,unit]);
 return <><label>{minutes?'Minutos para ativação':'Tempo para responder (segundos)'}
  <input ref={field} disabled={!editable} type="number" min={minutes ? 0.5 : 1} step={minutes ? 0.1 : 1} max={minutes?360:604800} defaultValue={seconds/unit}
    onBlur={e=>{if(!e.target.value||!e.target.validity.valid)e.target.value=String(seconds/unit)}}
    onChange={e=>{if(editable&&e.target.value&&e.target.validity.valid)change(Math.round(e.target.valueAsNumber*unit))}}/>
 </label><small>{minutes?'De 0,5 a 360 minutos':'Prazo original do Broker em segundos'}</small>
 </>;
}

export function ExitFields({graph,node,editable,save,patch,has}:Props) {
 const [message,setMessage]=useState('');
 const {data}=node;
 const ports=automationNodePorts(node);
 const canWait=node.type==='input'&&data.inputConfigVersion!==undefined||node.type==='menu'&&data.menuConfigVersion===2;
 const port=(name:string)=>graph.edges.find(e=>e.source===node.id&&e.port===name);
 const room=(n:number)=>graph.nodes.length+n<=150&&graph.edges.length+n<=300;
 // These shortcuts emit ordinary JRC nodes in one undoable edit. Existing branches stay attached.
 function append(exit:string,kind:'condition'|'message'|'end'){
  const previous=port(exit);
  const count=kind==='message'?2:1;
  if(!editable||!has(kind)||!room(count)||!ports.includes(exit)||(previous&&kind!=='condition')||
     (kind==='message'&&(!message.trim()||!has('end'))))return;
  const nodes=[...graph.nodes],edges=graph.edges.filter(e=>e!==previous);
  function include(type:string,label:string,parent:FlowNode,p:string,values:Data) {
   let name=label,i=2;while(nodes.some(n=>n.label===name))name=label+' '+i++;
   const added={id:crypto.randomUUID(),type,label:name,position:freePosition(nodes,parent),data:values};
   nodes.push(added);edges.push({id:crypto.randomUUID(),source:parent.id,target:added.id,port:p});
   return added;
  }
  if(kind==='condition'){
   const rule=include('condition','Regra',node,exit,{field:node.data.field,operator:'equals',value:''});
   if(previous)edges.push({...previous,source:rule.id});
  }else if(kind==='message'){
   const answer=include('message','Mensagem de escape',node,exit,{text:message.trim()});
   include('end','Encerrar',answer,'next',{});
   setMessage('');
  }else include('end','Encerrar por ociosidade',node,exit,{});
  save({...graph,nodes,edges});
 }
 const clearValidation=node.type==='input'&&data.inputConfigVersion===2&&!port('exhausted');
 if(node.type==='condition')return <div className="jrc-manual-card">
  {['in','not_in'].includes(String(data.operator))&&<small>Separe os valores por vírgula.</small>}
  <button type="button" disabled={!editable||!room(1)||!has('condition')} onClick={()=>append('no','condition')}>Adicionar regra</button>
  <small>Uma nova condição será avaliada se esta falhar. O destino anterior fica no Não da nova regra.</small>
 </div>;
 if(!canWait&&!ports.includes('exhausted'))return null;
 const timed=data.timeoutSeconds!==undefined;
 const legacySeconds=typeof data.timeoutSeconds==='number'?data.timeoutSeconds:0;

 return <>
  {canWait&&<div className="jrc-manual-card">
    <strong>Ociosidade</strong>
    <label><input type="checkbox" checked={timed} disabled={!!port('timeout')||!editable} onChange={e=>{
      if(!editable||port('timeout'))return;
      const next={...data};
      if(e.target.checked)next.timeoutSeconds=1800;else delete next.timeoutSeconds;
      patch({data:next});
    }}/>Ligar temporizador</label>
    {timed&&<>
     <IdleDuration seconds={legacySeconds} editable={editable} change={sec=>patch({data:{...data,timeoutSeconds:sec}})}/>
     <small>Respostas inválidas mantêm o prazo. Escolha um destino ou indique o encerramento.</small>
     {!port('timeout')&&has('end')&&<button type="button" disabled={!room(1)||!editable} onClick={()=>append('timeout','end')}>Encerrar por ociosidade</button>}
    </>}
  </div>}
  {ports.includes('exhausted')&&<div className="jrc-manual-card">
   <strong>Escape</strong>
   {clearValidation&&<button type="button" disabled={!editable} onClick={()=>{
    if(!editable||port('exhausted'))return;
    const next:Data={...data,inputConfigVersion:1};
    delete next.inputType;delete next.maxAttempts;delete next.errorMessage;
    patch({data:next});
   }}>Remover validação por tipo</button>}
   <small>Ao esgotar as tentativas, escolha um bloco em Sem tentativas ou adicione uma mensagem de finalização.</small>
   {!port('exhausted')&&has('message')&&has('end')&&<>
     <label>Mensagem de finalização<textarea rows={3} maxLength={1000} value={message} onChange={e=>setMessage(e.target.value)}/></label>
     <button type="button" disabled={!editable||!message.trim()||!room(2)} onClick={()=>append('exhausted','message')}>Usar mensagem de escape</button>
   </>}
  </div>}
 </>;
}
