import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Link} from 'react-router';
import {isOpenAIConversationModel,isStoredOpenAIConversationModel,type AiCredentialCatalogPage,type AutomationGraphV1} from '@jrc/contracts';
import {ApiClientError,type ApiClient} from '../api/client.js';
import {getAiCredentialCatalogPage} from './api.js';
import './jade-lab.css';

type Credential=AiCredentialCatalogPage['data'][number];
type Scope={client:ApiClient;organizationId:string;id:string;revision:number;graph:AutomationGraphV1};
type Clip={mimeType:'audio/webm'|'audio/ogg'|'audio/mp4';base64:string};
const voiceNotices={
  TEXT_ONLY:'Por segurança, esta resposta fica só em texto.',
  TRANSCRIPT_MISMATCH:'O áudio não conferiu com a resposta escrita e foi descartado.',
  VOICE_TIMEOUT:'O tempo para gerar o áudio se esgotou. A resposta está em texto.',
  VOICE_UNAVAILABLE:'Voz indisponível. A resposta está em texto.',
  VOICE_LIMIT:'Limite de uso da voz atingido. A resposta está em texto.',
  VOICE_DISABLED:'A voz está desativada para esta credencial. A resposta está em texto.',
};
type ResponseTurn={transcript:string;reply:string;context:string;audio?:{mimeType:'audio/mpeg';base64:string};
  voiceFallback?:boolean;voiceReason?:keyof typeof voiceNotices};
type Turn={id:string;question:string;answer:string;audio?:Blob;fallback:string};
const maxBytes=2*1024*1024;
const formats=['audio/webm','audio/ogg','audio/mp4'] as const;
const voiceModels=['gpt-4o-mini-transcribe','gpt-transcribe'];
const hasVoice=(credential:Credential)=>voiceModels.some(name=>credential.models.some(model=>model.name===name));
const labErrors:Record<string,string>={
  JADE_LAB_AUTH_FAILED:'A OpenAI recusou a chave. Confira a chave de API em Credenciais.',
  JADE_LAB_ACCESS_DENIED:'A chave não tem permissão para essa operação na OpenAI.',
  JADE_LAB_MODEL_NOT_FOUND:'O modelo não está disponível para essa chave. Confira o modelo em Credenciais.',
  JADE_LAB_INSUFFICIENT_QUOTA:'A OpenAI informou saldo ou limite de gastos insuficiente. Confira a cobrança do projeto na OpenAI.',
  JADE_LAB_RATE_LIMIT:'A OpenAI limitou temporariamente o uso. Aguarde antes de tentar novamente.',
  JADE_LAB_CONTEXT_INVALID:'O contexto expirou ou mudou. Limpe a conversa para começar de novo.',
  JADE_LAB_CREDENTIAL_UNAVAILABLE:'A credencial está indisponível. Confira o acesso aos modelos e atualize a página.',
  JADE_LAB_LIMIT:'Limite de testes atingido. Aguarde para tentar novamente.',
  JADE_LAB_DUPLICATE:'Esta mensagem já foi recebida. Não houve reenvio.',
  JADE_LAB_DRAFT_CHANGED:'O rascunho mudou. Recarregue a página antes de continuar.',
  JADE_LAB_TIMEOUT:'O tempo de resposta terminou. Não houve reenvio automático.',
};

export function JadePlayground({enabled,children,simulate,disabled,...scope}:Scope&{
  enabled:boolean;children:ReactNode;simulate:()=>void;disabled:boolean;
}){
  if(!enabled)return children;
  return <div className="jade-playground">
    <JadeLab key={[scope.organizationId,scope.id,scope.revision].join(':')} {...scope}/>
    <details className="jade-simulation">
      <summary>Simulador de blocos</summary>
      <button type="button" disabled={disabled} onClick={simulate}>Simular fluxo</button>
      {children}
    </details>
  </div>;
}

