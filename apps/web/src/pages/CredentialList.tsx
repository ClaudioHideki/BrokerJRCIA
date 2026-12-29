import {useEffect,useRef,useState,type ReactNode} from 'react';
import {customOrigin,isCustomAuth,ksys,presetFor} from './CredentialPresets.js';

export type Credential={id:string;name:string;type:string;status:'ACTIVE'|'REVOKED';revision:number;keyVersion:number;fingerprint:string;metadata?:Record<string,unknown>;lastTestedAt:string|null;updatedAt:string;createdAt?:string};

const services:Record<string,string>={HTTP_HEADER:'Cabeçalho HTTP',BEARER:'Token de API',BASIC:'Usuário e senha',POSTGRES:'PostgreSQL',MYSQL:'MySQL',AI_PROVIDER:'Inteligência artificial',GENERIC_JSON:'Personalizada'};
const normalize=(value:string)=>value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu,'').replace(/[-\s]+/gu,'');
const service=(item:Credential)=>isCustomAuth(item)
  ?customOrigin(item)===ksys?'KSYS · Autenticação JSON':'Autenticação personalizada · JSON'
  :presetFor(item)?.service??(item.type==='AI_PROVIDER'&&item.metadata?.openaiModel?'OpenAI':services[item.type]??item.type);
const formatDate=(value:string)=>new Date(value).toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric'});
const verified=(item:Credential)=>item.type==='AI_PROVIDER'&&item.metadata?.openaiModel&&item.lastTestedAt;
function SymbolIcon({type}:{type:string}){
 const paths:Record<string,string>={
  ai:'M10 3Q10 11 2 12Q10 13 10 21Q11 13 19 12Q11 11 10 3Z M19 2V8 M16 5H22',
  key:'M14 13a5.5 5.5 0 1 0-3-3L3 18V22H7V19H10V17Z M16 7h.01',
  search:'M17 10A7 7 0 1 1 3 10A7 7 0 0 1 17 10 M15 15L21 21',
  next:'M9 5L16 12L9 19', close:'M6 6L18 18M18 6L6 18', add:'M5 12H19M12 5V19',
  web:'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M2 12H22M12 2C6 7 6 17 12 22C18 17 18 7 12 2',
 };
 return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[type]}/></svg>;
}

