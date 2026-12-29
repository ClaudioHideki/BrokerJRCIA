import {useId,useMemo,useRef,useState} from 'react';
import {
 countField,fieldIssue,hasSensitiveValue,keyDigits,longField,nameField,reusableFields,
 scheduleIssue,selectedDays,timeField,validName,weekdays,
} from './voice-draft-fields.js';
import './voice-draft.css';
import type {FlowGraph,FlowNode} from '@jrc/contracts';
import {VoiceTrial} from './VoiceTrial.js';
import {z} from 'zod';
import {references} from './ligo-palette.js';

// Voice designs share the graph editor, never an executable chatbot endpoint.
const profiles:Record<string,string>={
 '083':'audio','084':'speech voice language fallback','085':'variable value','086':'field compare value',
 '087':'field compare other','088':'timezone days start end','089':'description','090':'reason',
 '091':'group inputs variable','092':'description value','093':'description','094':'line destination seconds variable',
 '095':'source operation value variable','096':'center','097':'seconds','098':'queue reference attempts seconds',
 '099':'queue reference variable','100':'service method path payload responsePath variable waitSpeech seconds',
 '101':'service path payload seconds','102':'service destination speech variable',
 '103':'service destination template language payload variable','104':'service template language payload variable',
 '105':'service model prompt source variable seconds','106':'service queue template language payload variable',
 '107':'service queue speech variable','108':'service model prompt source variable seconds',
 '109':'audio seconds attempts variable','110':'speech voice language seconds attempts variable',
 '111':'audio digits terminator seconds attempts variable','112':'speech voice language digits terminator seconds attempts variable',
 '113':'audio language seconds attempts variable','114':'speech voice language seconds attempts variable',
 '119':'service assistant source reference variable','120':'service assistant source reference variable',
 '123':'service assistant prompt source variable','124':'reference source variable','125':'reference prompt variable',
 '126':'service assistant model prompt source budget variable','127':'reference source variable','128':'reference prompt variable',
 '129':'queue priority seconds payload variable','130':'queue service priority seconds payload variable',
 '131':'queue service variable','132':'service queue priority payload seconds variable',
 '133':'service reference variable','134':'line destination seconds variable','135':'group inputs variable',
 '136':'destination payload variable','137':'service ticket variable','138':'service requester subject description priority variable',
 '139':'service group variable','140':'service requester variable','141':'service ticket variable',
 '142':'service requester subject description priority variable',
};
for(const code of [115,116,117,118,121,122])
 profiles[code]='service model prompt '+(code%2?'audio':'speech voice')+' language variable';
const titles:Record<string,string>={
 audio:'Nome do áudio',speech:'Texto falado',voice:'Voz',language:'Idioma',variable:'Salvar resultado em',
 value:'Valor',field:'Variável de entrada',compare:'Comparar',other:'Outra variável',timezone:'Fuso horário',
 days:'Dias da semana',start:'Hora inicial',end:'Hora final',description:'Descrição',reason:'Motivo de encerramento',
 group:'Grupo de destino',inputs:'Variáveis de entrada',line:'Linha de origem',destination:'Destino ou variável',
 seconds:'Tempo em segundos',source:'Entrada',operation:'Operação na lista',center:'Centro de custo',
 queue:'Fila',attempts:'Tentativas',reference:'Identificador ou variável',service:'Nome da integração',
 method:'Método',path:'Caminho relativo',payload:'Dados da operação',model:'Modelo',prompt:'Instruções',
 template:'Modelo de mensagem',digits:'Quantidade de dígitos',terminator:'Tecla de término',assistant:'Agente',
 priority:'Prioridade',ticket:'Identificador do chamado',requester:'Solicitante',subject:'Assunto',
 responsePath:'Campo da resposta JSON',waitSpeech:'Mensagem de espera',
 budget:'Limite em créditos fictícios',
 fallback:'Orientação alternativa',
};
const choices:Record<string,string[]>={method:['GET','POST','PUT','PATCH'],compare:['Igual','Diferente','Maior','Menor','Contém'],
 operation:['Adicionar','Remover','Buscar','Contar'],terminator:['#','*']};
