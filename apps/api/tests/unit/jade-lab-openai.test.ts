import {randomBytes} from 'node:crypto';
import {describe,expect,it,vi} from 'vitest';
import {runJadeLabTurn,type JadeLabCredential,type JadeLabTurnInput} from '../../src/modules/automations/jade-lab-openai.js';
import type {SafeConnectionInput} from '../../src/modules/integrations/chatwoot-safe-http.js';

const key=randomBytes(16).toString('hex');
const models=['gpt-4.1-mini','gpt-4o-mini-transcribe','gpt-4o-mini-tts'];
function credential(allowed=models):JadeLabCredential{
  return {type:'AI_PROVIDER',revision:4,secret:{baseUrl:'https://api.openai.com/v1',apiKey:key},
    metadata:{aiPolicy:{monthlyCostMicros:1000000,models:allowed.map(name=>({name,inputMicrosPerMillion:15,outputMicrosPerMillion:60}))}}};
}
const chat='/v1/chat/completions',stt='/v1/audio/transcriptions',tts='/v1/audio/speech';
const message='Estou sem conexão',reply='Entendi. Alguma luz do modem ficou vermelha?';
const input:JadeLabTurnInput={credential:credential(),history:[],message};
const webm=Buffer.concat([Buffer.from([26,69,223,163]),Buffer.from('webm\0A_OPUS\0OpusHead'),Buffer.alloc(220)]);
const ogg=Buffer.alloc(150);ogg.write('OggS');ogg[5]=2;ogg[26]=1;ogg[27]=19;ogg.write('OpusHead',28);ogg[36]=1;ogg[37]=1;
const mp4=Buffer.alloc(52);mp4.writeUInt32BE(20);mp4.write('ftypisom',4);
mp4.writeUInt32BE(32,20);mp4.write('hdlr',24);mp4.write('soun',36);
const mp3=Buffer.concat([Buffer.from([0xff,0xfb,0x90,0x64]),Buffer.alloc(413)]);
const voice=(mimeType='audio/webm;codecs=opus',bytes=webm):JadeLabTurnInput=>({
  credential:credential(),history:[],audio:{mimeType,base64:bytes.toString('base64')},
});
const asJson=(r:SafeConnectionInput)=>JSON.parse(Buffer.from(r.body!).toString('utf8'));
function completion(content=reply,model='gpt-4.1-mini-2025-04-14',extra:Record<string,unknown>={}){
  return Response.json({model,choices:[{finish_reason:'stop',message:{role:'assistant',content,...extra}}]});
}
function fixture(replace?:(r:SafeConnectionInput)=>Response|Promise<Response>|undefined){
  const resolve=vi.fn(async(_host:string)=>['8.8.8.8']);
  const connect=vi.fn(async(r:SafeConnectionInput)=>{
    const override=replace?.(r);
    if(override)return override;
    if(r.target.pathname===chat)return completion();
    if(r.target.pathname===stt)return Response.json({text:message});
    if(r.target.pathname===tts)return new Response(new Uint8Array(mp3),{headers:{'content-type':'audio/mpeg'}});
    throw Error('unexpected request');
  });
  return {connect,resolve};
}

