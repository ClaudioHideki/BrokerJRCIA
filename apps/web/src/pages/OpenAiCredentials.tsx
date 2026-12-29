import {useState,type FormEvent} from 'react';
import {isOpenAIConversationModel,isStoredOpenAIConversationModel,openAIConversationModels} from '@jrc/contracts';
import {ApiClientError} from '../api/client.js';
import './openai-credentials.css';

const endpoint='https://api.openai.com';
const modelGroups=[
  {label:'Recomendados',models:openAIConversationModels.slice(0,4)},
  {label:'Outros modelos ativos',models:openAIConversationModels.slice(4)},
];
type Existing={id:string;revision:number;model:string};
type Secret={baseUrl:string;apiKey:string};
type Submission={kind:'create';model:string;secret:Secret}
  |({kind:'rotate';secret:Secret}&Existing)
  |({kind:'test'|'model'}&Existing);
export type SubmitOpenAI=(submission:Submission)=>Promise<boolean>;
export type LoadOpenAIModels=(item:Existing)=>Promise<readonly string[]|null>;

export function openAIMessage(reason:unknown,kind:Submission['kind']|'list'){
  if(reason instanceof ApiClientError){
    switch(reason.code){
      case 'CREDENTIAL_OPENAI_INVALID':return 'Confira a URL da OpenAI, a chave e o modelo selecionado.';
      case 'CREDENTIAL_OPENAI_DEPRECATED':return 'A OpenAI anunciou a desativação deste modelo. Escolha um modelo ativo em “Alterar modelo” e revise os blocos no Flow.';
      case 'CREDENTIAL_OPENAI_TEST_FAILED':return 'Não foi possível confirmar a chave e o acesso ao modelo. Confira as permissões do projeto na OpenAI.';
      case 'CREDENTIAL_AI_POLICY_MANAGED':return 'O Broker configura os modelos desta credencial automaticamente.';
      case 'CREDENTIAL_CHANGED':
      case 'CREDENTIAL_REVOKED':return 'A credencial mudou. Atualize a página antes de continuar.';
      case 'CREDENTIAL_TEST_BUSY':
      case 'CREDENTIAL_TEST_RATE_LIMITED':return 'Aguarde um pouco antes de verificar o acesso novamente.';
    }
    if(kind==='create'&&reason.status===400&&reason.code==='INVALID_REQUEST')
      return 'O servidor recusou o cadastro. Esta versão pode não aceitar o modo simples da OpenAI. Confira a versão do Broker com o administrador.';
    if(reason.status===403)return 'Você precisa administrar esta empresa para gerenciar credenciais.';
  }
  if(kind==='list')return 'Não foi possível consultar os modelos disponíveis. Confira o acesso da chave à OpenAI.';
  return kind==='test'?'Não foi possível verificar o acesso à OpenAI.':'Não foi possível confirmar a alteração. Confira as credenciais salvas antes de tentar novamente.';
}

function SecretField({label,disabled}:{label:string;disabled:boolean}){
  return <label>{label}<input name="apiKey" type="password" required disabled={disabled} maxLength={8192}
    autoComplete="new-password" autoCapitalize="none" spellCheck={false} placeholder="Cole a chave secreta"/></label>;
}

function takeSecret(form:HTMLFormElement){
  const key=form.elements.namedItem('apiKey') as HTMLInputElement;
  const apiKey=key.value.trim();
  key.value='';
  return apiKey;
}

