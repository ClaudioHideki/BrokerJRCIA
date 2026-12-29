import {useState,type FormEvent} from 'react';
import {isHttpCredentialHeaderName,parseCustomAuthHeaders,parseCustomAuthJson,parseHttpCredentialBaseUrl} from '@jrc/contracts';
import type {Credential} from './CredentialList.js';
import {dualHeaderOrigin,httpDestination,isCustomAuth,isHttpKind,legacyAuth} from './CredentialPresets.js';

const apiExample=JSON.stringify({headers:{
  'X-API-Key':'CHAVE_DA_API',
  'X-Tenant-ID':'ID_DA_EMPRESA',
}},null,2);
const pairExample=JSON.stringify({headers:{
  Authorization:'Bearer TOKEN_DA_API',
  'Authorization-Bemtevi':'Bearer TOKEN_DA_EMPRESA',
}},null,2);

type AuthSecret=
  |{type:'BEARER';secret:{token:string}}
  |{type:'BASIC';secret:{username:string;password:string}}
  |{type:'HTTP_HEADER';secret:{name:string;value:string}|{headers:Record<string,string>}};
export type SubmitHttpAuth=(input:AuthSecret&{
  name:string;origin:string;baseUrl:string|undefined;existing:Credential|undefined;
})=>Promise<boolean>;
type Props={busy:boolean;submit:SubmitHttpAuth};

// Clear detached native controls too, including a change of tenant or of authentication method.
function clearOnDetach(field:HTMLInputElement|HTMLTextAreaElement|null){
  if(field)return ()=>{field.value='';};
}
function take(form:HTMLFormElement,name:string){
  const field=form.elements.namedItem(name) as HTMLInputElement|HTMLTextAreaElement;
  const value=field.value;
  field.value='';
  return value;
}
function bearer(value:string){
  return value.trim().replace(/^Bearer[ \t]+/iu,'');
}

function Secret({label,name,busy}:{label:string;name:string;busy:boolean}){
  return <label>{label}<input ref={clearOnDetach} name={name} type="password" required autoComplete="new-password"
    autoCapitalize="none" spellCheck={false} disabled={busy} maxLength={8192} data-private="" placeholder="Cole o valor"/></label>;
}
function JsonField({busy,pair}:{busy:boolean;pair:boolean}){
  const [visible,setVisible]=useState(false);
  return <div className="vault-code">
    <div>
      <label htmlFor="credential-json">JSON de autenticação</label>
      <button type="button" aria-controls="credential-json" disabled={busy} onClick={()=>setVisible(!visible)}>
        {visible?'Ocultar JSON':'Mostrar JSON'}
      </button>
    </div>
    <textarea ref={clearOnDetach} id="credential-json" name="json" rows={6} maxLength={32768} required autoCapitalize="none" spellCheck={false}
      autoComplete="off" autoCorrect="off" disabled={busy} data-private="" className={visible?'':'is-masked'}
      placeholder={pair?pairExample:apiExample} aria-describedby="credential-json-hint"/>
    <small id="credential-json-hint">{pair?'Cole o objeto headers com os dois tokens Bearer.':
      'Use um objeto headers com até 12 cabeçalhos de autenticação.'}</small>
  </div>;
}

