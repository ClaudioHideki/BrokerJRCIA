// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter,Route,Routes} from 'react-router';
import {afterEach,expect,it,vi} from 'vitest';
import {welcomeFlow} from '@jrc/contracts';
import {ApiClientError,type ApiClient} from '../api/client.js';
import {AutomationEditorSurface} from '../pages/AutomationStudio.js';

const organizationId='11111111-1111-4111-8111-111111111111';
const id='22222222-2222-4222-8222-222222222222';
const credentialId='33333333-3333-4333-8333-333333333333';
const path='/v1/automations/'+id;
const models=['gpt-4.1-mini','gpt-4o-mini-transcribe','gpt-4o-mini-tts'];
const row=(list=models)=>({id:credentialId,name:'Laboratório',revision:4,monthlyCostMicros:100,
  models:list.map(name=>({name,inputMicrosPerMillion:1,outputMicrosPerMillion:1}))});
const reply={transcript:'Teste',reply:'Como posso ajudar?',context:'opaque-only'};
type Scenario={administrator?:boolean;scopeKey?:string;activeVersion?:number;status?:string;editable?:boolean;model?:string;intentModel?:string;
  missingNode?:boolean;credentials?:ReturnType<typeof row>[];answer?:()=>unknown;wrongScope?:boolean;link?:string};
function openLab(options:Scenario={}){
  const graph=welcomeFlow();
  for(const [node,type] of [['intent','ai-classify'],['info','ai-generate']] as const){
    if(options.missingNode&&node==='intent')continue;
    const model=(node==='intent'?options.intentModel:undefined)??options.model??'gpt-4.1-mini';
    graph.nodes.push({id:node,type,label:node,position:{x:90,y:10},data:{model,content:'Teste',
      ...(options.link&&node==='intent'?{credentialId:options.link,credentialRevision:4}:{})}});
  }
  const item={schemaVersion:1,id,organizationId,name:'Jade',lifecycleStatus:options.status??'DRAFT',
    draft:{revision:7,graph},activeVersion:options.activeVersion??null,updatedAt:'2026-09-21T12:00:00.000Z'};
  const request=vi.fn(async (url:string,init?:RequestInit)=>{
    if(url===path)return item;
    if(url==='/v1/automation-nodes')return{data:[]};
    if(url==='/v1/automations/status')return{enabled:true,canEdit:options.editable??true,canSimulate:true,authorPermission:'EDIT'};
    if(url.startsWith(path+'/ai-credentials?'))return{schemaVersion:1,scope:{organizationId:options.wrongScope?id:organizationId,
      rootAutomationId:id},data:options.credentials??[row()],nextCursor:null};
    if(url===path+'/jade-lab'&&init?.method==='POST')return options.answer?options.answer():reply;
    if(url===path+'/simulate')return{status:'COMPLETED',effects:[],state:{variables:{}},trace:[]};
    throw Error('unexpected route');
  });
  const client={request} as unknown as ApiClient;
  const view=render(<MemoryRouter initialEntries={['/automations/'+id+'/edit?area=teste']}>
    <Routes><Route path="/automations/:id/edit" element={<AutomationEditorSurface client={client} administrator={options.administrator??true}
      scopeKey={options.scopeKey} organizationId={organizationId}/>}/></Routes>
  </MemoryRouter>);
  return {...view,request,posts:()=>request.mock.calls.filter(([,init])=>init?.method==='POST')
    .map(([url,init])=>({url,body:JSON.parse(String(init?.body))}))};
}