const voice=z.looseObject({
 id:z.string().regex(/^JRC-\d{3}$/).refine(id=>Object.hasOwn(profiles,id.slice(4))),
 values:z.record(z.string(),z.string().max(2000)),
 keys:z.array(z.looseObject({id:z.string().uuid(),digit:z.string().max(1),label:z.string().max(60)})).max(12)
}).refine(v=>new Set(v.keys.map(k=>k.id)).size===v.keys.length);
type V=z.infer<typeof voice>;
export function blankVoice(id:string):FlowNode['data']{
 return {sourceType:'VoiceDraft',trial:{op:'blocked'},voiceV1:voice.parse({id,values:{},keys:[]})};
}
const blocked=z.strictObject({op:z.literal('blocked')});
function read(data:FlowNode['data']){
 if(data.sourceType!=='VoiceDraft'||!blocked.safeParse(data.trial).success||
    ['blockDraftV1','n8nReview','reviewProgram','reviewBranches','reviewFixture','scriptV1','forwardService']
      .some(k=>data[k]!==undefined))return;
 return voice.safeParse(data.voiceV1).data;
}
const menu=(id:string)=>['JRC-109','JRC-110'].includes(id);
export function voicePorts(data:FlowNode['data']){
 const v=read(data);
 if(!v)return [];
 if(menu(v.id))return [...v.keys.map(k=>'dtmf-'+k.id),'error','timeout'];
 const code=Number(v.id.slice(4));
 if([90,93].includes(code))return [];
 if([86,87].includes(code))return ['yes','no'];
 if(code===88)return ['open','closed'];
 if([85,89,92,97].includes(code))return ['next'];
 return [83,84,96].includes(code)?['next','error']:['success','error','timeout'];
}
export function voiceName(data:FlowNode['data']){
 const id=read(data)?.id;
 return references.find(row=>row[0]===id)?.[3];
}
export function keyLabel(data:FlowNode['data'],port:string){
 const a=read(data)?.keys.find(k=>'dtmf-'+k.id===port);
 return a?'Tecla '+(a.digit||'?')+(a.label&&!hasSensitiveValue(a.label)?' · '+a.label:''):'Tecla a revisar';
}

const fields=(id:string)=>profiles[id.slice(4)]!.split(' ');
function title(id:string,key:string){
 if(key==='speech'&&['JRC-102','JRC-107'].includes(id))return 'Mensagem';
 if(key==='group'&&id==='JRC-135')return 'URA de destino';
 if(key==='group'&&id==='JRC-139')return 'Grupo de operadores';
 return titles[key]!;
}

