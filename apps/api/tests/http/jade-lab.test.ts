import Fastify from 'fastify';
import {serializerCompiler,validatorCompiler} from 'fastify-type-provider-zod';
import {issueAccessToken} from '@jrc/security';
import {randomUUID} from 'node:crypto';
import {it,expect,vi} from 'vitest';
import {registerAutomationRoutes} from '../../src/http/routes/automations.js';

it('confines paid draft turns to the authenticated administrator and limits inputs',async()=>{
 const org=randomUUID(),actor=randomUUID(),id=randomUUID();
 const app=Fastify();app.setValidatorCompiler(validatorCompiler);app.setSerializerCompiler(serializerCompiler);
 const secret='synthetic-test-secret-over-32-characters';let role:'OWNER'|'OPERATOR'='OWNER';
 const jadeLab=vi.fn(async()=>({context:'sealed',transcript:'Olá',reply:'Como posso ajudar?'}));
 await app.register(target=>registerAutomationRoutes(target,{jwtSecret:secret,authenticateApiKey:async()=>null,
   resolveCurrentRole:async()=>role,jadeLab,service:{} as never,executions:{} as never}));
 const headers={authorization:'Bearer '+await issueAccessToken({organizationId:org,userId:actor,role:'OWNER',authVersion:1},secret)};
 const url='/v1/automations/'+id+'/jade-lab';
 const payload={turnId:randomUUID(),credentialId:randomUUID(),credentialRevision:1,revision:1,message:'Olá'};
 try{
  const result=await app.inject({url,method:'POST',headers,payload});
  expect(result.statusCode).toBe(200);
  expect(result.headers['cache-control']).toBe('no-store');
  expect(jadeLab).toHaveBeenCalledWith({org,actor,id},payload);
  for(const extra of [{organizationId:org},{tools:[]},{model:'other'},{apiKey:'client'},{message:'a'.repeat(2049)}]){
   expect((await app.inject({url,method:'POST',headers,payload:{...payload,...extra}})).statusCode).toBe(400);
  }
  expect((await app.inject({url,method:'POST',payload})).statusCode).toBe(401);
  role='OPERATOR';
  expect((await app.inject({url,method:'POST',headers,payload})).statusCode).toBe(403);
  expect(jadeLab).toHaveBeenCalledTimes(1);
 }finally{await app.close()}
});
