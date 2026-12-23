import {useId} from 'react';
import type {FlowNode} from '@jrc/contracts';
import {z} from 'zod';
import {references} from './ligo-palette.js';

// Voice designs share the graph editor, never an executable chatbot endpoint.
const profiles:Record<string,string>={
 '083':'audio','084':'speech voice language','085':'variable value','086':'field compare value',
 '087':'field compare other','088':'timezone days start end','089':'description','090':'reason',
 '091':'group inputs variable','092':'description value','093':'description','094':'line destination seconds variable',
 '095':'source operation value variable','096':'center','097':'seconds','098':'queue attempts seconds',
 '099':'queue reference variable','100':'service method path payload variable seconds',
 '101':'service path payload seconds','102':'service destination speech variable',
 '103':'service destination template language payload variable','104':'service template language payload variable',
 '105':'service model prompt source variable','106':'service queue template language payload variable',
 '107':'service queue speech variable','108':'service model prompt source variable',
 '109':'audio seconds attempts variable','110':'speech voice language seconds attempts variable',
 '111':'audio digits terminator seconds attempts variable','112':'speech voice language digits terminator seconds attempts variable',
 '113':'audio language seconds variable','114':'speech voice language seconds variable',
 '119':'service assistant source variable','120':'service assistant source variable',
 '123':'service assistant prompt source variable','124':'reference source variable','125':'reference prompt variable',
 '126':'service assistant model prompt source variable','127':'reference source variable','128':'reference prompt variable',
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
};
const choices:Record<string,string[]>={method:['GET','POST','PUT','PATCH'],compare:['Igual','Diferente','Maior','Menor','Contém'],
 operation:['Adicionar','Remover','Buscar','Contar'],terminator:['#','*']};
const voice=z.object({
 id:z.string().regex(/^JRC-\d{3}$/).refine(id=>Object.hasOwn(profiles,id.slice(4))),
 values:z.record(z.string(),z.string().max(2000)),
 keys:z.array(z.object({id:z.string().uuid(),digit:z.string().max(1),label:z.string().max(60)})).max(12)
}).refine(v=>new Set(v.keys.map(k=>k.id)).size===v.keys.length);
type V=z.infer<typeof voice>;
export function blankVoice(id:string):FlowNode['data']{
 return {sourceType:'VoiceDraft',trial:{op:'blocked'},voiceV1:voice.parse({id,values:{},keys:[]})};
}
function read(data:FlowNode['data']){return voice.safeParse(data.voiceV1).data}
const menu=(id:string)=>['JRC-109','JRC-110'].includes(id);
export function voicePorts(data:FlowNode['data']){
 const v=read(data);
 if(!v)return [];
 if(menu(v.id))return [...v.keys.map(k=>'dtmf-'+k.id),'error','timeout'];
 const code=Number(v.id.slice(4));
 if([90,93].includes(code))return [];
 if([86,87].includes(code))return ['yes','no'];
 if(code===88)return ['open','closed'];
 if([85,89,92,96,97].includes(code))return ['next'];
 return [83,84].includes(code)?['next','error']:['success','error','timeout'];
}
export function voiceName(data:FlowNode['data']){
 const id=read(data)?.id;
 return references.find(row=>row[0]===id)?.[3];
}
export function keyLabel(data:FlowNode['data'],port:string){
 const a=read(data)?.keys.find(k=>'dtmf-'+k.id===port);
 return a?'Tecla '+(a.digit||'?')+(a.label?' · '+a.label:''):'Tecla a revisar';
}
type Props={node:FlowNode;editable:boolean;onChange:(data:FlowNode['data'])=>void;names:string[]};
export function VoiceDraftEditor({node,editable,onChange,names}:Props){
 const v=read(node.data),id=useId();
 if(!v)return <p role="alert">Revise o tipo de voz antes de alterar os campos.</p>;
 const save=(change:Partial<V>)=>{if(editable)onChange({...node.data,voiceV1:{...v,...change}})};
 const update=(key:string,value:string)=>{
  if(/bearer\s+|(?:password|secret|authorization|api[_-]?key|token)\s*["']?\s*[:=]/i.test(value))return;
  save({values:{...v.values,[key]:value}});
 };
 const digits=v.keys.map(k=>k.digit);
 return <fieldset disabled={!editable} className="flow-config"><legend>URA · {voiceName(node.data)}</legend>
  <p>Projeto de voz sem telefonia ativa. Use nomes de integração e variáveis. Não cole credenciais.</p>
  <datalist id={id}>{names.map(n=><option key={n} value={'{{'+n+'}}'}/>)}</datalist>
  {profiles[v.id.slice(4)]!.split(' ').map(k=>{
   const value=v.values[k]??'';
   const options=choices[k];
   const numeric=['seconds','attempts','digits'].includes(k);
   const label=k==='speech'&&['JRC-102','JRC-107'].includes(v.id)?'Mensagem':titles[k];
   return <label key={k}>{label}
    {options?<select value={value} onChange={e=>update(k,e.target.value)}><option value="">Selecionar</option>
     {options.map(o=><option key={o}>{o}</option>)}</select>:
     ['speech','payload','description','prompt'].includes(k)?<textarea rows={3} maxLength={2000} value={value} onChange={e=>update(k,e.target.value)}/>:
     <input value={value} maxLength={160} type={numeric?'number':['start','end'].includes(k)?'time':'text'}
      min={numeric?1:undefined} list={numeric||k==='variable'?undefined:id} onChange={e=>update(k,e.target.value)}/>}
   </label>;
  })}
  {v.values.variable&&!/^[a-zA-Z_][\w.-]{0,63}$/.test(v.values.variable)&&<p role="alert">Use um nome de variável sem chaves ou espaços.</p>}
  {menu(v.id)&&<>
   {v.keys.map((key,i)=>{
    const change=(value:Partial<typeof key>)=>save({keys:v.keys.map(old=>old.id===key.id?{...key,...value}:old)});
    return <div key={key.id}>
     <label>Tecla {i+1}<input maxLength={1} value={key.digit} onChange={e=>{if(/^[0-9*#]?$/.test(e.target.value))change({digit:e.target.value})}}/></label>
     <label>Descrição {i+1}<input maxLength={60} value={key.label} onChange={e=>change({label:e.target.value})}/></label>
     <button type="button" onClick={()=>save({keys:v.keys.filter(a=>a.id!==key.id)})}>Remover tecla {i+1}</button>
    </div>;
   })}
   {(!digits.length||digits.includes('')||new Set(digits).size!==digits.length)&&<p>Escolha uma tecla diferente por saída, de 0 a 9, * ou #.</p>}
   <button type="button" disabled={v.keys.length>=12} onClick={()=>save({keys:[...v.keys,{id:crypto.randomUUID(),digit:'',label:''}]})}>Adicionar tecla</button>
  </>}
 </fieldset>;
}
