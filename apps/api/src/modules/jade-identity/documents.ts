import {createHash, randomBytes} from 'node:crypto';
import type {FastifyInstance, FastifyReply} from 'fastify';
import {HttpAllowedOriginSchema} from '@jrc/contracts';
import {z} from 'zod';
import type {RedisEvalClient} from '../auth/rate-limit/redis-store.js';
import {createIntegrationSecrets} from '../integrations/secrets.js';

export const JADE_DOCUMENT_PATH='/v1/jade/documents';
const lifetimeMs=10*60*1000;
const saveScript="return redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2], 'NX')";
// One Redis operation for checking expiry and removing the value. Never release an unbounded record.
const consumeScript=[
  "local ttl = redis.call('PTTL', KEYS[1])",
  "local value = redis.call('GET', KEYS[1])",
  "if not value then return nil end",
  "redis.call('DEL', KEYS[1])",
  "if ttl < 1 or ttl > tonumber(ARGV[1]) then return nil end",
  "return value",
].join('\n');

const canonical=(value:string)=>Buffer.from(value,'base64url').toString('base64url')===value;
const referenceSchema=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{42}$/).refine(canonical);
const form=z.strictObject({reference:referenceSchema});
const documentInput=z.strictObject({organizationId:z.uuid(),documentRef:z.uuid(),url:z.string().min(1).max(4096)});
const record=documentInput.extend({issuedAt:z.number().int().positive()});
const digest=(...parts:string[])=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export interface JadeDocumentOptions {
  redis:RedisEvalClient;
  organizationId:string;
  encryptionKey:string;
  publicOrigin:string;
  allowedOrigin:string;
  deadlineMs?:number;
}

