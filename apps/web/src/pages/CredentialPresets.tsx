import {HttpAllowedOriginSchema,parseHttpCredentialBaseUrl} from '@jrc/contracts';
import type {Credential} from './CredentialList.js';

const services=['OpenAI','API HTTP','Personalizada'] as const;
export type Service=typeof services[number];
export type HttpKind='BEARER'|'HTTP_HEADER'|'BASIC';

export function isHttpKind(value:string):value is HttpKind{
  return value==='BEARER'||value==='HTTP_HEADER'||value==='BASIC';
}
export function isCustomAuth(row:Credential){
  return row.type==='HTTP_HEADER'&&row.metadata?.customAuth===true;
}
export function matchesName(name:string,base:string){
  return name===base||name.startsWith(base+' ')&&/^\([1-9]\d*\)$/u.test(name.slice(base.length+1));
}
export function availableName(rows:Credential[],base:string){
  const used=new Set(rows.map(row=>row.name));
  let name=base;
  for(let i=2;used.has(name);i++)name=base+' ('+i+')';
  return name;
}

// Older vault records had only an allowed origin. Rotation must never add a path or change it.
export function httpDestination(row:Credential){
  const origins=row.metadata?.allowedOrigins;
  if(!isHttpKind(row.type)||!Array.isArray(origins)||origins.length!==1)return;
  const origin=HttpAllowedOriginSchema.safeParse(origins[0]);
  if(!origin.success)return;
  const baseUrl=row.metadata?.baseUrl;
  if(baseUrl===undefined)return {origin:origin.data,baseUrl:undefined};
  if(typeof baseUrl!=='string')return;
  try{
    const parsed=parseHttpCredentialBaseUrl(baseUrl);
    if(parsed.origin===origin.data&&parsed.baseUrl===baseUrl)return parsed;
  }catch{return;}
}

// Preserve the exact authentication format only while rotating a legacy record.
export const dualHeaderOrigin='https://api.ksys.net.br';
export function legacyAuth(row:Credential){
  const dest=httpDestination(row);
  if(!dest||dest.baseUrl)return;
  if(dest.origin===dualHeaderOrigin){
    if(isCustomAuth(row))return 'pair';
    if(row.type==='BEARER'&&['Jade KSYS API','Jade KSYS Empresa'].some(name=>matchesName(row.name,name)))return 'bearer';
  }
  if(row.type==='HTTP_HEADER'&&!isCustomAuth(row)&&dest.origin==='https://api-bemtevi.ksys.net.br'&&
    matchesName(row.name,'Jade Bem-te-vi'))return 'token';
}

const icons:Record<Service,string>={
  OpenAI:'M10 3C10 9 8 11 2 12C8 13 10 15 10 21C11 15 13 13 19 12C13 11 11 9 10 3Z M19 2V8 M16 5H22',
  'API HTTP':'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M2 12H22M12 2C6 7 6 17 12 22C18 17 18 7 12 2',
  Personalizada:'M9 3H7Q5 3 5 6V9Q5 12 2 12Q5 12 5 15V18Q5 21 7 21H9 M15 3H17Q19 3 19 6V9Q19 12 22 12Q19 12 19 15V18Q19 21 17 21H15',
};

export function ServicePicker({service,choose,busy}:{service:Service;choose:(next:Service)=>void;busy:boolean}){
  return <div className="credential-services" role="group" aria-label="Escolha o serviço">
    {services.map(title=><button key={title} type="button" aria-pressed={service===title} disabled={busy} onClick={()=>choose(title)}>
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        <path d={icons[title]}/>
      </svg>{title}
    </button>)}
  </div>;
}