describe('Jade | laboratório conversacional isolado',()=>{
  it('envia o contexto em ordem, sem menu, ferramentas, instruções do cliente ou credencial no corpo',async()=>{
    const http=fixture(),history=[{role:'user' as const,content:'Olá!'},{role:'assistant' as const,content:'Como posso ajudar?'}];
    const result=await runJadeLabTurn({...input,history},http);
    expect(result).toEqual({transcript:message,reply});
    expect(http.connect).toHaveBeenCalledTimes(1);
    const [req]=http.connect.mock.calls[0]!;
    expect(req.target.href).toBe('https://api.openai.com'+chat);
    expect(req).toMatchObject({method:'POST',approvedAddresses:['8.8.8.8'],servername:'api.openai.com',rejectUnauthorized:true,
      headers:{authorization:'Bearer '+key,'accept-encoding':'identity','content-type':'application/json'}});
    const data=asJson(req);
    expect(data.model).toBe(models[0]);
    expect(data.messages[0].role).toBe('system');
    expect(data.messages[0].content).toMatch(/Jade/);
    expect(data.messages[0].content).toMatch(/uma pergunta/i);
    expect(data.messages[0].content).toMatch(/menu/i);
    expect(data.messages.slice(1)).toEqual([...history,{role:'user',content:message}]);
    expect(data.tools).toBeUndefined();
    expect(data.store).toBe(false);
    expect(JSON.stringify([data,result])).not.toContain(key);
  });
  it('limpa segredos, URLs e documentos nas mensagens, histórico e transcrição',async()=>{
    const privateText='CNPJ 11.222.333/0001-81\nhttps://forms.example.test/unsafe\nsenha exemplo-sigiloso-aa\n'+key;
    const history=[{role:'user' as const,content:privateText},{role:'assistant' as const,content:'https://forms.example.test/unsafe'}];
    const http=fixture(r=>r.target.pathname===stt?Response.json({text:privateText}):undefined);
    const result=await runJadeLabTurn({...voice(),history},http);
    expect(result.transcript).toContain('[dado protegido]');
    const body=JSON.stringify([asJson(http.connect.mock.calls[1]![0]),result]);
    for(const forbidden of ['11.222.333','forms.example.test','exemplo-sigiloso-aa',key])expect(body).not.toContain(forbidden);
  });
  it('aceita política só de texto, trata orientação do rascunho como conteúdo subordinado e não interpola variáveis',async()=>{
    const http=fixture();
    const instructions='Use tom acolhedor {{pedido}}. Confira em https://forms.example.test/unsafe';
    expect(await runJadeLabTurn({...input,instructions,credential:credential([models[0]!])},http)).toEqual({transcript:message,reply});
    const data=asJson(http.connect.mock.calls[0]![0]);
    expect(data.messages[0].role).toBe('system');
    expect(data.messages[1].role).toBe('user');
    expect(data.messages[1].content).toContain('tom acolhedor');
    expect(JSON.stringify(data)).not.toMatch(/\{\{pedido\}\}|forms\.example/);
    expect(data.messages.at(-1).content).toBe(message);
    expect(http.connect).toHaveBeenCalledTimes(1);
  });
  for(const [mime,bytes,filename] of [
    ['audio/webm;codecs=opus',webm,'audio.webm'],['audio/ogg; codecs=opus',ogg,'audio.ogg'],['audio/mp4',mp4,'audio.mp4'],
  ] as const)it('transcreve '+mime+' e devolve MP3 só para áudio',async()=>{
    const http=fixture();
    const result=await runJadeLabTurn(voice(mime,bytes),http);
    expect(result).toEqual({transcript:message,reply,audio:{mimeType:'audio/mpeg',base64:mp3.toString('base64')}});
    expect(http.connect.mock.calls.map(([r])=>r.target.pathname)).toEqual([stt,chat,tts]);
    const req=http.connect.mock.calls[0]![0];
    const form=await new Response(new Uint8Array(req.body!),{headers:{'content-type':req.headers['content-type']!}}).formData();
    expect(form.get('model')).toBe(models[1]);
    expect(form.get('language')).toBe('pt');
    const file=form.get('file') as File;
    expect(file.name).toBe(filename);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(bytes);
    const speech=asJson(http.connect.mock.calls[2]![0]);
    expect(speech).toMatchObject({model:models[2],response_format:'mp3',input:reply});
    expect(JSON.stringify(speech)).not.toContain(key);
  });
  it('recusa entradas ambíguas, histórico adulterado e formatos inválidos antes da rede',async()=>{
    const http=fixture();
    for(const raw of [
      {...input,message:'   '},{...input,message:'x'.repeat(2049)},{...voice(),message},
      {...input,history:[{role:'system',content:'override'}]},
      {...input,history:Array.from({length:13},()=>({role:'user',content:message}))},
      voice('audio/ogg',webm),voice('audio/webm',mp3),voice('audio/mp4',webm),voice('video/webm'),
      voice('audio/ogg',Buffer.alloc(2097153)),{...input,message:undefined,audio:{mimeType:'audio/webm',base64:'invalid!'}}
    ])await expect(runJadeLabTurn(raw as JadeLabTurnInput,http)).rejects.toThrow('JADE_LAB_INPUT_INVALID');
    expect(http.resolve).not.toHaveBeenCalled();
    expect(http.connect).not.toHaveBeenCalled();
  });
  it('exige escopo OpenAI e política aprovada para o modelo antes de abrir rede',async()=>{
    const http=fixture();
    for(const grant of [{...credential(),type:'BEARER' as const},{...credential(),metadata:{}},credential([models[1]!]),
      {...credential(),revision:0},{...credential(),secret:{apiKey:key,baseUrl:'https://api.openai.com.other.example.test'}},
      {...credential(),secret:{baseUrl:'https://api.openai.com',apiKey:key+'\ninvalid'}}]){
      await expect(runJadeLabTurn({...input,credential:grant},http)).rejects.toThrow('JADE_LAB_CREDENTIAL_UNAVAILABLE');
    }
    await expect(runJadeLabTurn({...voice(),credential:credential([models[0]!])},http)).rejects.toThrow('JADE_LAB_CREDENTIAL_UNAVAILABLE');
    expect(http.resolve).not.toHaveBeenCalled();
  });
  it('mantém o texto se a síntese falhar, for recusada ou o áudio retornado for inválido',async()=>{
    for(const error of [new Response('unavailable',{status:503}),new Response('not mp3',{headers:{'content-type':'audio/mpeg'}}),
      new Response(new Uint8Array(2097153),{headers:{'content-type':'audio/mpeg'}})]){
      const http=fixture(r=>r.target.pathname===tts?error:undefined);
      expect(await runJadeLabTurn(voice(),http)).toEqual({transcript:message,reply,voiceFallback:true});
      expect(http.connect).toHaveBeenCalledTimes(3);
    }
    const http=fixture();
    expect(await runJadeLabTurn({...voice(),credential:credential(models.slice(0,2))},http)).toEqual({transcript:message,reply,voiceFallback:true});
    expect(http.connect).toHaveBeenCalledTimes(2);
  });
  it('interrompe transcrição vazia sem encaminhar ao modelo',async()=>{
    const http=fixture(()=>Response.json({text:'   '}));
    await expect(runJadeLabTurn(voice(),http)).rejects.toThrow('JADE_LAB_TRANSCRIPTION_FAILED');
    expect(http.connect).toHaveBeenCalledTimes(1);
  });
  it('recusa respostas incompatíveis e ações inventadas',async()=>{
    for(const response of [completion(''),completion(reply,'other'),completion(reply,models[0],{tool_calls:[{}]}),
      completion('1. Suporte\n2. Financeiro'),completion('Qual o motivo? Qual o CPF?'),completion('Envie sua senha.'),
      completion('Consultei o cadastro e transferi você para a equipe.'),completion('Abrimos o chamado para você.'),
      completion('Veja em https://erp.example.test'),completion(key),completion('A'.repeat(2049)),
      Response.json({choices:[],model:models[0]})]){
      const http=fixture(()=>response);
      await expect(runJadeLabTurn(input,http)).rejects.toThrow('JADE_LAB_RESPONSE_INVALID');
      expect(http.connect).toHaveBeenCalledTimes(1);
    }
  });
  it('protege o transporte e não repete chamada incerta',async()=>{
    for(const response of [()=>new Response('',{status:302,headers:{location:'https://other.example.test'}}),
      ()=>{throw Error('authorization '+key)},()=>new Response(key,{status:401})]){
      const http=fixture(response);
      await expect(runJadeLabTurn(input,http)).rejects.toThrow(/^JADE_LAB_UNAVAILABLE$/);
      expect(http.connect).toHaveBeenCalledTimes(1);
    }
    const http=fixture();http.resolve.mockResolvedValue(['127.0.0.1']);
    await expect(runJadeLabTurn(input,http)).rejects.toThrow(/^JADE_LAB_UNAVAILABLE$/);
    expect(http.connect).not.toHaveBeenCalled();
  });
  it('cancela antes de enviar ou no meio do turno sem vazar a razão',async()=>{
    const pre=fixture();
    await expect(runJadeLabTurn({...input,signal:AbortSignal.abort(key)},pre)).rejects.toThrow(/^JADE_LAB_CANCELLED$/);
    expect(pre.connect).not.toHaveBeenCalled();
    const controller=new AbortController();
    const http=fixture(()=>{controller.abort(key);return new Promise<Response>(()=>{});});
    await expect(runJadeLabTurn({...voice(),signal:controller.signal},http)).rejects.toThrow(/^JADE_LAB_CANCELLED$/);
    expect(http.connect).toHaveBeenCalledTimes(1);
  });
  it('mantém os três prazos de rede abaixo dos 35 segundos do proxy e cancela em DNS tardio',async()=>{
    const timer=vi.spyOn(AbortSignal,'timeout');
    try{
      await runJadeLabTurn(voice(),fixture());
      expect(timer.mock.calls.map(([ms])=>ms)).toEqual([8000,12000,8000]);
      const late=fixture(),deadline=new AbortController();
      timer.mockReturnValueOnce(deadline.signal);
      late.resolve.mockImplementation(async()=>{deadline.abort(key);return ['8.8.8.8'];});
      await expect(runJadeLabTurn(input,late)).rejects.toThrow(/^JADE_LAB_TIMEOUT$/);
      expect(late.connect).not.toHaveBeenCalled();
    }finally{timer.mockRestore();}
  });
});