function permitted(value:string,allowedOrigin:string){
  if(/[\x00-\x20\x7f\\#]/u.test(value)||!value.startsWith(allowedOrigin+'/'))return false;
  const url=new URL(value);
  return url.protocol==='https:'&&url.origin===allowedOrigin&&!url.username&&!url.password;
}

export function createJadeDocuments(options:JadeDocumentOptions){
  const {organizationId,publicOrigin,allowedOrigin,redis,deadlineMs=500}=options;
  if(!z.uuid().safeParse(organizationId).success||!HttpAllowedOriginSchema.safeParse(publicOrigin).success||
    !HttpAllowedOriginSchema.safeParse(allowedOrigin).success||!Number.isSafeInteger(deadlineMs)||deadlineMs<=0)
    throw Error('JADE_DOCUMENT_CONFIGURATION_INVALID');
  const secrets=createIntegrationSecrets(options.encryptionKey);
  const key=(token:string)=>'jrc:jade:document:v1:'+digest(organizationId,token);
  // Opaque document binding lets the API authenticate the execution without putting its ID in Redis keys.
  const context=(token:string,binding:string)=>JSON.stringify(['jade.document.v1',organizationId,publicOrigin,allowedOrigin,token,binding]);

  async function execute(script:string,token:string,args:string[]){
    let timeout:NodeJS.Timeout|undefined;
    try{
      return await Promise.race([
        redis.eval(script,{keys:[key(token)],arguments:args}),
        new Promise<never>((_,reject)=>{
          timeout=setTimeout(()=>reject(Error('JADE_DOCUMENT_UNAVAILABLE')),deadlineMs);
          timeout.unref();
        }),
      ]);
    }finally{if(timeout)clearTimeout(timeout)}
  }

  return {
    publicOrigin,
    async issue(input:z.infer<typeof documentInput>):Promise<string>{
      try{
        const data=documentInput.parse(input);
        if(data.organizationId!==organizationId||!permitted(data.url,allowedOrigin))throw Error();
        // Operation receipts require an alphanumeric first character. Redraw the whole value.
        let token:string;
        do{token=randomBytes(32).toString('base64url')}while(!/^[A-Za-z0-9]/.test(token));
        const binding=digest(organizationId,token,data.documentRef);
        const ciphertext=secrets.encrypt(context(token,binding),JSON.stringify({...data,issuedAt:Date.now()}));
        if(await execute(saveScript,token,[binding+'.'+ciphertext,String(lifetimeMs)])!=='OK')throw Error();
        return token;
      }catch{
        // No provider error, URL, document, Redis key or bearer reference in diagnostics.
        throw Error('JADE_DOCUMENT_UNAVAILABLE');
      }
    },
    async consume(reference:string):Promise<string|null>{
      if(!referenceSchema.safeParse(reference).success)return null;
      try{
        const value=await execute(consumeScript,reference,[String(lifetimeMs)]);
        if(typeof value!=='string'||value.length>32768)return null;
        const [binding,version,nonce,tag,body,extra]=value.split('.');
        if(!binding||!/^[a-f0-9]{64}$/.test(binding)||version!=='v1'||nonce?.length!==16||tag?.length!==22||
          !body||extra!==undefined||![nonce,tag,body].every(canonical))return null;
        const encrypted=value.slice(binding.length+1);
        const data=record.parse(JSON.parse(secrets.decrypt(context(reference,binding),encrypted)));
        const age=Date.now()-data.issuedAt;
        if(age<0||age>=lifetimeMs||data.organizationId!==organizationId||
          binding!==digest(organizationId,reference,data.documentRef)||!permitted(data.url,allowedOrigin))return null;
        return data.url;
      }catch{return null}
    },
  };
}
export type JadeDocuments=ReturnType<typeof createJadeDocuments>;

function protect(reply:FastifyReply){
  reply.header('Cache-Control','no-store').header('Pragma','no-cache')
    .header('Referrer-Policy','no-referrer').header('X-Frame-Options','DENY')
    .header('X-Content-Type-Options','nosniff').header('X-Robots-Tag','noindex, nofollow')
    .header('Cross-Origin-Resource-Policy','same-origin');
}

export async function registerJadeDocumentRoutes(app:FastifyInstance,documents:Pick<JadeDocuments,'publicOrigin'|'consume'>){
  app.get(JADE_DOCUMENT_PATH,{logLevel:'silent'},async(request,reply)=>{
    protect(reply);
    if(request.url.includes('?'))return reply.code(400).send({available:false});
    const nonce=randomBytes(18).toString('base64');
    reply.header('Content-Security-Policy',[
      "default-src 'none'", "script-src 'nonce-"+nonce+"'", "style-src 'nonce-"+nonce+"'",
      "connect-src 'self'", "form-action 'none'", "frame-ancestors 'none'", "base-uri 'none'",
    ].join('; '));
    return reply.type('text/html; charset=utf-8').send(documentPage(nonce));
  });
  app.post(JADE_DOCUMENT_PATH,{
    bodyLimit:256,logLevel:'silent',
    errorHandler(_error,_request,reply){
      protect(reply);
      return reply.code(400).send({available:false});
    },
  },async(request,reply)=>{
    protect(reply);
    if(request.headers.origin!==documents.publicOrigin)return reply.code(403).send({available:false});
    const parsed=form.safeParse(request.body);
    if(request.url.includes('?')||!parsed.success||!/^application\/json(?:;|$)/i.test(request.headers['content-type']??''))
      return reply.code(400).send({available:false});
    const url=await documents.consume(parsed.data.reference).catch(()=>null);
    return url?reply.send({url}):reply.code(410).send({available:false});
  });
}

function documentPage(nonce:string){
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Segunda via | JRC</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#112d49;font:1rem/1.5 system-ui,sans-serif}
main{width:min(92%,26rem);margin:8vh auto;background:white;padding:1.6rem;border:1px solid #d7e2f0;border-radius:1rem}
h1{font-size:1.45rem;margin:.7rem 0}p{color:#40556d}
button{font:inherit;font-weight:600;color:white;background:#075ac5;width:100%;padding:.8rem;border:0;border-radius:.5rem;cursor:pointer}
button:disabled{opacity:.65}
</style></head><body><main><strong>JRC · Atendimento</strong><h1>Segunda via</h1>
<p id="status" role="status">Este link vale por 10 minutos e só pode ser usado uma vez. Não compartilhe com outras pessoas.</p>
<button hidden type="button">Abrir segunda via</button><noscript>Ative o JavaScript para abrir o documento.</noscript></main>
<script nonce="${nonce}">
let reference=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
const button=document.querySelector('button'),text=document.querySelector('#status');
const unavailable='Link indisponível. Peça uma nova segunda via pelo WhatsApp.';
if(!/^[A-Za-z0-9][A-Za-z0-9_-]{42}$/.test(reference))text.textContent=unavailable;
else button.hidden=false;
button.addEventListener('click',async event=>{
  if(!event.isTrusted||button.hidden||button.disabled)return;
  button.disabled=true;
  text.textContent='Abrindo o documento…';
  const body=JSON.stringify({reference});
  reference='';
  try{
    const result=await fetch(location.pathname,{method:'POST',body,headers:{'Content-Type':'application/json'},
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
    if(!result.ok)throw Error();
    const target=new URL((await result.json()).url);
    if(target.protocol!=='https:'||target.username||target.password)throw Error();
    location.replace(target.href);
  }catch{button.hidden=true;text.textContent=unavailable}
});
</script></body></html>`;
}