function suggestions(nodes:readonly FlowNode[],current:string){
 const values=new Map<string,Set<string>>();
 for(const n of nodes){
  if(n.id===current||n.type!=='unsupported'||n.data.sourceType!=='VoiceDraft')continue;
  const draft=read(n.data);
  if(!draft)continue;
  for(const key of fields(draft.id)){
   if(!reusableFields.includes(key))continue;
   const value=draft.values[key]?.trim();
   if(!value||fieldIssue(key,value)||/[{}]|:\/\//.test(value))continue;
   const seen=values.get(key)??new Set<string>();
   seen.add(value);
   values.set(key,seen);
  }
 }
 return values;
}

function Days({value,update}:{value:string;update:(text:string)=>void}){
 const chosen=selectedDays(value);
 return <>
  <div className="voice-days" role="group" aria-label="Selecionar dias">
   {weekdays.map(day=><label key={day}>
    <input type="checkbox" checked={chosen?.includes(day)??false} disabled={!chosen} onChange={event=>{
     if(!chosen)return;
     update(weekdays.filter(d=>d===day?event.target.checked:chosen.includes(d)).join(', '));
    }}/>{day}
   </label>)}
  </div>
  {!chosen&&<p>O texto atual foi mantido. Para selecionar os dias individualmente, limpe o campo Dias da semana.</p>}
 </>;
}

type KeyRow=V['keys'][number];
function Keys({rows,save,warn}:{rows:KeyRow[];save:(next:KeyRow[])=>void;warn:(message:string)=>void}){
 const digits=rows.map(k=>k.digit);
 const used=(digit:string,index:number)=>digits.some((d,i)=>i!==index&&digit&&d===digit);
 return <>
  {rows.map((key,i)=>{
   const change=(value:Partial<KeyRow>)=>save(rows.map(old=>old.id===key.id?{...key,...value}:old));
   const safe=!hasSensitiveValue(key.label);
   return <div key={key.id} className="voice-pair">
    <label>Tecla {i+1}<select aria-label={'Tecla '+(i+1)} value={key.digit}
      aria-invalid={Boolean(key.digit&&(used(key.digit,i)||!keyDigits.includes(key.digit)))}
      onChange={e=>{
       const digit=e.target.value;
       if(used(digit,i)||digit&&!keyDigits.includes(digit)){warn('Use uma tecla diferente em cada saída.');return}
       change({digit});
      }}>
      <option value="">Selecionar</option>
      {key.digit&&!keyDigits.includes(key.digit)&&<option value={key.digit}>Revisar</option>}
      {keyDigits.map(digit=><option value={digit} key={digit} disabled={used(digit,i)}>{digit}</option>)}
    </select></label>
    <label>Descrição {i+1}<input autoComplete="off" maxLength={60} value={safe?key.label:''}
      aria-invalid={!safe} onChange={e=>{
       const label=e.target.value;
       if(label.length>60||hasSensitiveValue(label)){warn('Use uma descrição curta, sem dados de autenticação.');return}
       change({label});
      }}/></label>
    {!safe&&<p role="alert">Descrição protegida. Substitua o texto antes de continuar.</p>}
    <button type="button" onClick={()=>save(rows.filter(a=>a.id!==key.id))}>Remover tecla {i+1}</button>
   </div>;
  })}
  {(!digits.length||digits.some(d=>!keyDigits.includes(d))||new Set(digits).size!==digits.length)&&
   <p>Escolha uma tecla diferente por saída, de 0 a 9, * ou #.</p>}
  <button type="button" disabled={rows.length>=12} onClick={()=>{
   if(rows.length<12)save([...rows,{id:crypto.randomUUID(),digit:'',label:''}]);
  }}>Adicionar tecla</button>
 </>;
}

type Input=HTMLInputElement|HTMLTextAreaElement;
type Props={node:FlowNode;editable:boolean;onChange:(data:FlowNode['data'])=>void;names:string[];nodes?:readonly FlowNode[];edges?:FlowGraph['edges']};
export function VoiceDraftEditor({node,editable,onChange,names,nodes=[],edges}:Props){
 const v=read(node.data),id=useId();
 const [warning,warn]=useState('');
 const target=useRef<Input|null>(null);
 const [active,focus]=useState('');
 const reused=useMemo(()=>suggestions(nodes,node.id),[nodes,node.id]);
 if(!v||node.type!=='unsupported')return <p role="alert">Revise o tipo de voz antes de alterar os campos.</p>;
 const save=(change:Partial<V>)=>{
  if(!editable)return;
  warn('');
  onChange({...node.data,voiceV1:{...v,...change}});
 };
 const update=(key:string,value:string)=>{
  if(!editable)return false;
  const issue=fieldIssue(key,value,choices[key]);
  if(issue){warn(issue);return false}
  const values={...v.values};
  if(value)values[key]=value;
  else delete values[key];
  save({values});
  return true;
 };
 const reset=()=>{target.current=null;focus('')};
 const variables=[...new Set(names.filter(validName))];
 const insert=(name:string)=>{
  const input=target.current;
  if(!editable||!input||!input.isConnected||!active||!variables.includes(name))return;
  const bare=nameField(active);
  const start=input.selectionStart??input.value.length;
  const end=input.selectionEnd??start;
  const slot=bare?name:'{{'+name+'}}';
  if(!update(active,bare?slot:input.value.slice(0,start)+slot+input.value.slice(end)))return;
  input.focus();
  const cursor=(bare?0:start)+slot.length;
  queueMicrotask(()=>{if(input.isConnected)input.setSelectionRange(cursor,cursor)});
 };
 const namesByKey=fields(v.id);
 return <>
 {edges&&<VoiceTrial start={node.id} nodes={nodes} edges={edges} read={read}/>}
 <fieldset disabled={!editable} className="flow-config voice-design">
  <legend>URA · {voiceName(node.data)}</legend>
  <p>Projeto de voz sem telefonia ativa. Use nomes de integração e variáveis. Não cole credenciais.</p>
  {variables.length>0&&<label className="voice-insert">Inserir variável
   <select aria-label="Inserir variável" disabled={!active} value="" onChange={e=>insert(e.target.value)}>
    <option value="">{active?'Escolha uma variável':'Selecione um campo'}</option>
    {variables.map(name=><option key={name} value={name}>{name}</option>)}
   </select>
  </label>}
  {warning&&<p role="alert">{warning}</p>}
  {namesByKey.map(k=>{
   const raw=v.values[k]??'';
   const protectedValue=hasSensitiveValue(raw);
   const value=protectedValue?'':raw;
   const options=choices[k];
   const label=title(v.id,k);
   const invalid=fieldIssue(k,raw,options);
   const issue=invalid||scheduleIssue(k,v.values);
   const issueId=id+'-'+k+'-issue';
   const attrs={
    'data-voice-field':k,'aria-label':label,'aria-invalid':Boolean(issue),
    'aria-describedby':issue?issueId:undefined,value,
    onChange:(e:React.ChangeEvent<Input|HTMLSelectElement>)=>update(k,e.target.value),
   };
   const input={
    ...attrs,maxLength:longField(k)?2000:160,autoComplete:'off',
    onFocus:(e:React.FocusEvent<Input>)=>{
     if(countField(k)||timeField(k)||k==='days'||k==='timezone'||k==='responsePath')reset();
     else{target.current=e.currentTarget;focus(k)}
    },
   };
   const previous=reused.get(k);
   const type=countField(k)?'number':timeField(k)?'time':'text';
   const legacyType=type!=='text'&&value&&(invalid||timeField(k)&&!/^\d\d:\d\d$/.test(value));
   const unknownChoice=options&&value&&!options.includes(value);
   const listId=id+'-'+k+'-list';
   return <div key={k}>
    <label>{label}
     {options?<select {...attrs} onFocus={reset}>
      <option value="">Selecionar</option>
      {unknownChoice&&<option value={value}>{value} · anterior</option>}
      {options.map(o=><option key={o} value={o}>{o}</option>)}
     </select>:longField(k)?<textarea {...input} rows={3}/>:
      <input {...input} type={legacyType?'text':type} min={countField(k)?1:undefined} step={countField(k)?1:undefined}
       list={previous&&k!=='audio'?listId:undefined}/>}
    </label>
    {issue&&<p id={issueId} role="alert">{issue}</p>}
    {protectedValue&&<button type="button" onClick={()=>update(k,'')}>Limpar {label}</button>}
    {k==='days'&&<Days value={value} update={text=>update(k,text)}/>}
    {previous&&(k==='audio'?<label>Reutilizar áudio do diagrama
      <select aria-label="Reutilizar áudio do diagrama" value="" onFocus={reset} onChange={e=>{
       if(previous.has(e.target.value))update(k,e.target.value);
      }}><option value="">Selecionar áudio</option>
       {[...previous].map(name=><option key={name} value={name}>{name}</option>)}
      </select>
     </label>:<datalist id={listId}>{[...previous].map(name=><option key={name} value={name}/>)}</datalist>)}
   </div>;
  })}
  {Object.keys(v.values).some(k=>!namesByKey.includes(k))&&<p>Os campos de outra versão foram preservados.</p>}
  {menu(v.id)&&<div onFocus={reset}><Keys rows={v.keys} save={keys=>save({keys})} warn={warn}/></div>}
 </fieldset></>;
}
