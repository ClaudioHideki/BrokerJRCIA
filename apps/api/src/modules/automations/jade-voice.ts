import {lookup} from 'node:dns/promises';
import {z} from 'zod';
import {automationEntryConfig,type AutomationGraphV1,type AutomationInputMedia} from '@jrc/contracts';
import type {RuntimeResult,RuntimeState} from './types.js';
import {redactJadeText} from './jade-privacy.js';
import {validateVoiceNote,type BinaryMedia} from '@jrc/providers';
import {assertPublicAddresses,connectPinnedHttps,type SafeConnectionInput} from '../integrations/chatwoot-safe-http.js';

const nodes=z.array(z.string().trim().min(1).max(100)).max(64);
const scope=z.strictObject({
  organizationId:z.uuid(),channelId:z.uuid(),automationId:z.uuid(),version:z.int().positive(),
  credentialId:z.uuid(),credentialRevision:z.int().positive(),
  inputNodes:nodes,replyNodes:nodes,maxMonthlyCalls:z.int().positive().max(100000),
});
export type JadeVoiceScope=z.infer<typeof scope>;
type VoiceExecution={organizationId:string;channelId:string;automationId:string;version:number;state:RuntimeState;status:string};
export function admitJadeAudio(policy:JadeVoiceScope|undefined,current:VoiceExecution,graph:AutomationGraphV1,media:AutomationInputMedia){
  const wait=current.state.waiting;
  if(!matchesJadeVoiceScope(policy,current)||current.status!=='WAITING'||!wait?.waitId||wait.kind!=='EVENT'||
    current.state.automationId!==current.automationId||current.state.version!==current.version||
    media.source!=='CANONICAL_MESSAGE'||media.kind!=='audio'||!policy.inputNodes.includes(wait.nodeId)||
    automationEntryConfig(graph)?.audioInputVersion!==1)return false;
  const node=graph.nodes.find(n=>n.id===wait.nodeId);
  return node?.type==='input'&&node.data.inputConfigVersion===2&&node.data.inputType==='text'&&
    node.data.variable!=='confirmacao'&&!/^(support|billing)_confirm$/u.test(node.id);
}
export function markJadeReplies(policy:JadeVoiceScope|undefined,execution:VoiceExecution,graph:AutomationGraphV1,result:RuntimeResult){
  if(!matchesJadeVoiceScope(policy,execution)||result.status==='HANDOFF'||result.effects.some(e=>e.kind==='HANDOFF'))return;
  const entry=automationEntryConfig(graph);
  if(entry?.audioInputVersion!==1)return;
  const prefer=entry.audioReplyMode==='MATCH'?result.state.lastInputFormat==='audio':
    entry.audioReplyMode==='PREFERENCE'&&/^[aá]udio$/iu.test(String(result.state.variables.preferenciaResposta??'').trim());
  if(!prefer)return;
  for(const effect of result.effects){
    if(effect.kind==='SEND_TEXT'&&policy.replyNodes.includes(effect.nodeId)&&
       !effect.payload.jrcAttendanceProtocolVersion&&voiceReplyText(effect.payload.text)){
      effect.payload.jadeVoice={automationId:execution.automationId,version:execution.version};
    }
  }
}
export function loadJadeVoiceScope(value=process.env.JADE_VOICE_SCOPE_JSON):JadeVoiceScope|undefined{
  if(!value||value.length>16384)return;
  try{return scope.safeParse(JSON.parse(value)).data;}catch{return;}
}
export function matchesJadeVoiceScope(policy:JadeVoiceScope|undefined,execution:{
  organizationId:string;channelId:string;automationId:string;version:number
}):policy is JadeVoiceScope{
  return !!policy&&policy.organizationId===execution.organizationId&&policy.channelId===execution.channelId&&
    policy.automationId===execution.automationId&&policy.version===execution.version;
}

