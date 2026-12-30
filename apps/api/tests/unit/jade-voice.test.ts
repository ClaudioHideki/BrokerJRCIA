import {describe,expect,it,vi} from 'vitest';
import {createJadeSpeechAdapter,loadJadeVoiceScope,transcribeJadeAudio,voiceReplyText} from '../../src/modules/automations/jade-voice.js';
import {admitJadeAudio,markJadeReplies} from '../../src/modules/automations/jade-voice.js';
import type {SafeConnectionInput} from '../../src/modules/integrations/chatwoot-safe-http.js';
import {executeAutomation} from '../../src/modules/automations/engine.js';
import {createAutomationEffectDispatcher} from '../../src/commands/automation-worker.js';
import {authorizeJadeSpeech,createJadeVoiceRuntime} from '../../src/modules/automations/jade-voice-runtime.js';
import {readManagedOpenAI} from '../../src/modules/automation-integrations/credentials.js';
import {createPostgresAutomationRepository,type OutboxRow} from '../../src/modules/automations/repository.js';
import * as authority from '../../src/modules/attendance/runtime-authority.js';
import type {PublishedAutomation,RuntimeInput} from '../../src/modules/automations/types.js';

const id = (n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const audio = {source:'CANONICAL_MESSAGE' as const,kind:'audio' as const,fileName:'teste.ogg',messageId:id(1),mediaId:id(2)};
const entry = {entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS',audioInputVersion:1,audioReplyMode:'MATCH'};
const root:PublishedAutomation = {
  automationId:id(3),version:5,runtimeStateVersion:2,
  graph:{schemaVersion:1,nodes:[
    {id:'start',type:'start',data:entry},
    {id:'question',type:'input',data:{inputConfigVersion:2,inputType:'text',variable:'assunto',text:'Qual o assunto?',maxAttempts:2}},
    {id:'end',type:'end',data:{}}
  ].map(n=>({...n,label:n.id,position:{x:0,y:0}})) as PublishedAutomation['graph']['nodes'],
  edges:[{id:'a',source:'start',target:'question',port:'next'},
    ...['next','exhausted','success'].map(port=>({id:port,source:'question',target:'end',port}))]},
};
const start:RuntimeInput = {eventType:'MESSAGE',now:new Date(),media:audio,text:'forjado',payload:{jadeVoice:{text:'forjado'}}};
const run = (input:RuntimeInput)=>executeAutomation(root,input,async()=>root);
const policy={organizationId:id(4),channelId:id(5),automationId:id(3),version:5,credentialId:id(6),credentialRevision:1,
  inputNodes:['question'],replyNodes:['natural'],maxMonthlyCalls:25};
it('keeps the ordinary claim unchanged and gates only the voice pilot before limiting candidates',async()=>{
  async function selection(org:string,setting?:string){
    vi.stubEnv('JADE_VOICE_SCOPE_JSON',setting);
    const query=vi.fn(async(_sql:string,_args:unknown[])=>({rows:[],rowCount:0}));
    await createPostgresAutomationRepository().claimExecution({query} as never,org,id(11),120000);
    return query.mock.calls[0]!;
  }
  try{
    const ordinary=await selection(policy.organizationId);
    expect(ordinary[0]).not.toContain('messaging_media');
    expect(await selection(policy.organizationId,JSON.stringify({...policy,organizationId:id(99)}))).toEqual(ordinary);
    const [sql,parameters]=await selection(policy.organizationId,JSON.stringify(policy));
    expect(parameters).toEqual([policy.organizationId,policy.channelId,policy.automationId,policy.version]);
    expect(sql).toMatch(/messaging_media[\s\S]*limit 50/iu);
  }finally{vi.unstubAllEnvs();}
});
describe('saída de voz no despacho canônico',()=>{
  it('does not sleep or call the provider for expired pending media and rechecks human takeover',async()=>{
    const native={...policy,integrationId:id(15),accountId:1,inboxId:62,destinationRevision:4};
    const tx={query:async(sql:string)=>({rowCount:1,rows:[sql.includes('FROM messaging_messages')?audio:{...native,graph:root.graph,
      connectionStatus:'READY',accountStatus:'READY',approvalStatus:'APPROVED',status:'PENDING'}]})} as never;
    const read=vi.fn(async()=>{throw Error('MEDIA_NOT_READY');}),adapter=vi.fn();
    const allowed=vi.spyOn(authority,'runtimeAuthorityAllows').mockResolvedValue(true);
    try{
      const runtime=createJadeVoiceRuntime({environment:{JADE_VOICE_SCOPE_JSON:JSON.stringify(policy),
        JADE_NATIVE_CONFIG_JSON:JSON.stringify(native)},media:{read,writeUpload:vi.fn()},adapter,transact:(_,run)=>run(tx)})!;
      const pending=await runtime.prepareInput({...policy,id:id(11),conversationId:id(12),leaseToken:id(13),state:{},
        input:{eventType:'MESSAGE',messageId:audio.messageId,inputMedia:audio}} as never);
      expect(allowed).toHaveBeenCalledOnce();
      expect(read).not.toHaveBeenCalled();
      expect(adapter).not.toHaveBeenCalled();
      await expect(pending!.validate(tx,audio)).resolves.toBeNull();
      allowed.mockResolvedValue(false);
      await expect(pending!.validate(tx,audio)).rejects.toThrow('JADE_VOICE_AUTHORITY_LOST');
    }finally{allowed.mockRestore();}
  });
  it('will not start the adapter without a matching native destination scope',()=>{
    const native={organizationId:id(4),channelId:id(5),automationId:id(3),version:5,integrationId:id(15),
      accountId:1,inboxId:62,destinationRevision:4};
    const runtime=(value:object)=>createJadeVoiceRuntime({media:undefined,transact:async()=>{throw Error('unexpected');},
      environment:{JADE_VOICE_SCOPE_JSON:JSON.stringify(policy),JADE_NATIVE_CONFIG_JSON:JSON.stringify(value)}});
    expect(runtime({})).toBeUndefined();
    expect(runtime({...native,channelId:id(99)})).toBeUndefined();
    expect(runtime({...native,destinationRevision:0})).toBeUndefined();
    expect(runtime(native)?.scope).toEqual(policy);
  });
  const item:OutboxRow={id:id(8),organizationId:id(4),channelId:id(5),conversationId:id(7),executionId:id(9),
    leaseToken:id(11),kind:'SEND_TEXT',nodeId:'natural',ordinal:1,attempts:1,
    payload:{text:'Tudo bem?',jadeVoice:{automationId:id(3),version:5}}};
  function dispatcher(phase:'ready'|'no-media'|'human'){
    const enqueueOutgoing=vi.fn(async(_tx,output)=>({message:{id:id(12),...output}}));
    const command=createAutomationEffectDispatcher({
      messaging:{enqueueOutgoing} as never,
      transact:async(_org,run)=>run({query:async()=>({rows:[{transport:'BROKER_TRANSPORT'}],rowCount:1})} as never),
      jadeVoice:{prepareReply:async()=>({
        content:phase==='ready'?{type:'MEDIA',kind:'audio',mediaId:id(13),fileName:'jade.ogg',voice:true}:undefined,
        validate:async()=>{if(phase==='human')throw Error('JADE_VOICE_AUTHORITY_LOST');},
      })} as never,
    });
    return {command,enqueueOutgoing};
  }
  it('queues a single note with the existing text effect key',async()=>{
    const {command,enqueueOutgoing}=dispatcher('ready');
    await expect(command.dispatch(item)).resolves.toMatchObject({kind:'SENT'});
    expect(enqueueOutgoing).toHaveBeenCalledTimes(1);
    expect(enqueueOutgoing.mock.calls[0]![1]).toMatchObject({idempotencyKey:'automation:'+item.id,
      content:{type:'MEDIA',kind:'audio',voice:true,mediaId:id(13)}});
  });
  it('queues only text if synthesis fails before enqueue',async()=>{
    const {command,enqueueOutgoing}=dispatcher('no-media');
    await command.dispatch(item);
    expect(enqueueOutgoing.mock.calls.map(c=>c[1].content)).toEqual([{type:'TEXT',text:'Tudo bem?'}]);
  });
  it('does not fall back to text or retry after authority was lost',async()=>{
    const {command,enqueueOutgoing}=dispatcher('human');
    await expect(command.dispatch(item)).resolves.toMatchObject({kind:'FAILED'});
    expect(enqueueOutgoing).not.toHaveBeenCalled();
  });
});
function opus(channels=1){
  const bytes=new Uint8Array(100);
  bytes.set(Buffer.from('OggS'));bytes[5]=2;bytes.set([1,19],26);bytes.set(Buffer.from('OpusHead'),28);
  bytes[36]=1;bytes[37]=channels;
  return {fileName:'entrada.ogg',bytes,kind:'audio' as const,mimeType:'audio/ogg'};
}
describe('credencial da voz da Jade',()=>{
  const secret={apiKey:'synthetic',baseUrl:'https://api.openai.com/v1'};
  const managed={type:'AI_PROVIDER' as const,revision:4,...readManagedOpenAI({openaiModel:'gpt-6-luna'},secret)!};
  const allowed=(...models:string[])=>({monthlyCostMicros:1000000,
    models:models.map(name=>({name,inputMicrosPerMillion:0,outputMicrosPerMillion:0}))});
  const oldPolicy=allowed('gpt-4o-mini-transcribe','gpt-4o-mini-tts');
  it('accepts the actual managed policy for voice and distinguishes the two audit reservations',()=>{
    expect(authorizeJadeSpeech(managed,4,'transcribe')).toMatchObject({managed:true,model:'gpt-transcribe'});
    expect(authorizeJadeSpeech(managed,4,'synthesize')).toMatchObject({managed:true,model:'gpt-audio-1.5'});
  });
  it('keeps old explicitly granted credentials on their previous route',()=>{
    const previous={...managed,metadata:{aiPolicy:oldPolicy}};
    expect(authorizeJadeSpeech(previous,4,'transcribe')).toMatchObject({managed:false,model:'gpt-4o-mini-transcribe'});
    expect(authorizeJadeSpeech(previous,4,'synthesize')).toMatchObject({managed:false,model:'gpt-4o-mini-tts'});
  });
  it('rejects wrong credential type, revision, host or policy without selecting an alternate model',()=>{
    const transcriptionOnly={...managed,metadata:{openaiModel:'gpt-6-luna',aiPolicy:allowed('gpt-6-luna','gpt-transcribe')}};
    expect(authorizeJadeSpeech(transcriptionOnly,4,'transcribe').model).toBe('gpt-transcribe');
    for(const candidate of [
      transcriptionOnly,{...managed,type:'HTTP_HEADER' as const},{...managed,revision:3},
      {...managed,secret:{...secret,baseUrl:'https://other.invalid'}},
      {...managed,metadata:{...managed.metadata,aiPolicy:oldPolicy}},
      {...managed,metadata:{...managed.metadata,openaiModel:'gpt-audio-1.5'}},
    ])expect(()=>authorizeJadeSpeech(candidate,4,'synthesize')).toThrow('JADE_VOICE_CREDENTIAL_UNAVAILABLE');
  });
});
describe('adaptador de voz da Jade',()=>{
  const connect=async(input:SafeConnectionInput)=>{
    expect(input.approvedAddresses).toEqual(['8.8.8.8']);
    expect(input.servername).toBe('api.openai.com');
    if(input.target.pathname==='/v1/audio/transcriptions'){
      const data=await new Response(Buffer.from(input.body!),{headers:input.headers}).formData();
      expect(data.get('language')).toBe('pt');
      expect(data.get('file')).toMatchObject({name:'audio.ogg',size:100});
      return Response.json({text:'  Preciso de ajuda  '});
    }
    expect(input.target.pathname).toBe('/v1/audio/speech');
    expect(JSON.parse(Buffer.from(input.body!).toString())).toMatchObject({input:'Tudo bem?',response_format:'opus'});
    return new Response(opus().bytes);
  };
  const safe={apiKey:'synthetic',connect,resolve:async()=>['8.8.8.8']};
  const recorded=Buffer.from(opus().bytes).toString('base64');
  function readback(transcript='Tudo bem?',data=recorded){
    return {model:'gpt-audio-1.5',choices:[{finish_reason:'stop',message:{role:'assistant',audio:{transcript,data}}}]};
  }
  it.each([
    ['Sou a Jade da JRC. O PABX está sem serviço?', 'Sou a Jade da J. R. C., o P-A-B-X está sem serviço?'],
    ['Aqui é a JRC. Seu PABX recebe chamadas?', 'Aqui é a jota érre cê. Seu pê a bê xis recebe chamadas?'],
    ['A URA da JRC atende pelo WhatsApp.', 'A U R A da J R C atende pelo Whats App!'],
    ['A conta SIP usa Wi-Fi?', 'A conta S.I.P. usa wifi?'],
    ['O suporte funciona vinte e quatro horas.', 'O suporte funciona 24h.'],
    ['O atendimento vai até as dezoito horas.', 'O atendimento vai até as 18 horas.'],
    ['Afeta uma linha ou dois ramais?', 'Afeta 1 linha ou 2 ramais?'],
    ['Já testou três vezes?', 'Já testou 3 vezes?'],
    ['Entendi.\r\nO ramal toca?', 'Entendi. O ramal toca?'],
  ])('keeps the approved wording when the voice transcript spells out %s',async (approved,transcript)=>{
    const request=vi.fn(async()=>Response.json(readback(transcript)));
    await expect(createJadeSpeechAdapter({...safe,managed:true,connect:request}).synthesize(approved))
      .resolves.toMatchObject({kind:'audio',mimeType:'audio/ogg',bytes:opus().bytes});
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['O PABX não funciona.', 'O P A B X funciona.'],
    ['Não precisa reiniciar.', 'Não, precisa reiniciar.'],
    ['Não precisa reiniciar.', 'Não... precisa reiniciar.'],
    ['Não, precisa reiniciar.', 'Não precisa reiniciar.'],
    ['Não desligue o aparelho.', 'Não , desligue o aparelho.'],
    ['Nunca desligue o aparelho.', 'Nunca! Desligue o aparelho.'],
    ['Três ramais ou duas linhas?', '2 ramais ou 3 linhas?'],
    ['Já testou três vezes?', 'Já testou -3 vezes?'],
    ['São duas linhas.', 'São 2,0 linhas.'],
    ['O suporte funciona vinte e quatro horas.', 'O suporte funciona 24 horas por dia.'],
    ['Sou a Jade da JRC.', 'Sou a Jade da J R T.'],
    ['Tudo bem?', 'Tudo % bem?'],
    ['O ramal toca?', 'O ramal toca? Informe seu código.'],
  ])('does not approximate unsafe or different readings of %s',async (approved,transcript)=>{
    const request=vi.fn(async()=>Response.json(readback(transcript)));
    await expect(createJadeSpeechAdapter({...safe,managed:true,connect:request}).synthesize(approved))
      .rejects.toThrow('JADE_VOICE_INVALID_RESPONSE');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each(['Ramal 123', 'Contato 5555', 'CPF\nna segunda linha', 'Informe sua senha.', 'Acesse\nhttps://example.invalid',
    'Procure o seu boleto.', 'Leia [dado protegido].', 'Informe o seu e-mail.', 'Basta digitar\u0000aqui.'])(
    'keeps protected content out of voice calls — %s',async approved=>{
      const request=vi.fn(async()=>Response.json(readback(approved)));
      await expect(createJadeSpeechAdapter({...safe,managed:true,connect:request}).synthesize(approved))
        .rejects.toThrow('JADE_VOICE_TEXT_ONLY');
      expect(request).not.toHaveBeenCalled();
    });
  it('uses a file upload with plural language hints for managed WhatsApp transcription',async()=>{
    const adapter=createJadeSpeechAdapter({...safe,managed:true,connect:async input=>{
      expect(input.target.href).toBe('https://api.openai.com/v1/audio/transcriptions');
      const data=await new Response(Buffer.from(input.body!),{headers:input.headers}).formData();
      expect(data.get('model')).toBe('gpt-transcribe');
      expect(data.getAll('languages[]')).toEqual(['pt']);
      expect(data.has('language')).toBe(false);
      expect(data.get('response_format')).toBe('json');
      expect(data.get('file')).toMatchObject({name:'audio.ogg',size:100,type:'audio/ogg'});
      return Response.json({text:'Preciso de ajuda',languages:[{code:'pt'}]});
    }});
    await expect(adapter.transcribe(opus())).resolves.toBe('Preciso de ajuda');
  });
  it('generates a single bounded Opus reading of the approved reply for a managed credential',async()=>{
    const request=vi.fn(async(_input:SafeConnectionInput)=>Response.json(readback('Tudo bem.')));
    const adapter=createJadeSpeechAdapter({...safe,managed:true,connect:request});
    await expect(adapter.synthesize('Tudo bem?')).resolves.toMatchObject({kind:'audio',mimeType:'audio/ogg',bytes:opus().bytes});
    await expect(adapter.synthesize('Código de acesso')).rejects.toThrow('JADE_VOICE_TEXT_ONLY');
    expect(request).toHaveBeenCalledTimes(1);
    const input=request.mock.calls[0]![0];
    expect(input.target.href).toBe('https://api.openai.com/v1/chat/completions');
    const payload=JSON.parse(Buffer.from(input.body!).toString());
    expect(payload).toMatchObject({model:'gpt-audio-1.5',modalities:['text','audio'],audio:{voice:'coral',format:'opus'},
      stream:false,store:false,max_completion_tokens:1024,messages:[{role:'system'},{role:'user',content:expect.stringContaining('"Tudo bem?"')}]});
    expect(payload.tools).toBeUndefined();
  });
  it.each(['Meu ramal precisa de suporte.','O aparelho diz "sem sinal".'])('quotes the approved text inside an explicit reading request — %s',async text=>{
    const request=vi.fn(async(_input:SafeConnectionInput)=>Response.json(readback(text)));
    await createJadeSpeechAdapter({...safe,managed:true,connect:request}).synthesize(text);
    expect(request).toHaveBeenCalledTimes(1);
    const {messages}=JSON.parse(Buffer.from(request.mock.calls[0]![0].body!).toString());
    expect(messages[1].content).toBe('Leia em voz alta somente o texto entre aspas, palavra por palavra, sem responder nem acrescentar nada.\n'+JSON.stringify(text));
  });
  it('rejects altered speech, tool use, invalid or incomplete audio without retrying a deprecated endpoint',async()=>{
    const response=readback(),choice=response.choices[0]!;
    for(const payload of [
      readback('Tudo resolvido?'),readback('Tudo bem?',recorded+'!'),
      readback('Tudo bem?',Buffer.from(opus(2).bytes).toString('base64')),
      {...response,model:'other-model'},{...response,model:'gpt-audio-1.5-2000-01-01'},
      {...response,choices:[{...choice,finish_reason:'length'}]},
      {...response,choices:[{...choice,message:{...choice.message,tool_calls:[{type:'function'}]}}]},
      {...response,choices:[{...choice,message:{...choice.message,refusal:'Não posso.'}}]},
    ]){
      const request=vi.fn(async()=>Response.json(payload));
      await expect(createJadeSpeechAdapter({...safe,managed:true,connect:request}).synthesize('Tudo bem?')).rejects.toThrow();
      expect(request).toHaveBeenCalledTimes(1);
    }
  });
  it('transcribes the binary audio in Portuguese and returns valid WhatsApp mono Opus',async()=>{
    const adapter=createJadeSpeechAdapter(safe);
    await expect(adapter.transcribe(opus())).resolves.toBe('Preciso de ajuda');
    await expect(adapter.synthesize('Tudo bem?')).resolves.toMatchObject({kind:'audio',mimeType:'audio/ogg',bytes:opus().bytes});
  });
  it('does not connect to private addresses or send malformed audio',async()=>{
    const socket=vi.fn(connect);
    await expect(createJadeSpeechAdapter({...safe,connect:socket,resolve:async()=>['127.0.0.1']}).transcribe(opus())).rejects.toThrow();
    await expect(createJadeSpeechAdapter({...safe,connect:socket}).transcribe(opus(2))).rejects.toThrow();
    expect(socket).not.toHaveBeenCalled();
  });
  it('rejects redirected, non-audio or stereo responses',async()=>{
    for(const response of [new Response(null,{status:302}),Response.json({ok:true}),new Response(opus(2).bytes)]){
      await expect(createJadeSpeechAdapter({...safe,connect:async()=>response}).synthesize('Olá')).rejects.toThrow();
    }
  });
  it('returns silence for a late transcript, an empty result or spoken confirmation',async()=>{
    const late=vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await transcribeJadeAudio(opus(),{transcribe:async()=>'fora do prazo'},late)).toBeNull();
    for(const text of ['','sim','Confirmo!','  ','{{segredo}}']){
      expect(await transcribeJadeAudio(opus(),{transcribe:async()=>text},async()=>true)).toBeNull();
    }
  });
  it('requires one explicit, bounded voice policy and keeps protected replies in writing',()=>{
    expect(loadJadeVoiceScope('')).toBeUndefined();
    expect(loadJadeVoiceScope(JSON.stringify({...policy,channelId:'*'}))).toBeUndefined();
    expect(loadJadeVoiceScope(JSON.stringify(policy))).toEqual(policy);
    for(const text of ['https://example.test','Protocolo X','Boleto','CPF','Meu Pix','Seu código 12345','Informe seu e-mail','R$ 40,00','Acesse example.com.br']){
      expect(voiceReplyText(text)).toBeNull();
    }
    expect(voiceReplyText('  O que houve?  ')).toBe('O que houve?');
  });
});
describe('voz da Jade no Flow',()=>{
  it('only promotes a second verified audio in a scoped free-text wait',async()=>{
    const first=await run(start);
    const execution={...policy,state:first.state,status:'WAITING'};
    expect(admitJadeAudio(policy,execution,root.graph,audio)).toBe(true);
    expect(admitJadeAudio(policy,{...execution,version:6},root.graph,audio)).toBe(false);
    expect(admitJadeAudio(policy,{...execution,channelId:id(9)},root.graph,audio)).toBe(false);
    expect(admitJadeAudio(policy,{...execution,status:'HANDOFF'},root.graph,audio)).toBe(false);
    expect(admitJadeAudio(policy,execution,root.graph,{source:'SIMULATION_FIXTURE',fileName:'teste',kind:'audio'})).toBe(false);
    expect(admitJadeAudio(undefined,execution,root.graph,audio)).toBe(false);
    const confirm={...root.graph,nodes:root.graph.nodes.map(n=>n.id==='question'?{...n,data:{...n.data,variable:'confirmacao'}}:n)};
    expect(admitJadeAudio(policy,execution,confirm,audio)).toBe(false);
  });
  it('applies voice only on approved reply effects after audio',async()=>{
    const result=await run(start);
    const execution={...policy,state:result.state,status:'WAITING'};
    result.effects=['natural','other'].map((nodeId,ordinal)=>({nodeId,ordinal,kind:'SEND_TEXT',payload:{text:'Tudo bem?'}}));
    markJadeReplies(policy,execution,root.graph,result);
    expect(result.effects[0]?.payload.jadeVoice).toEqual({automationId:id(3),version:5});
    expect(result.effects[1]?.payload.jadeVoice).toBeUndefined();
    result.state.lastInputFormat='text';
    result.effects[0]!.payload={text:'Tudo bem?'};
    markJadeReplies(policy,execution,root.graph,result);
    expect(result.effects[0]?.payload.jadeVoice).toBeUndefined();
  });
  it('only a worker transcript for this exact Meta audio can supply message',async()=>{
    expect((await run(start)).state.variables.message).toBe('');
    expect((await run({...start,jadeVoice:{messageId:id(7),mediaId:id(2),text:'outro'}})).state.variables.message).toBe('');
    const result = await run({...start,jadeVoice:{messageId:id(1),mediaId:id(2),text:'Quero suporte'}});
    expect(result.state.variables.message).toBe('Quero suporte');
    expect(result.state.lastInputFormat).toBe('audio');
  });
  it('accepts speech at a text wait and switches back to text on a typed turn',async()=>{
    const previous = (await run(start)).state;
    const input = {...start,inputWait:{waitId:previous.waiting!.waitId!,admittedAt:Date.now()}};
    const result = await executeAutomation(root,{...input,jadeVoice:{messageId:id(1),mediaId:id(2),text:'Sem sinal'}},async()=>root,previous);
    expect(result.state.variables.assunto).toBe('Sem sinal');
    expect(result.state.lastInputFormat).toBe('audio');
    const typed = await executeAutomation(root,{...input,media:undefined,text:'Digitado'} as RuntimeInput,async()=>root,previous);
    expect(typed.state.variables.assunto).toBe('Digitado');
    expect(typed.state.lastInputFormat).toBe('text');
    await expect(executeAutomation(root,input,async()=>root,previous)).rejects.toThrow('AUTOMATION_INPUT_MEDIA_VERSION_MISMATCH');
  });
  it('retains the question on missing speech without counting a bad attempt',async()=>{
    const previous=(await run(start)).state;
    const result=await executeAutomation(root,{...start,jadeVoice:{messageId:id(1),mediaId:id(2),text:null},
        inputWait:{waitId:previous.waiting!.waitId!,admittedAt:Date.now()}},async()=>root,previous);
    expect(result.state.waiting?.invalidAttempts).toBe(0);
    expect(result.state.waiting?.waitId).not.toBe(previous.waiting?.waitId);
    expect(result.state.variables.assunto).toBeUndefined();
    expect(result.effects).toMatchObject([{kind:'SEND_TEXT',payload:{text:expect.stringMatching(/texto/iu)}}]);
  });
});
