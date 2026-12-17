import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {validateAutomationGraph} from '@jrc/contracts';
import {executeAutomation} from '../../src/modules/automations/engine.js';
import {convertAutomationArtifact} from '../../src/modules/automation-integrations/importer.js';
import type {RuntimeState} from '../../src/modules/automations/types.js';

it('abre uma visita do JSON e separa validação, escape, ociosidade e espera sem expor a anotação',async()=>{
 const raw=readFileSync(new URL('../../../../docs/ligo/exemplo-visita.json',import.meta.url),'utf8');
 const {graph,report}=convertAutomationArtifact('AUTO',raw);
 expect(report.summary).toMatchObject({total:10,exact:10,manualReviewRequired:false});
 expect(validateAutomationGraph(graph)).toEqual([]);
 async function run(text:string,seconds:number,prev?:RuntimeState,timer=false){
  const now=new Date(1740000000000+seconds*1000),waitId=prev?.waiting?.waitId;
  return executeAutomation({automationId:'visita',version:1,graph,runtimeStateVersion:2},
   {text,now,eventType:timer?'TIMER':'MESSAGE',...(waitId?{inputWait:{waitId,admittedAt:now.getTime()}}:{})},
   async()=>{throw Error('sem integração')},prev);
 }
 const start=await run('Oi',0);
 expect(start.effects.map(e=>e.payload.text)).toEqual(['Qual a data da visita? Use DD/MM/AAAA.']);
 const invalid=await run('31/02/2027',2,start.state);
 expect(invalid.state.variables.data).toBeUndefined();
 const expired=await run('',90,invalid.state,true);
 expect(expired.effects.map(e=>e.payload.text)).toEqual(['Tempo esgotado. Envie uma mensagem para recomeçar.']);
 expect(expired.status).toBe('COMPLETED');
 const stop=await run('amanhã',3,invalid.state);
 expect(stop.effects.map(e=>e.payload.text)).toEqual(['Não consegui validar a data. Vamos encerrar por aqui.']);
 expect(stop.status).toBe('COMPLETED');
 const ok=await run('09-10-2027',3,invalid.state);
 expect(ok.effects.map(e=>e.payload.text)).toEqual(['Conferindo 09/10/2027.']);
 expect((await run('E agora?',4,ok.state)).effects.map(e=>e.payload.text)).toEqual(['Só mais um instante.']);
 const end=await run('',11,ok.state,true);
 expect(end.effects.map(e=>e.payload.text)).toEqual(['Conferência concluída.','Data informada para a visita: 09/10/2027.']);
 expect(end.status).toBe('COMPLETED');
});
