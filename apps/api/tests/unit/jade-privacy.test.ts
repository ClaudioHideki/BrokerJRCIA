import {it,expect,vi} from 'vitest';
import {executeAutomation} from '../../src/modules/automations/engine.js';
import {createAutomationAiEffectDispatcher} from '../../src/modules/automations/ai-effect.js';
import type {PublishedAutomation,RuntimeInput,RuntimeState} from '../../src/modules/automations/types.js';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const link='https://example.test/jade/identidade#segredo-do-formulario';
const data={aiConfigVersion:1,operation:'generate',model:'test-model',target:'resposta',
  credentialId:id(4),credentialRevision:1,timeoutMs:1000,maxOutputTokens:200,maxResponseBytes:2048,maxCostMicros:500,
  content:'Solicitação {{message}}. Contexto {{contexto}}. {{linkSeguro}}'};
function flow(jade=true):PublishedAutomation{
  return {automationId:id(1),version:1,runtimeStateVersion:2,graph:{
    nodes:[
      {id:'start',type:'start',data:{entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS',audioInputVersion:1,audioReplyMode:'MATCH'}},
      {id:'info',type:'ai-generate',data},
      ...(jade?[{id:'wait_identity',type:'http',data:{jadeConfigVersion:1,operation:'WAIT',target:'validacao'}}]:[]),
    ].map(node=>({...node,label:node.id,position:{x:0,y:0}})) as PublishedAutomation['graph']['nodes'],
    edges:[{id:'a',source:'start',target:'info',port:'next'}],
  }};
}
const text:RuntimeInput={eventType:'MESSAGE',text:'Suporte para internet, meu CPF 123.456.789-00',now:new Date()};
const voice:RuntimeInput={...text,text:'',media:{source:'CANONICAL_MESSAGE',messageId:id(2),mediaId:id(3),kind:'audio',fileName:'a.ogg'},
  jadeVoice:{messageId:id(2),mediaId:id(3),text:'Suporte para internet, CNPJ 12.345.678/0001-00'}};
async function process(input:RuntimeInput,jade=true,previous?:RuntimeState){
  const root=flow(jade);
  const result=await executeAutomation(root,input,async()=>root,previous);
  const effect=result.effects[0]!;
  expect(effect.kind).toBe('IO_AI');
  return effect.payload;
}
it.each([text,voice])('masks typed and transcribed documents before persisting AI work',async input=>{
  const payload=await process(input);
  expect(JSON.stringify(payload)).not.toMatch(/123\.456|12\.345\.678/);
  expect(JSON.stringify(payload)).toMatch(/Suporte para internet/);
});
it('blocks document variants, form links and access tokens in the dispatched AI request, including prior context',async()=>{
  const previous:RuntimeState={runtimeStateVersion:2,version:1,automationId:id(1),nodeId:'info',stack:[],steps:5,
    variables:{contexto:'Problema técnico. CPF 12345678911 e CNPJ 12 345 678 0001 00. '+link,
      linkSeguro:link,contact:'private-contact',privateData:{token:'private-token'}}};
  const payload=await process({...text,text:'Internet lenta. '+link},true,previous);
  expect(JSON.stringify(payload)).not.toMatch(/private-contact|private-token|segredo-do-formulario|12345678911|12 345 678/);
  expect(previous.variables.linkSeguro).toEqual(link);
  const request=vi.fn(async()=>{throw Error('synthetic');});
  const dispatcher=createAutomationAiEffectDispatcher({
    request,begin:async()=>({secret:{baseUrl:'https://example.test',apiKey:'demo'},model:{name:'test-model',inputMicrosPerMillion:1,outputMicrosPerMillion:1},reservedMicros:500}),
    audit:async()=>{},commit:async()=>{},
  });
  await dispatcher.dispatch({id:id(8),organizationId:id(9),channelId:id(5),conversationId:id(7),executionId:id(6),
    leaseToken:id(11),kind:'IO_AI',nodeId:'info',ordinal:1,attempts:1,payload});
  expect(request).toHaveBeenCalledTimes(1);
  const call=JSON.stringify(request.mock.calls[0]);
  expect(call).toContain('Internet lenta');
  expect(call).not.toMatch(/private-contact|private-token|segredo-do-formulario|12345678911|12 345 678/);
});
it('does not pass spoken digit sequences to the conversational model',async()=>{
  const payload=await process({...voice,jadeVoice:{...voice.jadeVoice!,text:'Meu CPF é um dois três quatro cinco seis sete oito nove zero um.'}});
  expect(JSON.stringify(payload)).not.toContain('três quatro cinco');
});
it('leaves unrelated flows unchanged',async()=>{
  const payload=await process(text,false);
  expect(JSON.stringify(payload)).toContain('123.456.789-00');
});
