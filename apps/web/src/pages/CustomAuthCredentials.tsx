import {useState,type FormEvent} from 'react';
import {HttpAllowedOriginSchema,parseCustomAuthHeaders,parseCustomAuthJson} from '@jrc/contracts';
import type {Credential} from './CredentialList.js';
import {availableName,customOrigin,ksys,matchesName} from './CredentialPresets.js';

const ksysName='KSYS · Helpdesk';
const ksysExample=JSON.stringify({headers:{
  Authorization:'Bearer TOKEN_DA_API',
  'Authorization-Bemtevi':'Bearer TOKEN_DA_EMPRESA',
}},null,2);
const apiExample=JSON.stringify({headers:{
  'X-API-Key':'CHAVE_DA_API',
  'X-Tenant-ID':'ID_DA_EMPRESA',
}},null,2);

export type SubmitCustomAuth=(input:{
  name:string;origin:string;headers:Record<string,string>;existing:Credential|undefined;
})=>Promise<boolean>;
type Props={busy:boolean;submit:SubmitCustomAuth};

// A detached form control can outlive the dialog or organization that created it.
function clearOnDetach(field:HTMLInputElement|HTMLTextAreaElement|null){
  if(field)return ()=>{field.value='';};
}

function take(form:HTMLFormElement,field:string){
  const control=form.elements.namedItem(field) as HTMLInputElement|HTMLTextAreaElement;
  const value=control.value;
  control.value='';
  return value;
}
function bearer(value:string){
  return 'Bearer '+value.trim().replace(/^Bearer[ \t]+/iu,'');
}