function JadeLab(scope:Scope){
  const {client,id,organizationId,graph}=scope;
  const aiNodes=graph.nodes.filter(node=>node.id==='info'||node.id==='intent');
  const pinned=aiNodes.some(node=>node.data.credentialId);
  const draftModel=aiNodes.find(node=>node.id==='info')?.data.model;
  const invalidDraft=aiNodes.some(node=>!isStoredOpenAIConversationModel(node.data.model)||
    (node.id==='info'&&(typeof node.data.content!=='string'||node.data.content.length>4096)));
  const [rows,setRows]=useState<Credential[]>();
  const [failed,setFailed]=useState(false);
  const [choice,setChoice]=useState('');
  useEffect(()=>{
    if(invalidDraft)return;
    const controller=new AbortController();
    async function load(){
      const seen=new Set<string>(),credentials=new Map<string,Credential>();
      let cursor:string|undefined;
      do{
        const page=await getAiCredentialCatalogPage(client,organizationId,id,cursor,controller.signal);
        if(controller.signal.aborted)return;
        for(const row of page.data){
          const matches=aiNodes.every(node=>!node.data.credentialId||
            (node.data.credentialId===row.id&&node.data.credentialRevision===row.revision));
          const chosen=row.openaiModel??draftModel;
          if(matches&&isStoredOpenAIConversationModel(chosen)&&row.models.some(m=>m.name===chosen)&&
            aiNodes.every(n=>row.openaiModel&&!n.data.credentialId||n.data.model===chosen))credentials.set(row.id,row);
        }
        cursor=page.nextCursor??undefined;
        if(cursor&&seen.has(cursor))throw Error('Invalid cursor');
        if(cursor)seen.add(cursor);
      }while(cursor);
      const available=[...credentials.values()];
      const active=available.filter(row=>isOpenAIConversationModel(row.openaiModel??draftModel));
      const preferred=active.length?active:available;
      setRows(available);
      setChoice((preferred.find(hasVoice)??preferred[0])?.id??'');
    }
    void load().catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[client,organizationId,id,graph,invalidDraft,draftModel]);
  const credential=rows?.find(row=>row.id===choice);
  const selectedModel=credential&&(credential.openaiModel??draftModel);
  return <section className="jade-lab" aria-label="Laboratório da Jade">
    <div className="jade-row">
      <h2>Converse com a Jade</h2>
      {credential&&<label>Credencial de IA
        <select value={choice} onChange={event=>setChoice(event.target.value)}>
          {rows?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>}
    </div>
    <p>Use apenas dados fictícios. A OpenAI processa texto e áudio e pode gerar custos. A voz da Jade é gerada por IA.</p>
    <p>Este teste de conversa e voz não executa ferramentas, consulta ERPs ou envia mensagens a clientes.</p>
    {isStoredOpenAIConversationModel(selectedModel)&&!isOpenAIConversationModel(selectedModel)&&
      <p>Desativação de {selectedModel} prevista para 14/01/2027. Revise a credencial e os blocos antes de migrar.</p>}
    {invalidDraft?<p role="alert">Confira os modelos dos dois blocos de IA. O texto de instruções pode ter até 4.096 caracteres.</p>:
      failed?<p role="alert">Não foi possível consultar as credenciais desta empresa. Recarregue a página.</p>:
      !rows?<p role="status">Buscando credenciais…</p>:!credential?<p>
        {pinned?'Revise a credencial dos blocos da Jade. Use a mesma versão nos dois blocos.':'Cadastre a chave OpenAI da empresa para conversar com a Jade.'}{' '}
        <Link to="/credentials">Configurar credenciais</Link>
      </p>:<Conversation key={credential.id+':'+credential.revision} {...scope} credential={credential}/>}
    <details className="jade-help"><summary>Modelos para texto e voz</summary>
      {isStoredOpenAIConversationModel(selectedModel)&&<p>Modelo de conversa · {selectedModel}</p>}
      <p>A transcrição habilita mensagens de áudio. Se a voz estiver indisponível, a resposta fica em texto.</p>
    </details>
  </section>;
}

function policyAllowsAudio(){
  type Policy={allowsFeature:(name:string)=>boolean};
  const doc=document as Document&{permissionsPolicy?:Policy;featurePolicy?:Policy};
  const policy=doc.permissionsPolicy??doc.featurePolicy;
  return window.top===window.self&&policy?.allowsFeature('microphone')!==false;
}

function Conversation({client,id,revision,credential}:Scope&{credential:Credential}){
  const [history,setHistory]=useState<Turn[]>([]);
  const [message,setMessage]=useState(''),[error,setError]=useState('');
  const [question,setQuestion]=useState('');
  const [clip,setClip]=useState<Clip>(),[busy,setBusy]=useState(false);
  const [capturing,setCapturing]=useState(false),[captureKey,setCaptureKey]=useState(0);
  const context=useRef<string>(undefined),pending=useRef<AbortController|null>(null);
  const log=useRef<HTMLDivElement>(null);
  const voice=hasVoice(credential),allowed=policyAllowsAudio();
  function abort(){
    pending.current?.abort();
    pending.current=null;
    context.current=undefined;
  }
  useEffect(()=>abort,[]);
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight;},[history,busy]);
  function clear(){
    abort();
    setCaptureKey(n=>n+1);setCapturing(false);setClip(undefined);
    setMessage('');setError('');setQuestion('');setBusy(false);setHistory([]);
  }
  async function submit(){
    const text=message.trim();
    if(pending.current||capturing||(clip?(!voice||!allowed):(!text||text.length>2048)))return;
    const request=new AbortController();
    pending.current=request;
    setBusy(true);setError('');setQuestion(clip?'Mensagem de voz':text);setClip(undefined);setMessage('');
    try{
      const turnId=crypto.randomUUID();
      const response=await client.request<ResponseTurn>('/v1/automations/'+encodeURIComponent(id)+'/jade-lab',{
        method:'POST',signal:request.signal,body:JSON.stringify({revision,turnId,credentialId:credential.id,
          credentialRevision:credential.revision,context:context.current,...(clip?{audio:clip}:{message:text})})
      });
      if(request.signal.aborted)return;
      if(!response||typeof response.context!=='string'||typeof response.reply!=='string'||typeof response.transcript!=='string')throw Error();
      const audio=decodeVoice(response.audio);
      const reason=response.voiceReason;
      const fallback=audio||(!clip&&!response.voiceFallback)?'':
        typeof reason==='string'&&Object.hasOwn(voiceNotices,reason)?voiceNotices[reason]:voiceNotices.VOICE_UNAVAILABLE;
      context.current=response.context;
      setHistory(previous=>[...previous,{id:turnId,question:response.transcript||text,answer:response.reply,
        ...(audio?{audio}:{}),fallback}]);
    }catch(reason){
      if(request.signal.aborted)return;
      const code=reason instanceof ApiClientError?reason.code:undefined;
      setError(code&&Object.hasOwn(labErrors,code)?labErrors[code]!:'Não foi possível concluir o teste. Não houve reenvio automático.');
    }finally{
      if(pending.current===request){pending.current=null;setBusy(false);setQuestion('');}
    }
  }
  return <>
    <div className="jade-row"><span>Histórico temporário</span><button type="button" onClick={clear}>Limpar conversa</button></div>
    <div className="jade-log" ref={log} role="log" aria-label="Conversa com a Jade" tabIndex={0}>
      {!history.length&&!busy&&<p>Comece com uma situação fictícia, como “Meu ramal não recebe chamadas”.</p>}
      {history.map(turn=><div key={turn.id}>
        <div className="jade-question"><strong>Você</strong><p>{turn.question}</p></div>
        <div className="jade-answer"><strong>Jade</strong><p>{turn.answer}</p>
          {turn.audio&&<Player clip={turn.audio}/>}
          {turn.fallback&&<small>{turn.fallback}</small>}
        </div>
      </div>)}
      {busy&&<><div className="jade-question"><strong>Você</strong><p>{question}</p></div><p>Jade está respondendo…</p></>}
    </div>
    <form onSubmit={event=>{event.preventDefault();void submit();}}>
      <div className="jade-compose">
        {clip?<div>Áudio pronto <button type="button" onClick={()=>setClip(undefined)}>Remover áudio</button></div>:
          <input aria-label="Mensagem para a Jade" placeholder="Escreva uma mensagem" autoComplete="off" maxLength={2048}
            readOnly={busy||capturing} value={message} onChange={event=>setMessage(event.target.value)}/>}
        <button className="flows-primary" disabled={busy||capturing||(!clip&&!message.trim())}>Enviar</button>
      </div>
      {!allowed?<a href={'/automations/'+encodeURIComponent(id)+'/edit?area=teste'}>Abrir o Playground com áudio</a>:
        !clip&&<Capture key={captureKey} disabled={busy||!!message||!voice} setCapturing={setCapturing} onError={setError} onClip={setClip}/>}
      {!voice&&<p>Para usar áudio, selecione uma credencial com transcrição. <Link to="/credentials">Configurar credenciais</Link></p>}
    </form>
    {error&&<p role="alert">{error}</p>}
  </>;
}

