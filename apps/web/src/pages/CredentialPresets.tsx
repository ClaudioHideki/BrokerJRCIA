import {useState,type FormEvent} from 'react';

export const services=['OpenAI','Bem-te-vi','KSYS','Personalizada'] as const;
export type Service=typeof services[number];
export const ksys='https://api.ksys.net.br';
const presets=[
  {service:'Bem-te-vi',name:'Jade Bem-te-vi',type:'HTTP_HEADER',origin:'https://api-bemtevi.ksys.net.br',label:'Token do Bem-te-vi',save:'Salvar Bem-te-vi'},
  {service:'KSYS',name:'Jade KSYS API',type:'BEARER',origin:ksys,label:'Token da API',save:'Salvar token da API'},
  {service:'KSYS',name:'Jade KSYS Empresa',type:'BEARER',origin:ksys,label:'Token Bemtevi da empresa',save:'Salvar token da empresa'},
] as const;
type Preset=typeof presets[number];
type Row={id:string;revision:number;status:string;name:string;type:string;metadata?:Record<string,unknown>};
export function isCustomAuth(row:Row){
  return row.type==='HTTP_HEADER'&&row.metadata?.customAuth===true;
}
export function customOrigin(row:Row){
  const origins=row.metadata?.allowedOrigins;
  return isCustomAuth(row)&&Array.isArray(origins)&&origins.length===1&&typeof origins[0]==='string'?origins[0]:'';
}
export function matchesName(name:string,base:string){
  return name===base||name.startsWith(base+' ')&&/^\([1-9]\d*\)$/u.test(name.slice(base.length+1));
}
export function availableName(rows:Row[],base:string){
  const used=new Set(rows.map(row=>row.name));
  let name=base;
  for(let i=2;used.has(name);i++)name=base+' ('+i+')';
  return name;
}
export function presetFor(row:Row){
  if(isCustomAuth(row))return undefined;
  const origins=row.metadata?.allowedOrigins;
  return presets.find(p=>matchesName(row.name,p.name)&&p.type===row.type&&Array.isArray(origins)&&origins.length===1&&origins[0]===p.origin);
}
export type SubmitERP=(preset:Preset,value:string,existing?:Row)=>Promise<void>;

export function ServicePicker({service,choose,busy}:{service:Service;choose:(next:Service)=>void;busy:boolean}){
  return <div className="credential-services" role="group" aria-label="Escolha o serviço">
    {services.map((title,i)=><button key={title} type="button" aria-pressed={service===title} disabled={busy} onClick={()=>choose(title)}>
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        <path d={['M10 3C10 9 8 11 2 12C8 13 10 15 10 21C11 15 13 13 19 12C13 11 11 9 10 3Z M19 2V8 M16 5H22','M3 20V5L14 2V20 M14 8H21V20 M1 20H23 M7 8H10 M7 12H10 M7 16H10 M17 12H18 M17 16H18','M3 14V11A9 9 0 0 1 21 11V16Q21 21 15 21H12 M3 11H7V17H5Q3 17 3 15Z M21 11H17V17H21','M9 3H7Q5 3 5 6V9Q5 12 2 12Q5 12 5 15V18Q5 21 7 21H9 M15 3H17Q19 3 19 6V9Q19 12 22 12Q19 12 19 15V18Q19 21 17 21H15'][i]}/>
      </svg>{title}
    </button>)}
  </div>;
}

function TokenForm({preset,rows,busy,submit}:{preset:Preset;rows:Row[];busy:boolean;submit:SubmitERP}){
  const [error,setError]=useState('');
  const matches=rows.filter(row=>matchesName(row.name,preset.name)&&row.status==='ACTIVE');
  const existing=matches[0];
  if(matches.length>1||existing&&presetFor(existing)!==preset)
    return <p role="alert">Confira “{preset.name}” nas credenciais salvas. Há mais de um cadastro ou o destino é diferente.</p>;
  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const field=event.currentTarget.elements.namedItem('accessKey') as HTMLInputElement;
    const value=field.value.trim().replace(/^Bearer\s+/iu,'');
    field.value='';
    if(!value||/\s/u.test(value)){setError('Cole somente o token, sem espaços.');return;}
    setError('');
    void submit(preset,value,existing);
  }
  return <form onSubmit={save}>
    <label>{preset.label}<input name="accessKey" type="password" autoComplete="new-password" autoCapitalize="none" spellCheck={false}
      required maxLength={8192} disabled={busy} placeholder={existing?'Salvo • cole um novo token para trocar':'Cole o token'}/></label>
    <button className={existing?'':'flows-primary'} disabled={busy}>{existing?preset.save.replace('Salvar','Atualizar'):preset.save}</button>
    {error&&<small role="alert">{error}</small>}
  </form>;
}

export function ErpCredentialForm({rows,busy,submit,legacy}:{rows:Row[];busy:boolean;submit:SubmitERP;legacy?:Row}){
  const preset=legacy?presetFor(legacy):presets[0];
  if(!preset)return null;
  return <section className="openai-credentials credential-erp" aria-label={'Conectar '+preset.service}>
    <h2>{legacy?preset.name:'Bem-te-vi · Clientes e financeiro'}</h2>
    <p>{legacy?'Esta conexão usa tokens separados. Atualize somente o token selecionado.':'Cole o token da empresa. O Broker configura a autenticação automaticamente.'}</p>
    <div className="credential-origin"><span>URL</span> {legacy?ksys+'/php-helpdesk':preset.origin}</div>
    <TokenForm preset={preset} rows={legacy?[legacy]:rows} busy={busy} submit={submit}/>
  </section>;
}
