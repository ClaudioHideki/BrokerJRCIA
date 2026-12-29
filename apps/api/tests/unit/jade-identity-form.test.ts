import Fastify from 'fastify';
import {describe, expect, it, vi} from 'vitest';
import {registerJadeIdentityRoutes} from '../../src/http/routes/jade-identity.js';
import {JADE_IDENTITY_PATH} from '../../src/modules/jade-identity/contracts.js';

const publicOrigin='https://broker.example.test';
const cpf='123.456.789-09';
const token='synthetic-link';

describe('Jade identity form',()=>{
  it('asks only for the company CNPJ, preserves both formats and does not forward a CPF',async()=>{
    const app=Fastify();
    const submit=vi.fn(async(_input:{token:string;document:string})=>false);
    try{
      await registerJadeIdentityRoutes(app,{service:{publicOrigin,submit,documentType:'CNPJ'}});
      const page=await app.inject({url:JADE_IDENTITY_PATH});
      expect(page.body).toContain('<label for="document">CNPJ da empresa</label>');
      expect(page.body).not.toMatch(/CPF|telefone/i);
      expect(page.body).toContain('aria-describedby="hint"');
      expect(page.body).toContain('reportValidity()');
      expect(page.headers['cache-control']).toContain('no-store');
      const pattern=page.body.match(/pattern="([^"]+)"/)?.[1];
      expect(pattern).toBeTruthy();
      const valid=new RegExp('^(?:'+pattern+')$','u');
      for(const value of ['12.345.678/0001-95','12345678000195','12.ABC.345/01DE-35','12abc34501de35']){
        expect(valid.test(value)).toBe(true);
      }
      const post=(document:string)=>app.inject({url:JADE_IDENTITY_PATH,method:'POST',headers:{origin:publicOrigin},payload:{token,document}});
      for(const value of [cpf,'12345678909','12.345.678.0001-95','12abc34501deXX']){
        expect(valid.test(value)).toBe(false);
        const response=await post(value);
        expect(response.statusCode).toBe(202);
        expect(response.json()).toEqual({accepted:true});
      }
      expect(submit).not.toHaveBeenCalled();
      const formatted='12.345.678/0001-95';
      const response=await post(formatted);
      expect(response.statusCode).toBe(202);
      expect(response.json()).toEqual({accepted:true});
      expect(submit).toHaveBeenCalledWith({token,document:formatted});
    }finally{await app.close()}
  });

  it('preserves the existing CPF or CNPJ form in normalized legacy mode',async()=>{
    const app=Fastify();
    const submit=vi.fn(async(_input:{token:string;document:string})=>true);
    try{
      await registerJadeIdentityRoutes(app,{service:{publicOrigin,submit,documentType:'CPF_CNPJ'}});
      const page=await app.inject({url:JADE_IDENTITY_PATH});
      expect(page.body).toContain('CPF ou CNPJ');
      const response=await app.inject({url:JADE_IDENTITY_PATH,method:'POST',headers:{origin:publicOrigin},payload:{token,document:cpf}});
      expect(response.statusCode).toBe(202);
      expect(response.json()).toEqual({accepted:true});
      expect(submit).toHaveBeenCalledWith({token,document:cpf});
    }finally{await app.close()}
  });
});