export function HttpAuthForm({custom,existing,items=[],busy,submit}:Props&{
  custom:boolean;existing?:Credential;items?:Credential[];
}){
  const legacy=existing&&legacyAuth(existing);
  const [kind,setKind]=useState(existing?.type??'');
  const [useJson,setUseJson]=useState(custom&&legacy!=='pair');
  const [jsonRevision,setJsonRevision]=useState(0);
  const [error,setError]=useState('');
  const destination=existing&&httpDestination(existing);
  if(existing&&!destination)return <p role="alert">Confira o destino permitido desta credencial.</p>;
  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    if(!custom&&!isHttpKind(kind)){setError('Selecione o tipo de autenticação.');return;}
    const form=event.currentTarget;
    const raw=useJson?take(form,'json'):take(form,'accessKey');
    if(useJson)setJsonRevision(value=>value+1);
    const company=legacy==='pair'&&!useJson?take(form,'companyToken'):'';
    const name=existing?existing.name:(form.elements.namedItem('displayName') as HTMLInputElement).value.trim();
    if(!name||name.length>120){setError('Informe um nome de até 120 caracteres.');return;}
    if(!existing&&items.some(item=>item.name===name)){
      setError('Esse nome já está em uso. Escolha outro nome ou abra a conexão salva.');return;
    }
    let target;
    try{
      target=destination??parseHttpCredentialBaseUrl((form.elements.namedItem('baseUrl') as HTMLInputElement).value);
    }catch{
      setError('Informe uma URL base HTTPS pública, sem credenciais, parâmetros ou fragmentos.');return;
    }
    let auth:AuthSecret;
    if(custom){
      try{
        const headers=useJson?parseCustomAuthJson(raw,[target.origin]):parseCustomAuthHeaders({
          headers:{authorization:'Bearer '+bearer(raw),'authorization-bemtevi':'Bearer '+bearer(company)},
        },[target.origin]);
        auth={type:'HTTP_HEADER',secret:{headers}};
      }catch{
        setError(target.origin===dualHeaderOrigin
          ?useJson?'Use Authorization e Authorization-Bemtevi dentro de headers, com dois tokens Bearer diferentes.'
            :'Cole dois tokens válidos e diferentes, um para a API e outro para a empresa.'
          :'Confira o JSON. Use um objeto headers com até 12 cabeçalhos de autenticação, sem duplicatas.');
        return;
      }
    }else if(kind==='BEARER'){
      const token=bearer(raw);
      if(!/^[!-~]+$/u.test(token)){setError('Confira o token da API. Use apenas o valor, sem espaços.');return;}
      auth={type:kind,secret:{token}};
    }else if(kind==='HTTP_HEADER'){
      const header=legacy==='token'?'token':(form.elements.namedItem('headerName') as HTMLInputElement).value.trim();
      const value=raw.trim();
      if(!isHttpCredentialHeaderName(header)||!/^[ -~]+$/u.test(value)){
        setError('Confira o cabeçalho de autenticação e seu valor. Exemplos de nome incluem token e X-API-Key.');return;
      }
      auth={type:kind,secret:{name:header,value}};
    }else if(kind==='BASIC'){
      const username=take(form,'username').trim();
      if(!username||username.includes(':')||!raw.trim()||/[\u0000-\u001f\u007f]/u.test(username+raw)){
        setError('Confira o usuário e a senha da API.');return;
      }
      auth={type:kind,secret:{username,password:raw}};
    }else return;
    setError('');
    void submit({name,origin:target.origin,baseUrl:target.baseUrl,existing,...auth});
  }
  return <section className="openai-credentials vault-custom">
    {!existing?<><h2>{custom?'Autenticação personalizada':'Conectar API HTTP'}</h2>
      <p>O Flow só usará a credencial na URL base e nos caminhos abaixo dela.</p>
    </>:<div className="credential-origin"><span>{destination?.baseUrl?'URL base':'Domínio'}</span> {destination?.baseUrl??destination?.origin}</div>}
    {legacy==='pair'&&<div role="group" aria-label="Como preencher" className="vault-mode">
      {['Tokens','Colar JSON'].map((mode,i)=><button key={mode} type="button" aria-pressed={Boolean(i)===useJson}
        disabled={busy} onClick={()=>{setUseJson(Boolean(i));setError('');}}>{mode}</button>)}
    </div>}
    <form onSubmit={save} autoComplete="off">
      {!existing&&<>
        <label>Nome da credencial<input name="displayName" required maxLength={120} disabled={busy} placeholder="Ex. Meu ERP"/></label>
        <label>URL base<input name="baseUrl" required type="url" maxLength={2048} disabled={busy} spellCheck={false}
          autoCapitalize="none" placeholder="https://api.empresa.com/v1"/></label>
        {!custom&&<label className={kind==='BEARER'?'':'vault-full'}>Autenticação
          <select name="auth" required value={kind} disabled={busy} onChange={event=>{setKind(event.target.value);setError('');}}>
            <option value="" disabled>Selecione o tipo</option>
            <option value="BEARER">Bearer · Token</option>
            <option value="HTTP_HEADER">Chave em cabeçalho</option>
            <option value="BASIC">Basic Auth · Usuário e senha</option>
          </select>
        </label>}
      </>}
      {useJson?<JsonField key={jsonRevision} busy={busy} pair={legacy==='pair'}/>:
        legacy==='pair'?<>
          <Secret label="Token da API" name="accessKey" busy={busy}/>
          <Secret label="Token Bemtevi da empresa" name="companyToken" busy={busy}/>
          <small>O Broker adiciona o prefixo Bearer e salva os dois tokens na mesma credencial.</small>
        </>:kind==='BEARER'||legacy==='token'?
          <Secret key={kind} label="Token da API" name="accessKey" busy={busy}/>:
        kind==='HTTP_HEADER'?<>
          <label>Nome do cabeçalho<input name="headerName" required maxLength={64} disabled={busy} spellCheck={false}
            autoCapitalize="none" placeholder="Ex. token ou X-API-Key"/></label>
          <Secret key={kind} label="Valor do cabeçalho" name="accessKey" busy={busy}/>
        </>:kind==='BASIC'?<>
          <label>Usuário<input ref={clearOnDetach} name="username" required maxLength={1024} disabled={busy}
            autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="Usuário da API"/></label>
          <Secret key={kind} label="Senha" name="accessKey" busy={busy}/>
        </>:null}
      {error&&<small role="alert">{error}</small>}
      <button className="flows-primary" disabled={busy||!custom&&!isHttpKind(kind)}>{existing?'Salvar alterações':custom?'Salvar autenticação':'Salvar API'}</button>
    </form>
  </section>;
}

export function HttpAuthConnection({item,editable,busy,submit}:Props&{item:Credential;editable:boolean}){
  const [editing,setEditing]=useState(false);
  const destination=httpDestination(item);
  if(!destination)return <p role="alert">Não foi possível confirmar o destino desta credencial.</p>;
  if(editing)return <>
    <HttpAuthForm existing={item} custom={isCustomAuth(item)} busy={busy} submit={async input=>{
      const success=await submit(input);
      if(success)setEditing(false);
      return success;
    }}/>
    <div className="flows-actions"><button type="button" disabled={busy} onClick={()=>setEditing(false)}>Cancelar</button></div>
  </>;
  return <>
    <dl className="vault-fields">
      <dt>{destination.baseUrl?'URL base':'Domínio permitido'}</dt><dd>{destination.baseUrl??destination.origin}</dd>
      <dt>{isCustomAuth(item)?'Cabeçalhos de autenticação':'Dados de acesso'}</dt>
      <dd aria-label="Valores protegidos">••••••••••••••••</dd>
    </dl>
    {editable&&<div className="flows-actions">
      <button type="button" disabled={busy} onClick={()=>setEditing(true)}>Atualizar credencial</button>
    </div>}
  </>;
}
