import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { convertAutomationArtifact } from '../../src/modules/automation-integrations/importer.js';
import { executeAutomation, validateAutomationGraph } from '../../src/modules/automations/engine.js';

it('importa o exemplo distribuído pelo editor e resolve o script no motor real sem IO externo',async()=>{
  const raw=readFileSync(new URL('../../../web/public/exemplo-bot-jrc.json',import.meta.url),'utf8');
  const {report,graph}=convertAutomationArtifact('AUTO',raw);
  expect(report.summary).toMatchObject({exact:4,total:4,manualReviewRequired:false});
  expect(validateAutomationGraph(graph)).toEqual([]);
  const result=await executeAutomation({automationId:'teste',version:1,graph},
    {text:'biblioteca',now:new Date(),eventType:'MESSAGE'},async()=>{throw Error('sem subfluxo')});
  expect(result.effects.map(e=>e.payload.text)).toEqual(['Você escreveu BIBLIOTECA.']);
});

it.each([
  {responses:['1'], answer:'O encontro do clube é sábado, às 10h.', choice:'1'},
  {responses:['x','2','Ficção e ciência'], answer:'Sua sugestão foi FICÇÃO E CIÊNCIA.', choice:'2'},
  {responses:['7','9'], answer:'O menu foi encerrado após duas tentativas. Envie outra mensagem para recomeçar.', choice:undefined},
])('importa o exemplo do clube e trata a sequência $responses sem integração',async({responses,answer,choice})=>{
  const raw=readFileSync(new URL('../../../../docs/ligo/exemplo-clube-leitura.json',import.meta.url),'utf8');
  const {report,graph}=convertAutomationArtifact('AUTO',raw);
  expect(report.summary).toMatchObject({exact:8,total:8,manualReviewRequired:false});
  expect(validateAutomationGraph(graph)).toEqual([]);
  const flow={automationId:'clube',version:1,runtimeStateVersion:2 as const,graph};
  const send=(text:string,state?:Parameters<typeof executeAutomation>[3])=>{
    const now=new Date();
    const waitId=state?.waiting?.waitId;
    return executeAutomation(flow,{text,eventType:'MESSAGE',now,
      ...(waitId?{inputWait:{waitId,admittedAt:now.getTime()}}:{})},
      async()=>{throw Error('sem subfluxo')},state);
  };
  let result=await send('Oi');
  expect(result.effects[0]?.payload.text).toContain('Escolha uma opção');
  for(const text of responses){
    expect(result.status).toBe('WAITING');
    expect(result.effects.map(e=>e.kind)).toEqual(['SEND_TEXT']);
    result=await send(text,result.state);
  }
  expect(result.status).toBe('COMPLETED');
  expect(result.state.variables.escolha).toBe(choice);
  expect(result.effects.map(e=>[e.kind,e.payload.text])).toEqual([['SEND_TEXT',answer]]);
});
