import {useEffect,useRef,useState} from 'react';
import type {ApiClient} from '../api/client.js';
import {ApiClientError} from '../api/client.js';
import './flow-authors.css';

type Permission='READ'|'EDIT'|'PUBLISH';
interface Member {userId:string;email:string;permission:Permission;revision:number}
const route='/v1/automations/authors';
export function FlowAuthors({client}:{client:ApiClient}){
 const [open,setOpen]=useState(false);
 return <div className="flow-authors">
   <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>Permissões do Flow</button>
   {open&&<Operators client={client}/>}
 </div>;
}
function Operators({client}:{client:ApiClient}){
 const [rows,setRows]=useState<Member[]>([]),[busy,setBusy]=useState(true),[notice,setNotice]=useState(''),[reload,setReload]=useState(0);
 const [selected,setSelected]=useState(''),[permission,setPermission]=useState<Permission>('READ');
 const request=useRef<AbortController|null>(null);
 const member=rows.find(current=>current.userId===selected);
 function choose(user:Member|undefined){
   setSelected(user?.userId??'');setPermission(user?.permission??'READ');setNotice('');
 }
 useEffect(()=>{
   const controller=new AbortController();request.current=controller;
   setBusy(true);setRows([]);choose(undefined);
   void client.request<{data:Member[]}>(route,{signal:controller.signal}).then(({data})=>{
     if(controller.signal.aborted)return;
     setRows(data);choose(data[0]);if(!data.length)setNotice('Nenhum operador ativo nesta empresa.');
   }).catch(()=>{if(!controller.signal.aborted)setNotice('Não foi possível carregar os operadores.');})
     .finally(()=>{if(!controller.signal.aborted)setBusy(false)});
   return ()=>{request.current?.abort()};
 },[client,reload]);
 async function save(){
   if(busy||!member||permission===member.permission)return;
   const controller=new AbortController();request.current=controller;
   setBusy(true);setNotice('');
   try{
     const result=await client.request<Pick<Member,'permission'|'revision'>>(route,{method:'PUT',signal:controller.signal,
       body:JSON.stringify({userId:member.userId,permission,expectedRevision:member.revision})});
     if(controller.signal.aborted)return;
     setRows(previous=>previous.map(row=>row.userId===member.userId?{...row,...result}:row));
     setNotice('Acesso salvo.');
   }catch(error){
     if(!controller.signal.aborted)setNotice(error instanceof ApiClientError&&error.status===409
       ?'Outro administrador alterou o acesso. Atualize a lista e confira antes de salvar.'
       :'Não foi possível confirmar a alteração. Atualize a lista.');
   }finally{if(!controller.signal.aborted)setBusy(false)}
 }
 return <section aria-label="Acesso dos operadores" className="flow-author-card">
   <h2>Acesso dos operadores</h2>
   <p>Vale para todos os bots desta empresa. Só administradores e proprietários podem vincular caixas e gerenciar integrações.</p>
   {member&&<div className="flow-author-fields">
     {rows.length>1&&<label>Operador<select disabled={busy} value={selected} onChange={e=>choose(rows.find(row=>row.userId===e.target.value))}>
       {rows.map(row=><option value={row.userId} key={row.userId}>{row.email}</option>)}
     </select></label>}
     <label>{member.email}<select disabled={busy} value={permission} onChange={e=>{setNotice('');setPermission(e.target.value as Permission)}}>
       <option value="READ">Consultar</option><option value="EDIT">Criar, editar e testar</option><option value="PUBLISH">Criar, editar, testar e publicar</option>
     </select></label>
     <button type="button" className="flows-primary" disabled={busy||member.permission===permission} onClick={()=>void save()}>Salvar acesso</button>
   </div>}
   {permission==='PUBLISH'&&member&&<p>O operador poderá publicar versões que afetam atendimentos reais.</p>}
   <button type="button" onClick={()=>setReload(v=>v+1)} disabled={busy}>Atualizar lista</button>
   <span role="status">{busy?'Aguarde…':notice}</span>
 </section>;
}