export type JadeSpeechAdapter={
  transcribe(file:BinaryMedia):Promise<string>;
  synthesize(text:string):Promise<BinaryMedia>;
};
export function voiceReplyText(value:unknown):string|null{
  if(typeof value!=='string')return null;
  const text=value.trim();
  if(redactJadeText(text)!==text)return null;
  if(!text||text.length>900||/\p{Cc}|[{}<>@\d]|https?:|www\.|[\p{L}]\.[\p{L}]|R\$|\b(?:senha|credencial|token|pix|CPF|CNPJ|boleto|protocolo|código|cobr[aã]nça|e-?mail|validaç[aã]o|link|confirma(?:r|ção)?|chave|segunda via|fatura)\b/iu.test(text))return null;
  return text;
}
export async function transcribeJadeAudio(file:BinaryMedia,adapter:Pick<JadeSpeechAdapter,'transcribe'>,
  current:()=>Promise<boolean>):Promise<string|null>{
  try{
    if(!await current())return null;
    const value=(await adapter.transcribe(file)).trim();
    if(!await current()||!value||value.length>2048||/[{}<>]|\p{Cc}|^(sim|confirmo|autorizo|pode|ok)[.!?]*$/iu.test(value))return null;
    return value;
  }catch{return null;}
}

export const jadeModels={transcribe:'gpt-4o-mini-transcribe',synthesize:'gpt-4o-mini-tts'} as const;
// Binary transport. The generic text connector would corrupt Opus when decoding UTF-8.
export function createJadeSpeechAdapter(options:{
  apiKey:string;connect?:(input:SafeConnectionInput)=>Promise<Response>;resolve?:(hostname:string)=>Promise<readonly string[]>
}):JadeSpeechAdapter{
  const connect=options.connect??connectPinnedHttps;
  const resolve=options.resolve??(async hostname=>(await lookup(hostname,{all:true,verbatim:true})).map(r=>r.address));
  async function post(path:'transcriptions'|'speech',body:Uint8Array,contentType:string,maxResponseBytes:number){
    if(!options.apiKey.trim()||/[\r\n]/u.test(options.apiKey))throw Error('JADE_VOICE_UNAVAILABLE');
    const target=new URL('https://api.openai.com/v1/audio/'+path);
    const signal=AbortSignal.timeout(10000);
    const task=async()=>{
      const approvedAddresses=Object.freeze([...(await resolve(target.hostname))]);
      assertPublicAddresses(approvedAddresses);
      signal.throwIfAborted();
      const response=await connect({target,approvedAddresses,servername:target.hostname,rejectUnauthorized:true,
        method:'POST',signal,headers:{authorization:'Bearer '+options.apiKey,'content-type':contentType,'accept-encoding':'identity'},
        body,maxResponseBytes});
      if(response.status!==200){await response.body?.cancel();throw Error('JADE_VOICE_UNAVAILABLE');}
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(!bytes.length||bytes.length>maxResponseBytes)throw Error('JADE_VOICE_INVALID_RESPONSE');
      return bytes;
    };
    try{return await Promise.race([task(),new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(Error('JADE_VOICE_TIMEOUT')),{once:true}))]);}
    catch{throw Error('JADE_VOICE_UNAVAILABLE');}
  }
  return {
    async transcribe(file){
      validateVoiceNote(file);
      if(file.bytes.byteLength>2*1024*1024)throw Error('JADE_VOICE_TOO_LARGE');
      const data=new FormData();
      data.append('model',jadeModels.transcribe);
      data.append('language','pt');
      data.append('file',new Blob([new Uint8Array(file.bytes)],{type:'audio/ogg'}),'audio.ogg');
      const request=new Response(data);
      const bytes=await post('transcriptions',new Uint8Array(await request.arrayBuffer()),request.headers.get('content-type')!,16384);
      const parsed=z.object({text:z.string().trim().min(1).max(2048)}).safeParse(JSON.parse(Buffer.from(bytes).toString('utf8')));
      if(!parsed.success)throw Error('JADE_VOICE_INVALID_RESPONSE');
      return parsed.data.text;
    },
    async synthesize(value){
      const input=voiceReplyText(value);
      if(!input)throw Error('JADE_VOICE_TEXT_ONLY');
      const body=Buffer.from(JSON.stringify({input,model:jadeModels.synthesize,voice:'coral',response_format:'opus',
        instructions:'Português brasileiro. Fale com naturalidade, clareza e cordialidade.'}));
      const bytes=await post('speech',body,'application/json',2*1024*1024);
      const file:BinaryMedia={kind:'audio',mimeType:'audio/ogg',fileName:'jade.ogg',bytes};
      validateVoiceNote(file);
      return file;
    }
  };
}