const button=(name:string)=>screen.getByRole('button',{name});
const input=()=>screen.getByLabelText('Mensagem para a Jade');
function send(text:string){
  fireEvent.change(input(),{target:{value:text}});
  fireEvent.click(button('Enviar'));
}
afterEach(()=>{cleanup();sessionStorage.clear();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('opens the saved Jade playground, keeps opaque state in memory only, and preserves the old simulator',async()=>{
  const {posts}=openLab();
  await screen.findByRole('option',{name:'Laboratório'});
  expect(screen.getByText(/OpenAI/)).toBeVisible();
  expect(input()).toHaveAttribute('maxlength','2048');
  const details=screen.getByText('Simulador de blocos').closest('details')!;
  expect(details.open).toBe(false);
  send('  Teste  ');
  expect(await screen.findByText(reply.reply)).toBeVisible();
  expect(posts()).toEqual([{url:path+'/jade-lab',body:{message:'Teste',revision:7,turnId:expect.stringMatching(/^[\da-f-]{36}$/),credentialId,credentialRevision:4}}]);
  send('Segunda');
  await waitFor(()=>expect(posts()).toHaveLength(2));
  expect(posts()[1]?.body.context).toBe(reply.context);
  expect(posts()[1]?.body.turnId).not.toEqual(posts()[0]?.body.turnId);
  expect(document.body.textContent).not.toContain(reply.context);
  expect(JSON.stringify(sessionStorage)).not.toContain(reply.context);
  fireEvent.click(button('Limpar conversa'));
  expect(screen.queryByText(reply.reply)).toBeNull();
  send('Outra');
  await waitFor(()=>expect(posts()[2]?.body.message).toBe('Outra'));
  expect(posts()[2]?.body.context).toBeUndefined();
  fireEvent.click(screen.getByText('Simulador de blocos'));
  fireEvent.click(button('Simular fluxo'));
  await waitFor(()=>expect(posts()[3]?.url).toBe(path+'/simulate'));
});

it.each([{administrator:false},{scopeKey:'delegado'},{activeVersion:1},{status:'ARCHIVED'},{editable:false},{missingNode:true}])(
  'keeps the existing simulator without credential access in %o',async options=>{
    const {request}=openLab(options);
    const tab=await screen.findByRole('tab',{name:'Playground'});
    fireEvent.click(tab);
    expect(screen.getByLabelText('Mensagem de teste')).toBeVisible();
    expect(screen.queryByLabelText('Mensagem para a Jade')).toBeNull();
    expect(request.mock.calls.some(([url])=>url.includes('ai-credentials'))).toBe(false);
  });
it('hides the lab on dirty drafts and releases conversation state',async()=>{
  const {posts}=openLab();
  await screen.findByRole('option');
  send('Teste');
  await screen.findByText(reply.reply);
  fireEvent.change(screen.getByLabelText('Nome da automação'),{target:{value:'Editado'}});
  expect(screen.queryByLabelText('Mensagem para a Jade')).toBeNull();
  fireEvent.change(screen.getByLabelText('Nome da automação'),{target:{value:'Jade'}});
  await screen.findByRole('option');
  send('Novo teste');
  await waitFor(()=>expect(posts()).toHaveLength(2));
  expect(posts()[1]?.body.context).toBeUndefined();
});
it('offers credential setup when no text model is available and rejects catalogs from another tenant',async()=>{
  const first=openLab({credentials:[row(['other'])]});
  expect(await screen.findByRole('link',{name:'Configurar credenciais'})).toHaveAttribute('href','/credentials');
  expect(screen.queryByLabelText('Mensagem para a Jade')).toBeNull();
  first.unmount();
  openLab({wrongScope:true});
  expect(await screen.findByRole('alert')).toHaveTextContent(/credenciais/);
  expect(screen.queryByLabelText('Mensagem para a Jade')).toBeNull();
});
it('accepts an audio question with transcription and a text-only reply',async()=>{
  openLab({credentials:[row(models.slice(0,2))]});
  await screen.findByRole('option');
  expect(screen.getByLabelText('Anexar áudio')).toBeEnabled();
});
it('blocks audio without transcription, and never repeats an ambiguous request',async()=>{
  const {posts}=openLab({credentials:[row(models.slice(0,1))],answer:()=>{throw new ApiClientError('secret detail',409,undefined,'JADE_LAB_DUPLICATE');}});
  await screen.findByRole('option');
  expect(screen.getByLabelText('Anexar áudio')).toBeDisabled();
  send('Teste');
  expect(await screen.findByRole('alert')).toHaveTextContent(/já foi/);
  expect(document.body.textContent).not.toContain('secret detail');
  expect(posts()).toHaveLength(1);
});
it('rejects oversized or unsupported files before submission',async()=>{
  const {posts}=openLab();
  await screen.findByRole('option');
  const attach=screen.getByLabelText('Anexar áudio');
  fireEvent.change(attach,{target:{files:[new File([new Uint8Array(2097153)],'teste.ogg',{type:'audio/ogg'})]}});
  expect(await screen.findByRole('alert')).toHaveTextContent('2 MiB');
  fireEvent.change(attach,{target:{files:[new File(['abc'],'teste.wav',{type:'audio/wav'})]}});
  expect(await screen.findByRole('alert')).toHaveTextContent('WebM');
  expect(posts()).toHaveLength(0);
});

function browserAudio(){
  const release=vi.fn(),revoke=vi.fn(),getUserMedia=vi.fn(async()=>({getTracks:()=>[{stop:release}]}));
  vi.stubGlobal('navigator',Object.assign(Object.create(navigator),{mediaDevices:{getUserMedia}}));
  vi.stubGlobal('URL',class extends URL{
    static override createObjectURL(){return 'blob:fake-audio';}
    static override revokeObjectURL=revoke;
  });
  vi.stubGlobal('MediaRecorder',class{
    static isTypeSupported(type:string){return type==='audio/webm';}
    state='inactive';
    ondataavailable?:(e:{data:Blob})=>void;
    onstop?:()=>void;
    start(){this.state='recording';}
    stop(){
      this.state='inactive';
      this.ondataavailable?.({data:new Blob(['abc'])});
      this.onstop?.();
    }
  });
  return {release,revoke,getUserMedia};
}
it.each([
  ['TEXT_ONLY','Por segurança, esta resposta fica só em texto.'],
  ['TRANSCRIPT_MISMATCH','O áudio não conferiu com a resposta escrita e foi descartado.'],
  ['VOICE_TIMEOUT','O tempo para gerar o áudio se esgotou. A resposta está em texto.'],
  ['VOICE_UNAVAILABLE','Voz indisponível. A resposta está em texto.'],
  ['VOICE_LIMIT','Limite de uso da voz atingido. A resposta está em texto.'],
  ['VOICE_DISABLED','A voz está desativada para esta credencial. A resposta está em texto.'],
  ['detalhe interno do provedor','Voz indisponível. A resposta está em texto.'],
  ['__proto__','Voz indisponível. A resposta está em texto.'],
] as const)('explains the audio fallback for %s without exposing details or retrying',async(voiceReason,notice)=>{
  browserAudio();
  const {posts}=openLab({answer:()=>({...reply,voiceFallback:true,voiceReason})});
  fireEvent.click(await screen.findByRole('button',{name:'Gravar áudio'}));
  fireEvent.click(await screen.findByRole('button',{name:'Parar gravação'}));
  await screen.findByText('Áudio pronto');
  fireEvent.click(button('Enviar'));
  expect(await screen.findByText(reply.reply)).toBeVisible();
  expect(screen.getByText(notice)).toBeVisible();
  expect(document.body.textContent).not.toContain(voiceReason);
  expect(screen.queryByLabelText('Resposta da Jade com voz gerada por IA')).toBeNull();
  expect(posts()).toHaveLength(1);
});
it('discards on cancel, stops the microphone and submits only after an explicit click with MP3 playback opt-in',async()=>{
  const {release,revoke}=browserAudio();
  const {posts}=openLab({answer:()=>({...reply,audio:{mimeType:'audio/mpeg',base64:'YWJj'}})});
  fireEvent.click(await screen.findByRole('button',{name:'Gravar áudio'}));
  await screen.findByRole('button',{name:'Parar gravação'});
  fireEvent.click(button('Cancelar áudio'));
  expect(release).toHaveBeenCalledTimes(1);
  fireEvent.click(button('Gravar áudio'));
  fireEvent.click(await screen.findByRole('button',{name:'Parar gravação'}));
  await screen.findByText('Áudio pronto');
  expect(release).toHaveBeenCalledTimes(2);
  expect(posts()).toHaveLength(0);
  fireEvent.click(button('Enviar'));
  const player=await screen.findByLabelText('Resposta da Jade com voz gerada por IA');
  expect(screen.queryByText(/Voz indisponível/)).toBeNull();
  expect(player).toHaveAttribute('controls');
  expect(player).not.toHaveAttribute('autoplay');
  await waitFor(()=>expect(player).toHaveAttribute('src','blob:fake-audio'));
  expect(posts()[0]?.body.audio).toEqual({mimeType:'audio/webm',base64:'YWJj'});
  expect(posts()[0]?.body).not.toHaveProperty('message');
  fireEvent.click(button('Limpar conversa'));
  expect(revoke).toHaveBeenCalledWith('blob:fake-audio');
});
it('releases pending microphone permission after leaving the playground',async()=>{
  const {getUserMedia,release}=browserAudio();
  const stream={getTracks:()=>[{stop:release}]};
  let complete!:(s:typeof stream)=>void;
  getUserMedia.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
  const {unmount,posts}=openLab();
  fireEvent.click(await screen.findByRole('button',{name:'Gravar áudio'}));
  unmount();
  await act(async()=>{complete(stream);});
  expect(release).toHaveBeenCalledOnce();
  expect(posts()).toHaveLength(0);
});
it('automatically stops at 30 seconds and releases tracks on unmount',async()=>{
  const {release}=browserAudio();
  const {unmount,posts}=openLab();
  fireEvent.click(await screen.findByRole('button',{name:'Gravar áudio'}));
  await screen.findByRole('button',{name:'Parar gravação'});
  expect(release).not.toHaveBeenCalled();
  fireEvent.click(button('Cancelar áudio'));
  vi.useFakeTimers();
  await act(async()=>fireEvent.click(button('Gravar áudio')));
  act(()=>vi.advanceTimersByTime(30000));
  expect(release).toHaveBeenCalledTimes(2);
  unmount();
  expect(posts()).toHaveLength(0);
});
it('validates file duration and releases file references, showing text when the voice service is unavailable',async()=>{
  const {revoke}=browserAudio();
  let duration=31;
  vi.stubGlobal('Audio',class{
    duration=duration;
    onloadedmetadata?:()=>void;
    set src(_value:string){this.onloadedmetadata?.();}
    removeAttribute(){}
  });
  const {posts}=openLab({answer:()=>({...reply,voiceFallback:true})});
  await screen.findByRole('option');
  const file=new File(['abc'],'test.ogg',{type:'audio/ogg'});
  const attach=()=>fireEvent.change(screen.getByLabelText('Anexar áudio'),{target:{files:[file]}});
  attach();
  expect(await screen.findByRole('alert')).toHaveTextContent('30 segundos');
  expect(revoke).toHaveBeenCalledOnce();
  duration=25;attach();
  await screen.findByText('Áudio pronto');
  fireEvent.click(button('Enviar'));
  expect(await screen.findByText(/Voz indisponível/)).toBeVisible();
  expect(posts()[0]?.body.audio).toEqual({mimeType:'audio/ogg',base64:'YWJj'});
  expect(revoke).toHaveBeenCalledTimes(2);
});
it('recognizes audio-only WebM from Windows without accepting video or long clips',async()=>{
  const {revoke}=browserAudio();
  const create=document.createElement.bind(document);
  let width=640,seconds=4.38;
  vi.spyOn(document,'createElement').mockImplementation((tag:string,options?:ElementCreationOptions)=>{
    const node=create(tag,options);
    if(tag==='video')Object.defineProperties(node,{
      videoWidth:{get:()=>width},videoHeight:{get:()=>width?480:0},duration:{get:()=>seconds},
      src:{set(){node.dispatchEvent(new Event('loadedmetadata'));}},
    });
    return node;
  });
  const {posts}=openLab();
  await screen.findByRole('option');
  const attach=()=>{
    const file=new File(['abc'],'nota.webm',{type:'video/webm'});
    fireEvent.change(screen.getByLabelText('Anexar áudio'),{target:{files:[file]}});
  };
  attach();
  expect(await screen.findByRole('alert')).toHaveTextContent('WebM');
  width=0;seconds=31;
  attach();
  expect(await screen.findByRole('alert')).toHaveTextContent('30 segundos');
  seconds=4.38;
  attach();
  await screen.findByText('Áudio pronto');
  expect(revoke).toHaveBeenCalledTimes(3);
  expect(posts()).toHaveLength(0);
  fireEvent.click(button('Enviar'));
  await screen.findByText(reply.reply);
  expect(posts()).toHaveLength(1);
  expect(posts()[0]?.body.audio).toEqual({mimeType:'audio/webm',base64:'YWJj'});
});
it('aborts pending turns and ignores responses after clearing',async()=>{
  let complete!:(turn:typeof reply)=>void;
  const {request,posts}=openLab({answer:()=>new Promise(resolve=>{complete=resolve;})});
  await screen.findByRole('option');
  send('Teste');
  const signal=request.mock.calls.find(([url])=>url.endsWith('jade-lab'))?.[1]?.signal;
  expect(button('Enviar')).toBeDisabled();
  fireEvent.click(button('Limpar conversa'));
  expect(signal?.aborted).toBe(true);
  await act(async()=>complete(reply));
  expect(screen.queryByText(reply.reply)).toBeNull();
  expect(posts()).toHaveLength(1);
});

it('opens the explicit audio route when the current document disallows the microphone',async()=>{
  Object.defineProperty(document,'featurePolicy',{configurable:true,value:{allowsFeature:()=>false}});
  try{
    openLab();
    const link=await screen.findByRole('link',{name:'Abrir o Playground com áudio'});
    expect(link).toHaveAttribute('href','/automations/'+id+'/edit?area=teste');
    expect(screen.queryByLabelText('Anexar áudio')).toBeNull();
  }finally{Reflect.deleteProperty(document,'featurePolicy');}
});
it('resets conversation state on credential change and selects the voice-capable credential first',async()=>{
  const other={...row(models.slice(0,1)),id:'44444444-4444-4444-8444-444444444444',name:'Só texto'};
  const {posts}=openLab({credentials:[other,row()]});
  const select=await screen.findByRole('combobox',{name:'Credencial de IA'});
  expect(select).toHaveValue(credentialId);
  send('Teste');
  await screen.findByText(reply.reply);
  fireEvent.change(select,{target:{value:other.id}});
  expect(screen.queryByText(reply.reply)).toBeNull();
  send('Recomeçar');
  await screen.findByText(reply.reply);
  expect(posts()[1]?.body.credentialId).toBe(other.id);
  expect(posts()[1]?.body.context).toBeUndefined();
});
it('respects the credential and revision already linked to the saved draft',async()=>{
  const other={...row(models.slice(0,1)),id:'44444444-4444-4444-8444-444444444444',name:'Só texto'};
  const first=openLab({credentials:[other,row()],link:other.id});
  expect(await screen.findByRole('combobox',{name:'Credencial de IA'})).toHaveValue(other.id);
  expect(screen.queryByRole('option',{name:'Laboratório'})).toBeNull();
  first.unmount();
  openLab({credentials:[{...other,revision:5},row()],link:other.id});
  expect(await screen.findByText(/Revise a credencial/)).toBeVisible();
  expect(screen.queryByLabelText('Mensagem para a Jade')).toBeNull();
});

it('uses a single OpenAI model chosen in Credentials without making the administrator price audio',async()=>{
 const credential={...row(['gpt-6-luna','gpt-transcribe','gpt-4o-mini-tts']),openaiModel:'gpt-6-luna'};
 openLab({credentials:[credential]});
 await screen.findByRole('option',{name:'Laboratório'});
 expect(screen.getByLabelText('Anexar áudio')).toBeEnabled();
 send('Tenho uma dúvida sobre meu ramal');
 expect(await screen.findByText(reply.reply)).toBeVisible();
});

it.each(['gpt-6.2-sol','gpt-5.4-mini'])('accepts the active model %s pinned to a matching saved draft',async model=>{
  const credential={...row([model,'gpt-transcribe']),openaiModel:model};
  const {posts}=openLab({model,credentials:[credential],link:credentialId});
  await screen.findByRole('option',{name:'Laboratório'});
  expect(screen.queryByText(/14\/01\/2027/)).toBeNull();
  fireEvent.click(screen.getByText('Modelos para texto e voz'));
  expect(screen.getByText(new RegExp(model,'u'))).toBeVisible();
  send('Teste');
  expect(await screen.findByText(reply.reply)).toBeVisible();
  expect(posts()[0]?.body.credentialId).toBe(credentialId);
  expect(posts()[0]?.body).not.toHaveProperty('model');
});
it('prefers a current model over an old voice credential without silently replacing a pinned one',async()=>{
  const current={...row(['gpt-6-luna']),id:'44444444-4444-4444-8444-444444444444',name:'Modelo atual',openaiModel:'gpt-6-luna'};
  const legacy={...row(),openaiModel:'gpt-4.1-mini'};
  const first=openLab({credentials:[legacy,current]});
  const select=await screen.findByRole('combobox',{name:'Credencial de IA'});
  expect(select).toHaveValue(current.id);
  expect(screen.queryByText(/14\/01\/2027/)).toBeNull();
  first.unmount();
  const {posts}=openLab({credentials:[legacy,current],link:credentialId});
  expect(await screen.findByRole('combobox',{name:'Credencial de IA'})).toHaveValue(credentialId);
  expect(screen.getByText(/14\/01\/2027/)).toBeVisible();
  expect(screen.queryByRole('option',{name:current.name})).toBeNull();
  expect(posts()).toHaveLength(0);
});
it('hides advanced credentials with a different text model than the draft',async()=>{
  openLab({model:'gpt-6-luna',credentials:[row()]});
  expect(await screen.findByRole('link',{name:'Configurar credenciais'})).toBeVisible();
  expect(screen.queryByLabelText('Mensagem para a Jade')).toBeNull();
  expect(screen.queryByText(/gpt-4\.1-mini/)).toBeNull();
});
it('uses an advanced model only when it is allowed and both saved nodes agree',async()=>{
  const credentials=[row(['gpt-4.1-mini','gpt-6-luna','gpt-6.1-terra'])];
  const first=openLab({model:'gpt-6.1-terra',credentials});
  await screen.findByRole('option',{name:'Laboratório'});
  fireEvent.click(screen.getByText('Modelos para texto e voz'));
  expect(screen.getByText(/gpt-6\.1-terra/)).toBeVisible();
  expect(screen.queryByText(/14\/01\/2027/)).toBeNull();
  first.unmount();
  openLab({model:'gpt-6.1-terra',intentModel:'gpt-6-luna',credentials});
  expect(await screen.findByRole('link',{name:'Configurar credenciais'})).toBeVisible();
  expect(screen.queryByLabelText('Mensagem para a Jade')).toBeNull();
});