export function OpenAiCredentialForm({busy,submit}:{busy:boolean;submit:SubmitOpenAI}){
  const [error,setError]=useState('');
  const [model,setModel]=useState('gpt-5.4-mini');
  function create(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const form=event.currentTarget;
    const baseUrl=(form.elements.namedItem('baseUrl') as HTMLInputElement).value.trim();
    if(!/^https:\/\/api\.openai\.com(?:\/v1)?\/?$/u.test(baseUrl)){
      setError('Use https://api.openai.com para conectar a OpenAI.');return;
    }
    const apiKey=takeSecret(form);
    if(!apiKey){setError('Informe a chave secreta da OpenAI.');return;}
    if(!isOpenAIConversationModel(model)){setError('Selecione um modelo ativo para continuar.');return;}
    setError('');
    void submit({kind:'create',model,secret:{baseUrl:endpoint,apiKey}});
  }
  return <section className="openai-credentials" aria-label="Conectar OpenAI">
    <h2>Conectar OpenAI</h2>
    <p>Cole a chave do projeto da empresa e escolha o modelo para o Flow.</p>
    <form onSubmit={create}>
      <label>URL da OpenAI<input name="baseUrl" type="url" required disabled={busy} defaultValue={endpoint+'/v1'} autoComplete="off" spellCheck={false}/></label>
      <SecretField label="Chave secreta da OpenAI" disabled={busy}/>
      <label>Modelo de conversa<select value={model} disabled={busy} onChange={event=>{setError('');setModel(event.target.value);}}>
        {modelGroups.map(group=><optgroup key={group.label} label={group.label}>
          {group.models.map(name=><option key={name} value={name}>{name}</option>)}
        </optgroup>)}
      </select></label>
      <button className="flows-primary" disabled={busy}>Salvar OpenAI</button>
    </form>
    {error&&<p role="alert">{error}</p>}
  </section>;
}

export function OpenAiActions({busy,submit,loadModels,...item}:Existing&{busy:boolean;submit:SubmitOpenAI;loadModels:LoadOpenAIModels}){
  const [rotating,setRotating]=useState(false),[error,setError]=useState('');
  const [available,setAvailable]=useState<readonly string[]|null>(null),[choice,setChoice]=useState('');
  const [loading,setLoading]=useState(false);
  async function choose(){
    if(busy||loading)return;
    setLoading(true);
    const models=await loadModels(item);
    setLoading(false);
    if(!models)return;
    setChoice(models.includes(item.model)?item.model:'');
    setAvailable(models);
  }
  const canChange=!!available?.includes(choice)&&choice!==item.model;
  async function changeModel(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||!canChange)return;
    if(await submit({...item,kind:'model',model:choice}))setAvailable(null);
  }
  async function rotate(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const apiKey=takeSecret(event.currentTarget);
    if(!apiKey){setError('Informe a nova chave da OpenAI.');return;}
    setError('');
    if(await submit({kind:'rotate',...item,secret:{baseUrl:endpoint,apiKey}}))setRotating(false);
  }
  if(available)return <form className="openai-key-change" onSubmit={event=>void changeModel(event)}>
    <label>Modelo disponível
      <select value={choice} disabled={busy} onChange={e=>setChoice(e.target.value)} required>
        {!available.includes(item.model)&&<option value="" disabled>Selecione um modelo</option>}
        {available.map(name=><option key={name} value={name}>{name}</option>)}
      </select>
    </label>
    <p>Salvar cria uma nova revisão da credencial. Revise os blocos que usam esta chave no Flow antes de publicar.</p>
    <div className="flows-actions">
      <button className="flows-primary" disabled={busy||!canChange}>Salvar modelo</button>
      <button type="button" disabled={busy} onClick={()=>setAvailable(null)}>Cancelar</button>
    </div>
  </form>;
  if(rotating)return <form className="openai-key-change" onSubmit={event=>void rotate(event)}>
    <SecretField label="Nova chave da OpenAI" disabled={busy}/>
    {error&&<p role="alert">{error}</p>}
    <div className="flows-actions">
      <button className="flows-primary" disabled={busy}>Salvar nova chave</button>
      <button type="button" disabled={busy} onClick={()=>{setError('');setRotating(false);}}>Cancelar</button>
    </div>
  </form>;
  return <>
    {isStoredOpenAIConversationModel(item.model)&&!isOpenAIConversationModel(item.model)&&
      <p>A OpenAI programou a desativação deste modelo para 14/01/2027. Use “Alterar modelo” e revise os blocos no Flow.</p>}
    <button type="button" disabled={busy} onClick={()=>void submit({kind:'test',...item})}>Verificar acesso</button>
    <button type="button" disabled={busy||loading} onClick={()=>void choose()}>{loading?'Consultando modelos…':'Alterar modelo'}</button>
    <button type="button" disabled={busy} onClick={()=>setRotating(true)}>Trocar chave</button>
  </>;
}
