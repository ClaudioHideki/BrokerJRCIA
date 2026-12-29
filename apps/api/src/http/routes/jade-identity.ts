import {randomBytes} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {JADE_IDENTITY_PATH} from '../../modules/jade-identity/contracts.js';
import type {JadeIdentityService} from '../../modules/jade-identity/service.js';

const form=z.strictObject({token:z.string().min(1).max(160),document:z.string().min(1).max(24)});
const companyDocument=/^(?:[A-Za-z0-9]{12}\d{2}|[A-Za-z0-9]{2}\.[A-Za-z0-9]{3}\.[A-Za-z0-9]{3}\/[A-Za-z0-9]{4}-\d{2})$/u;
export interface JadeIdentityRouteOptions {service:Pick<JadeIdentityService,'submit'|'publicOrigin'|'documentType'>}

export async function registerJadeIdentityRoutes(app:FastifyInstance,{service}:JadeIdentityRouteOptions){
  const companyOnly=service.documentType==='CNPJ';
  app.get(JADE_IDENTITY_PATH,{logLevel:'silent'},async(_request,reply)=>{
    const nonce=randomBytes(18).toString('base64');
    reply.header('Cache-Control','no-store').header('Referrer-Policy','no-referrer')
      .header('X-Frame-Options','DENY').header('X-Content-Type-Options','nosniff')
      .header('Content-Security-Policy',`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`);
    return reply.type('text/html; charset=utf-8').send(verificationPage(nonce,companyOnly));
  });
  app.post(JADE_IDENTITY_PATH,{bodyLimit:1024,logLevel:'silent'},async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    if(request.headers.origin!==service.publicOrigin)return reply.code(403).send({accepted:false});
    const parsed=form.safeParse(request.body);
    if(!parsed.success||!/^application\/json(?:;|$)/i.test(request.headers['content-type']??''))return reply.code(400).send({accepted:false});
    // Same public response for a stale, invalid, already used or verified identity.
    if(!companyOnly||companyDocument.test(parsed.data.document.trim()))await service.submit(parsed.data).catch(()=>false);
    return reply.code(202).send({accepted:true});
  });
}

function verificationPage(nonce:string,companyOnly:boolean){
  const label=companyOnly?'CNPJ da empresa':'CPF ou CNPJ';
  const hint=companyOnly?'Use o formato 00.000.000/0000-00 ou digite 14 caracteres sem pontuação.':'Confira os dados antes de confirmar.';
  const rules=companyOnly?'minlength="14" pattern="'+companyDocument.source+'" title="Informe o CNPJ com ou sem pontuação."':'';
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Confirmar cadastro | JRC</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#112d49;font:1rem/1.5 system-ui,sans-serif}
main{width:min(92%,26rem);margin:8vh auto;background:white;padding:1.6rem;border:1px solid #d7e2f0;border-radius:1rem}
h1{font-size:1.45rem;margin:.7rem 0}label,strong{font-weight:650}
input,button{font:inherit;width:100%;padding:.8rem;border-radius:.5rem;margin-top:.45rem}
input{border:1px solid #70829a}button{background:#075ac5;color:white;border:none;margin-top:1rem;cursor:pointer}
button:disabled{opacity:.65}p{color:#40556d}small{display:block;margin-top:.5rem}
</style></head><body><main><strong>JRC · Atendimento</strong><h1>Confirmar cadastro</h1>
<p id="status" role="status">Informe o ${companyOnly?'CNPJ da empresa':'documento cadastrado'} para continuar no WhatsApp. Este link vale por 10 minutos e aceita um único envio.</p>
<form hidden autocomplete="off" method="post">
<label for="document">${label}</label>
<input id="document" ${rules} maxlength="18" required autocomplete="off" spellcheck="false" autocapitalize="characters" aria-describedby="hint">
<small id="hint">${hint} Evite enviar o documento pelo WhatsApp.</small>
<button>Confirmar e continuar</button></form><noscript>Ative o JavaScript para confirmar o cadastro.</noscript></main>
<script nonce="${nonce}">
const token=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
const form=document.querySelector('form'),field=document.querySelector('input'),statusText=document.querySelector('#status');
if(!token)statusText.textContent='Abra o link enviado pela JRC no WhatsApp.';
else form.hidden=false;
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(form.hidden||!field.reportValidity())return;
  form.hidden=true;
  const value=field.value.trim();
  field.value='';
  statusText.textContent='Enviando…';
  try{
    const result=await fetch(location.pathname,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({token,document:value})});
    if(!result.ok)throw new Error();
    statusText.textContent='Volte à conversa no WhatsApp para continuar. Se o link tiver expirado, solicite outro.';
  }catch{statusText.textContent='Não foi possível confirmar o envio. Volte ao WhatsApp para continuar com a equipe.'}
});
</script></body></html>`;
}
