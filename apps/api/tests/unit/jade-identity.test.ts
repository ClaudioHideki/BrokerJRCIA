import {randomBytes, randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import {describe, expect, it} from 'vitest';
import {createJadeIdentityService} from '../../src/modules/jade-identity/service.js';
import type {JadeChallenge,JadeIdentityResult,JadeIdentityScope,JadeIdentityStore,JadeErpMatch} from '../../src/modules/jade-identity/contracts.js';
import {registerJadeIdentityRoutes} from '../../src/http/routes/jade-identity.js';

const publicOrigin='https://broker.example.test';
const cpf='123456789'+'09';
const sender='55'+'0'.repeat(11);
function fixture(){
  const scope:JadeIdentityScope={organizationId:randomUUID(),channelId:randomUUID(),conversationId:randomUUID(),
    cycleId:randomUUID(),executionId:randomUUID(),waitId:randomUUID(),sender,purpose:'BILLING'};
  const match:JadeErpMatch={organizationId:scope.organizationId,sender,customerRef:randomUUID(),billingAuthorized:true};
  let millis=Date.now();
  const now=()=>new Date(millis);
  const state={liveSender:sender as string|null,ready:match as JadeErpMatch|null,verified:{...match,document:cpf} as JadeErpMatch|null,
    calls:0,results:[] as JadeIdentityResult[],active:null as JadeChallenge|null,claimed:false,offline:false,advance:0};
  // One-row double for the atomic claim. SQL semantics are covered separately.
  const store:JadeIdentityStore={
    async resolveSender(){return state.liveSender},
    async save(row){state.active=row;return true},
    async claim(org,digest){
      if(state.claimed||!state.active||state.active.binding.organizationId!==org||state.active.tokenHash!==digest)return null;
      state.claimed=true;return state.active;
    },
    async complete(_row,result){state.results.push(result);return true},
  };
  const service=createJadeIdentityService({publicOrigin,store,now,secret:randomBytes(32),erp:{
    async identify(){return state.ready},
    async verify(s,document){
      state.calls++;millis+=state.advance;
      if(state.offline)throw new Error('offline');
      return document===cpf&&s.sender===sender?state.verified:null;
    },
  }});
  const issue=async()=>{
    const link=await service.issue(scope);
    expect(link).toBeTruthy();
    const url=new URL(link!.url);
    expect(url.search).toBe('');
    expect(url.pathname).toBe('/v1/jade/identity');
    return {token:url.hash.slice(1),document:cpf};
  };
  return {service,state,scope,match,issue,advance:(ms:number)=>{millis+=ms}};
}

describe('Jade | autorização de um cadastro por conversa',()=>{
  it('não emite link sem cadastro do remetente ou sem permissão financeira',async()=>{
    const {service,state,scope,match}=fixture();
    for(const ready of [null,{...match,sender:sender+'0'},{...match,organizationId:randomUUID()},{...match,billingAuthorized:false}]){
      state.ready=ready;
      expect(await service.issue(scope)).toBeNull();
    }
    expect(state.active).toBeNull();
    expect(await service.issue({...scope,purpose:'SUPPORT'})).toBeTruthy();
  });
  it('não persiste link, telefone, documento ou referência e retoma uma única vez',async()=>{
    const {service,issue,state,match}=fixture();
    const submission=await issue();
    const persisted=JSON.stringify(state.active);
    for(const sensitive of [submission.token,sender,cpf,match.customerRef])expect(persisted).not.toContain(sensitive);
    const replies=await Promise.all(Array.from({length:8},()=>service.submit(submission)));
    expect(replies.filter(Boolean)).toHaveLength(1);
    expect(state.calls).toBe(1);
    expect(state.results).toEqual([{verified:true,customerRef:match.customerRef}]);
  });
  it.each(['organizationId','channelId','conversationId','cycleId','executionId','waitId','purpose'] as const)(
    'rejeita mudança de %s no vínculo',async(field)=>{
      const {issue,state,service}=fixture();
      const request=await issue();
      Object.assign(state.active!.binding,{[field]:field==='purpose'?'SUPPORT':randomUUID()});
      expect(await service.submit(request)).toBe(false);
      expect(state.calls).toBe(0);
      expect(state.results).toEqual([]);
    });
  it.each(['organizationId','sender','customerRef','document','billingAuthorized','indisponível','ambíguo'] as const)(
    'não autoriza divergência no ERP em %s',async(field)=>{
      const {issue,state,service}=fixture();
      const request=await issue();
      if(field==='indisponível')state.offline=true;
      else if(field==='ambíguo')state.verified=null;
      else Object.assign(state.verified!,{[field]:field==='billingAuthorized'?false:randomUUID()});
      expect(await service.submit(request)).toBe(false);
      expect(state.results).toEqual([{verified:false}]);
      expect(await service.submit(request)).toBe(false);
    });
  it('recusa link vencido, adulterado, expirado na consulta ou trocado de remetente',async()=>{
    for(const scenario of ['expired','tampered','delayed','sender','ended']){
      const {issue,service,state,advance}=fixture();
      const request=await issue();
      if(scenario==='expired')advance(600_000);
      if(scenario==='tampered')request.token+='x';
      if(scenario==='delayed')state.advance=600_000;
      if(scenario==='sender')state.liveSender=sender+'0';
      if(scenario==='ended')state.liveSender=null;
      expect(await service.submit(request)).toBe(false);
      expect(state.results).toEqual([]);
      expect(state.calls).toBe(scenario==='delayed'?1:0);
    }
  });
  it('documento inválido não chega ao ERP nem permite nova tentativa com o mesmo link',async()=>{
    const {issue,state,service}=fixture();
    const request=await issue();
    expect(await service.submit({...request,document:cpf.slice(0,-1)+'0'})).toBe(false);
    expect(await service.submit(request)).toBe(false);
    expect(state.calls).toBe(0);
    expect(state.results).toEqual([{verified:false}]);
  });
  it('prévia não consome. O formulário protege a origem e não revela resultado nem dados',async()=>{
    const {issue,state,service}=fixture();
    const payload=await issue();
    const app=Fastify();
    try{
      await registerJadeIdentityRoutes(app,{service});
      const url='/v1/jade/identity';
      const page=await app.inject({url});
      expect(page.statusCode).toBe(200);
      expect(page.headers['cache-control']).toContain('no-store');
      expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(page.headers['referrer-policy']).toBe('no-referrer');
      expect(page.body).toContain('CPF ou CNPJ');
      expect(page.body).not.toContain(payload.token);
      const post=(origin:string,body:object)=>app.inject({method:'POST',url,headers:{origin},payload:body});
      expect((await post('https://other.example.test',payload)).statusCode).toBe(403);
      expect((await post(publicOrigin,{...payload,purpose:'SUPPORT'})).statusCode).toBe(400);
      expect(state.claimed).toBe(false);
      const response=await post(publicOrigin,payload);
      const replay=await post(publicOrigin,payload);
      expect(response.statusCode).toBe(202);
      expect(response.body).toBe(replay.body);
      expect(response.body).not.toContain(cpf);
      expect(state.results).toHaveLength(1);
    }finally{await app.close()}
  });
});