export function CustomAuthForm({helpdesk,existing,items=[],busy,open,submit}:Props&{
  helpdesk:boolean;existing?:Credential;items?:Credential[];open?:(id:string)=>void;
}){
  const [useJson,setUseJson]=useState(!helpdesk);
  const [visible,setVisible]=useState(false);
  const [error,setError]=useState('');
  const duplicate=!existing&&helpdesk&&items.find(item=>item.status==='ACTIVE'&&
    matchesName(item.name,ksysName)&&customOrigin(item)===ksys);
  if(duplicate)return <section className="openai-credentials">
    <h2>{ksysName}</h2>
    <p>Esta empresa já tem uma credencial para o Helpdesk. Abra a conexão para atualizar os tokens.</p>
    <button type="button" disabled={busy} onClick={()=>open?.(duplicate.id)}>Abrir credencial salva</button>
  </section>;
  function choose(json:boolean){
    if(busy||json===useJson)return;
    setUseJson(json);setVisible(false);setError('');
  }
  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const form=event.currentTarget;
    const raw=useJson?take(form,'json'):'';
    const api=useJson?'':take(form,'apiToken');
    const company=useJson?'':take(form,'companyToken');
    setVisible(false);
    const name=existing?existing.name:helpdesk?availableName(items,ksysName):
      (form.elements.namedItem('displayName') as HTMLInputElement).value.trim();
    if(!name||name.length>120){setError('Informe um nome de até 120 caracteres.');return;}
    if(!existing&&items.some(item=>item.name===name)){
      setError('Esse nome já está em uso. Escolha outro nome ou abra a conexão salva.');return;
    }
    const origin=existing?customOrigin(existing):helpdesk?ksys:
      (form.elements.namedItem('origin') as HTMLInputElement).value.trim().replace(/\/$/u,'');
    if(!HttpAllowedOriginSchema.safeParse(origin).success){
      setError('Informe apenas o domínio HTTPS da API, sem caminho ou parâmetros.');return;
    }
    let headers:Record<string,string>;
    try{
      headers=useJson?parseCustomAuthJson(raw,[origin]):parseCustomAuthHeaders({
        headers:{authorization:bearer(api),'authorization-bemtevi':bearer(company)},
      },[origin]);
    }catch{
      setError(origin===ksys
        ?useJson?'Use apenas Authorization e Authorization-Bemtevi dentro de headers, com dois tokens Bearer diferentes.'
          :'Cole dois tokens válidos e diferentes, um para a API e outro para a empresa.'
        :'Confira o JSON. Use um objeto headers com até 12 cabeçalhos de autenticação, sem duplicatas.');
      return;
    }
    setError('');
    void submit({name,origin,headers,existing});
  }
  return <section className="openai-credentials vault-custom">
    {!existing&&<h2>{helpdesk?ksysName:'Autenticação personalizada'}</h2>}
    {helpdesk?<div className="vault-custom-options">
      <div className="credential-origin"><span>URL</span> {ksys+'/php-helpdesk'}</div>
      <div role="group" aria-label="Como preencher" className="vault-mode">
        <button type="button" aria-pressed={!useJson} disabled={busy} onClick={()=>choose(false)}>Tokens</button>
        <button type="button" aria-pressed={useJson} disabled={busy} onClick={()=>choose(true)}>Colar JSON</button>
      </div>
    </div>:existing?<div className="credential-origin"><span>Domínio</span> {customOrigin(existing)}</div>:
      <p>Use vários cabeçalhos de autenticação em uma única conexão.</p>}
    <form key={String(useJson)} onSubmit={save} autoComplete="off">
      {!existing&&!helpdesk&&<>
        <label>Nome da credencial<input name="displayName" required maxLength={120} disabled={busy} placeholder="Ex. Meu ERP"/></label>
        <label>Domínio permitido<input name="origin" required type="url" maxLength={2048} disabled={busy} spellCheck={false}
          autoCapitalize="none" placeholder="https://api.empresa.com"/></label>
      </>}
      {useJson?<div className="vault-code">
        <div>
          <label htmlFor="credential-json">JSON de autenticação</label>
          <button type="button" aria-controls="credential-json" disabled={busy} onClick={()=>setVisible(!visible)}>
            {visible?'Ocultar JSON':'Mostrar JSON'}
          </button>
        </div>
        <textarea ref={clearOnDetach} id="credential-json" name="json" rows={6} maxLength={32768} required autoCapitalize="none" spellCheck={false}
          autoComplete="off" autoCorrect="off" disabled={busy} data-private="" className={visible?'':'is-masked'}
          placeholder={helpdesk?ksysExample:apiExample} aria-describedby="credential-json-hint"/>
        <small id="credential-json-hint">{helpdesk?'Cole o objeto headers com os dois tokens Bearer.':
          'A credencial será usada apenas no domínio informado. Para mudar o domínio, crie outra credencial.'}</small>
      </div>:<>
        <label>Token da API<input ref={clearOnDetach} name="apiToken" type="password" required autoComplete="new-password" autoCapitalize="none"
          spellCheck={false} disabled={busy} maxLength={4104} placeholder="Cole o token da API"/></label>
        <label>Token Bemtevi da empresa<input ref={clearOnDetach} name="companyToken" type="password" required autoComplete="new-password"
          autoCapitalize="none" spellCheck={false} disabled={busy} maxLength={4104} placeholder="Cole o token da empresa"/></label>
        <small>O Broker adiciona o prefixo Bearer e salva os dois tokens na mesma credencial.</small>
      </>}
      {error&&<small role="alert">{error}</small>}
      <button className="flows-primary" disabled={busy}>{existing?'Salvar alterações':helpdesk?'Salvar KSYS':'Salvar autenticação'}</button>
    </form>
  </section>;
}

export function CustomAuthConnection({item,editable,busy,submit}:Props&{item:Credential;editable:boolean}){
  const [editing,setEditing]=useState(false);
  const origin=customOrigin(item);
  if(!HttpAllowedOriginSchema.safeParse(origin).success)return <p role="alert">Não foi possível confirmar o domínio desta credencial.</p>;
  if(editing)return <>
    <CustomAuthForm existing={item} helpdesk={origin===ksys} busy={busy} submit={async input=>{
      const success=await submit(input);
      if(success)setEditing(false);
      return success;
    }}/>
    <div className="flows-actions"><button type="button" disabled={busy} onClick={()=>setEditing(false)}>Cancelar</button></div>
  </>;
  return <>
    <dl className="vault-fields">
      <dt>Domínio permitido</dt><dd>{origin}</dd>
      <dt>{origin===ksys?'Authorization e Authorization-Bemtevi':'Cabeçalhos de autenticação'}</dt>
      <dd aria-label="Valores protegidos">••••••••••••••••</dd>
    </dl>
    {editable&&<div className="flows-actions">
      <button type="button" disabled={busy} onClick={()=>setEditing(true)}>Atualizar credencial</button>
    </div>}
  </>;
}