export function CredentialList({items,editable,open,busy,loading}:{items:Credential[];editable:boolean;open:(id:string)=>void;busy:boolean;loading:boolean}){
 const [search,setSearch]=useState(''),[order,setOrder]=useState('updated'),[filter,setFilter]=useState('all');
 const list=items.filter(item=>(filter==='all'||item.status===filter)&&normalize(item.name+' '+service(item)).includes(normalize(search)))
   .sort((a,b)=>order==='name'?a.name.localeCompare(b.name,'pt-BR'):Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
 return <>
   <header className="automation-page-header vault-header">
     <div><span>SEGURANÇA</span><h1>Credenciais</h1>
       <p>Gerencie as conexões do Flow desta empresa.</p></div>
     {editable&&<button type="button" className="vault-create" disabled={busy} onClick={()=>open('new')}><SymbolIcon type="add"/>Criar credencial</button>}
   </header>
   <div className="vault-toolbar">
     <label><SymbolIcon type="search"/><input type="search" aria-label="Buscar credenciais" placeholder="Buscar credenciais" value={search} onChange={event=>setSearch(event.target.value)}/></label>
     <select aria-label="Ordenar por" value={order} onChange={event=>setOrder(event.target.value)}>
       <option value="updated">Última atualização</option><option value="name">Nome de A a Z</option>
     </select>
     <select aria-label="Filtrar por status" value={filter} onChange={event=>setFilter(event.target.value)}>
       <option value="all">Todos os status</option><option value="ACTIVE">Ativas</option><option value="REVOKED">Revogadas</option>
     </select>
   </div>
   {loading?<p>Carregando credenciais…</p>:list.length?<ul className="vault-rows" aria-label="Credenciais salvas">
     {list.map(item=><li key={item.id}>
       <button type="button" className="vault-row" aria-label={'Abrir '+item.name} onClick={()=>open(item.id)}>
         <span className="vault-icon"><SymbolIcon type={item.type==='AI_PROVIDER'?'ai':'web'}/></span>
         <span className="vault-description"><strong>{item.name}</strong><small>{service(item)} · Atualizada em {formatDate(item.updatedAt)}</small></span>
         <span className={'vault-state '+(item.status==='REVOKED'?'revoked':verified(item)?'verified':'')}>{item.status==='REVOKED'?'Revogada':verified(item)?'Acesso verificado':'Salva'}</span>
         <SymbolIcon type="next"/>
       </button>
     </li>)}
   </ul>:<div className="vault-empty">
     <span className="vault-icon"><SymbolIcon type={items.length?'search':'key'}/></span>
     <h2>{items.length?'Nenhuma credencial encontrada':'Nenhuma credencial cadastrada'}</h2>
     {items.length?<button type="button" onClick={()=>{setSearch('');setFilter('all');}}>Limpar filtros</button>:editable&&<p>Comece com OpenAI, Bem-te-vi, KSYS ou outra API. As chaves ficam criptografadas por empresa.</p>}
   </div>}
 </>;
}

export function CredentialDialog({item,children,busy,close,feedback}:{item?:Credential|undefined;children:ReactNode;busy:boolean;close:()=>void;feedback:ReactNode}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [panel,setPanel]=useState('Conexão');
 useEffect(()=>{
   const element=dialog.current;
   if(!element)return;
   if(element.showModal)element.showModal();else element.setAttribute('open','');
   return ()=>element.close?.();
 },[]);
 return <dialog className="vault-dialog" ref={dialog} aria-labelledby="vault-title" onCancel={event=>{event.preventDefault();if(!busy)close();}}>
   <header className="vault-title">
     <span className="vault-icon"><SymbolIcon type={item?item.type==='AI_PROVIDER'?'ai':'web':'key'}/></span>
     <div><h2 id="vault-title">{item?.name??'Criar credencial'}</h2>{item&&<small>{service(item)}</small>}</div>
     <button type="button" aria-label="Fechar" disabled={busy} onClick={close}><SymbolIcon type="close"/></button>
   </header>
   <div className={item?'vault-dialog-main vault-saved':'vault-dialog-main'}>
     {item&&<nav aria-label="Configuração da credencial">{['Conexão','Acesso','Detalhes'].map(name=>
       <button key={name} type="button" disabled={busy} aria-pressed={panel===name} onClick={()=>setPanel(name)}>{name}</button>)}</nav>}
     <div className="vault-dialog-body">
       {feedback}
       {!item||panel==='Conexão'?children:panel==='Detalhes'?<dl className="vault-fields">
         <dt>Serviço</dt><dd>{service(item)}</dd>
         {item.createdAt&&<><dt>Criada em</dt><dd>{new Date(item.createdAt).toLocaleString('pt-BR')}</dd></>}
         <dt>Atualizada em</dt><dd>{new Date(item.updatedAt).toLocaleString('pt-BR')}</dd>
         <dt>Revisão</dt><dd>{item.revision}</dd>
         <dt>Última verificação</dt><dd>{item.lastTestedAt?new Date(item.lastTestedAt).toLocaleString('pt-BR')+(['HTTP_HEADER','BASIC','BEARER'].includes(item.type)?' · somente local':''):'Ainda não verificada'}</dd>
       </dl>:<section><h3>Acesso da empresa</h3>
         <p>O Flow usa esta credencial somente na empresa atual. Proprietários e administradores podem atualizar ou revogar a chave.</p>
         <p>O valor salvo permanece oculto, inclusive para administradores.</p></section>}
     </div>
   </div>
 </dialog>;
}