function decodeVoice(audio:ResponseTurn['audio']){
  if(audio?.mimeType!=='audio/mpeg'||typeof audio.base64!=='string'||audio.base64.length>4*1024*1024)return;
  try{
    const bytes=Uint8Array.from(atob(audio.base64),char=>char.charCodeAt(0));
    if(bytes.length)return new Blob([bytes],{type:'audio/mpeg'});
  }catch{return;}
}
function Player({clip}:{clip:Blob}){
  const ref=useRef<HTMLAudioElement>(null);
  useEffect(()=>{
    const element=ref.current!;
    const url=URL.createObjectURL(clip);
    element.src=url;
    return ()=>{element.removeAttribute('src');URL.revokeObjectURL(url);};
  },[clip]);
  return <audio ref={ref} controls preload="none" aria-label="Resposta da Jade com voz gerada por IA"/>;
}

const fileError='Use um arquivo WebM, OGG ou MP4 com até 30 segundos e 2 MiB.';
const micError='Não foi possível usar o microfone. Confira a permissão ou anexe um áudio.';
function acceptsClip(file:File,signal:AbortSignal,webm:boolean){
  return new Promise<boolean>(resolve=>{
    // Windows reports .webm as video/webm even for audio-only Opus recordings.
    // Check the actual track dimensions before allowing an audio submission.
    const video=webm?document.createElement('video'):null;
    const media=video??new Audio();
    const url=URL.createObjectURL(file);
    const timer=setTimeout(cancel,6000);
    function cancel(){finish(false);}
    function finish(ok:boolean){
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      media.onloadedmetadata=media.ondurationchange=media.onerror=null;
      media.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(ok);
    }
    signal.addEventListener('abort',cancel,{once:true});
    media.onerror=cancel;
    media.onloadedmetadata=()=>{
      if(video&&(video.videoWidth!==0||video.videoHeight!==0))return cancel();
      if(!Number.isFinite(media.duration)){
        // Some WebM recorders omit duration until the first seek.
        media.ondurationchange=()=>finish(media.duration>0&&media.duration<=30);
        media.currentTime=1e9;
      }else finish(media.duration>0&&media.duration<=30);
    };
    media.preload='metadata';
    media.src=url;
  });
}
function readClip(file:Blob,signal:AbortSignal){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    signal.addEventListener('abort',()=>reader.abort(),{once:true});
    reader.onerror=reader.onabort=()=>reject(Error());
    reader.onload=()=>resolve(String(reader.result).split(',')[1]??'');
    reader.readAsDataURL(file);
  });
}
function Capture({disabled,onClip,onError,setCapturing}:{
  disabled:boolean;onClip:(clip:Clip)=>void;onError:(error:string)=>void;setCapturing:(b:boolean)=>void;
}){
  const [mode,setMode]=useState<'idle'|'starting'|'recording'|'reading'>('idle');
  const [seconds,setSeconds]=useState(0);
  const current=useRef<AbortController|null>(null),stop=useRef<()=>void>(undefined);
  const format=typeof MediaRecorder!=='undefined'&&typeof navigator.mediaDevices?.getUserMedia==='function'?
    formats.find(type=>MediaRecorder.isTypeSupported?.(type)):undefined;
  useEffect(()=>()=>current.current?.abort(),[]);
  function begin(next:'starting'|'reading'){
    onError('');setMode(next);setCapturing(true);
    current.current=new AbortController();
    return current.current.signal;
  }
  function cancel(message=''){
    current.current?.abort();current.current=null;stop.current=undefined;
    setMode('idle');setCapturing(false);onError(message);
  }
  async function prepare(blob:Blob,signal:AbortSignal){
    try{
      const type=blob.type.split(';')[0]?.trim().toLowerCase();
      const ambiguousWebm=blob instanceof File&&/\.webm$/i.test(blob.name)&&(type==='video/webm'||!type);
      const mimeType=ambiguousWebm?'audio/webm':formats.find(format=>format===type);
      if(!mimeType||!blob.size||blob.size>maxBytes)throw Error();
      if(blob instanceof File&&!await acceptsClip(blob,signal,mimeType==='audio/webm'))throw Error();
      if(signal.aborted)return;
      const base64=await readClip(blob,signal);
      if(!base64)throw Error();
      if(!signal.aborted){cancel();onClip({mimeType,base64});}
    }catch{if(!signal.aborted)cancel(fileError);}
  }
  async function record(){
    if(!format||disabled||current.current)return;
    const signal=begin('starting');
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const release=()=>stream.getTracks().forEach(track=>track.stop());
      if(signal.aborted){release();return;}
      signal.addEventListener('abort',release,{once:true});
      const recorder=new MediaRecorder(stream,{mimeType:format});
      const chunks:Blob[]=[];
      let size=0;
      const start=performance.now();
      const clock=setInterval(()=>setSeconds(Math.min(30,Math.floor((performance.now()-start)/1000))),500);
      // Leave a little headroom for the browser's final encoder chunk.
      const timeout=setTimeout(finish,29800);
      function finish(){
        clearTimeout(timeout);clearInterval(clock);
        if(!signal.aborted&&performance.now()-start>30000){cancel(fileError);return;}
        if(recorder.state!=='inactive')recorder.stop();
        if(signal.aborted)return;
        setMode('reading');
        signal.removeEventListener('abort',release);
        release();
      }
      signal.addEventListener('abort',finish,{once:true});
      stop.current=finish;
      recorder.ondataavailable=event=>{
        if(signal.aborted)return;
        size+=event.data.size;
        if(size>maxBytes){cancel(fileError);return;}
        chunks.push(event.data);
      };
      recorder.onerror=()=>{if(!signal.aborted)cancel(micError);};
      recorder.onstop=()=>{
        if(signal.aborted)return;
        clearInterval(clock);clearTimeout(timeout);
        void prepare(new Blob(chunks,{type:format}),signal);
      };
      recorder.start(500);
      setSeconds(0);setMode('recording');
    }catch{if(!signal.aborted)cancel(micError);}
  }
  return <div className="jade-capture">
    {mode==='idle'?<>
      {format&&<button type="button" disabled={disabled} onClick={()=>void record()}>Gravar áudio</button>}
      <label className="jade-file">Anexar áudio<input type="file" aria-label="Anexar áudio" disabled={disabled}
        accept={[...formats,'.webm'].join(',')} onChange={event=>{
          const file=event.target.files?.[0];event.target.value='';
          if(file&&!disabled&&!current.current)void prepare(file,begin('reading'));
        }}/></label>
      <small>WebM, OGG ou MP4 · 30 s · 2 MiB</small>
    </>:<>
      <span role="status">{mode==='starting'?'Aguardando microfone…':mode==='reading'?'Verificando áudio…':'Gravando · '+seconds+' s'}</span>
      {mode==='recording'&&<button type="button" onClick={()=>stop.current?.()}>Parar gravação</button>}
      <button type="button" onClick={()=>cancel()}>Cancelar áudio</button>
    </>}
  </div>;
}
