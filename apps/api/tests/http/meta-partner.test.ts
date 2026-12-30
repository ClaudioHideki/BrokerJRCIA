import {createHmac, randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import {describe, expect, it, vi} from 'vitest';
import {registerMetaWebhookRoutes} from '../../src/http/routes/meta-webhooks.js';
import {createPartnerWebhook} from '../../src/modules/meta-onboarding/partner-webhook.js';

const primary='/v1/webhooks/meta', partner=primary+'/partner';
const scope=[randomUUID(),randomUUID(),randomUUID(),91,3,22111,33222,7].join('/');
const env={META_APP_SECRET:'a'.repeat(32),META_WEBHOOK_VERIFY_TOKEN:'b'.repeat(32),
  META_PARTNER_APP_SECRET:'c'.repeat(32),META_PARTNER_VERIFY_TOKEN:'d'.repeat(32),
  META_PARTNER_SCOPE:scope, META_PARTNER_TRANSPORT_SCOPE:scope, META_APP_ID:'12121',
  META_PARTNER_TRANSPORT_APP_ID:'44111', META_PARTNER_TRANSPORT_TOKEN:'e'.repeat(32),
  META_PARTNER_MODE:'LIVE'};
const value={messaging_product:'whatsapp',metadata:{phone_number_id:'33222'},
  statuses:[{id:'wamid.synthetic',status:'read',timestamp:'1700000000'}]};
const change={field:'messages',value};
const data={object:'whatsapp_business_account',entry:[{id:'22111',changes:[change]}]};

async function harness(mode='LIVE'){
  const app=Fastify(),main=vi.fn(async()=>{}),transact=vi.fn(async()=>{throw Error('no database in HTTP test')});
  const secondary=createPartnerWebhook({...env,META_PARTNER_MODE:mode},transact);
  await registerMetaWebhookRoutes(app,{appSecret:env.META_APP_SECRET,verifyToken:env.META_WEBHOOK_VERIFY_TOKEN,
    ingest:main,...(secondary?{partner:secondary}:{})});
  const get=(url:string,token:string)=>app.inject({method:'GET',url,
    query:{'hub.mode':'subscribe','hub.challenge':'1846','hub.verify_token':token}});
  const post=(url:string,body:unknown,secret:string,tamper=false)=>{
    const raw=JSON.stringify(body);
    return app.inject({method:'POST',url,payload:raw+(tamper?' ':''),
      headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+createHmac('sha256',secret).update(raw).digest('hex')}});
  };
  return {app,main,transact,get,post};
}

describe('Webhook da segunda aplicação Meta',()=>{
  it('em LIVE exige saída configurada para o mesmo destino antes de aceitar entradas',()=>{
    for (const patch of [{META_PARTNER_TRANSPORT_TOKEN:''},{META_PARTNER_TRANSPORT_TOKEN:env.META_PARTNER_APP_SECRET},
      {META_PARTNER_TRANSPORT_SCOPE:scope.replace('/91/', '/92/')},
      {META_PARTNER_TRANSPORT_APP_ID:env.META_APP_ID}]) {
      expect(()=>createPartnerWebhook({...env,...patch},vi.fn())).toThrow('INVALID_META_PARTNER_CONFIGURATION');
      expect(()=>createPartnerWebhook({...env,...patch,META_PARTNER_MODE:'VERIFY'},vi.fn())).not.toThrow();
    }
  });
  it('não registra a segunda URL quando desativada e rejeita escopos ou segredos inseguros',async()=>{
    const app=Fastify();
    try{
      expect(createPartnerWebhook({},vi.fn())).toBeUndefined();
      await registerMetaWebhookRoutes(app,{appSecret:env.META_APP_SECRET,verifyToken:env.META_WEBHOOK_VERIFY_TOKEN,ingest:vi.fn()});
      expect((await app.inject({url:partner})).statusCode).toBe(404);
      for(const invalid of [{META_PARTNER_SCOPE:'invalid'},{META_PARTNER_VERIFY_TOKEN:''},
        {META_PARTNER_MODE:'oops'},{META_PARTNER_APP_SECRET:env.META_APP_SECRET},
        {META_PARTNER_VERIFY_TOKEN:env.META_WEBHOOK_VERIFY_TOKEN},{META_PARTNER_VERIFY_TOKEN:env.META_PARTNER_APP_SECRET},
        {META_OBSERVER_GUARD:env.META_PARTNER_SCOPE.split('/').slice(0,7).join('/')}])
        expect(()=>createPartnerWebhook({...env,...invalid},vi.fn())).toThrow('INVALID_META_PARTNER_CONFIGURATION');
    }finally{await app.close()}
  });
  it('separa desafios e assinaturas dos dois apps sobre os bytes originais',async()=>{
    const h=await harness();
    try{
      expect((await h.get(partner,env.META_PARTNER_VERIFY_TOKEN)).body).toBe('1846');
      expect((await h.get(partner,env.META_WEBHOOK_VERIFY_TOKEN)).statusCode).toBe(403);
      expect((await h.get(primary,env.META_PARTNER_VERIFY_TOKEN)).statusCode).toBe(403);
      expect((await h.post(primary,data,env.META_PARTNER_APP_SECRET)).statusCode).toBe(401);
      expect((await h.post(partner,data,env.META_APP_SECRET)).statusCode).toBe(401);
      expect((await h.post(partner,data,env.META_PARTNER_APP_SECRET,true)).statusCode).toBe(401);
      expect(h.transact).not.toHaveBeenCalled();
      expect((await h.post(primary,data,env.META_APP_SECRET)).statusCode).toBe(200);
      expect(h.main).toHaveBeenCalledTimes(1);
      expect((await h.post(partner,data,env.META_PARTNER_APP_SECRET)).statusCode).toBe(503);
      expect(h.transact).toHaveBeenCalledTimes(1);
    }finally{await h.app.close()}
  });
  it('recusa o lote inteiro antes de acessar o banco quando há outra linha, WABA, gestão ou observação',async()=>{
    const h=await harness();
    try{
      for(const other of [{field:'standby',value},{field:'account_update',value},
        {field:'messages',value:{...value,metadata:{phone_number_id:'33223'}}},
        {field:'messages',value:{...value,metadata:{}}}]){
        const response=await h.post(partner,{...data,entry:[...data.entry,{id:'22111',changes:[change,other]}]},env.META_PARTNER_APP_SECRET);
        expect(response.statusCode).toBe(403);
      }
      expect((await h.post(partner,{...data,entry:[{id:'22112',changes:[change]}]},env.META_PARTNER_APP_SECRET)).statusCode).toBe(403);
      expect(h.transact).not.toHaveBeenCalled();
      expect(h.main).not.toHaveBeenCalled();
    }finally{await h.app.close()}
  });
  it('permite validar o desafio no modo VERIFY, sem descartar um POST com sucesso falso',async()=>{
    const h=await harness('VERIFY');
    try{
      expect((await h.get(partner,env.META_PARTNER_VERIFY_TOKEN)).statusCode).toBe(200);
      expect((await h.post(partner,data,env.META_PARTNER_APP_SECRET)).statusCode).toBe(503);
      expect(h.transact).not.toHaveBeenCalled();
    }finally{await h.app.close()}
  });
});
