import {projectHttpResponse} from './http-projection.js';
import {captureJadeQuestion,jadeModelInput,redactJadeText} from './jade-privacy.js';
import {declinesOrAsksForInformation,handoffRequest,hasSalesDetail,normalizeJadeText} from './jade-team-request.js';
import {ResponseFieldsSchema} from '@jrc/contracts';
import {FlowScriptSchema,runFlowScript,WhatsAppFlowConfig,readFlowReply} from '@jrc/contracts';
import { randomUUID } from 'node:crypto';
import { FlowGraphSchema, AutomationHandoffConfigSchema, hasNativeHandoffConfig, automationNodePorts, menuOptions,InputCaptureConfigSchema,parseInputCapture,parseMediaInputCapture,
  ConversationEffectConfigSchema, MediaEffectConfigSchema, ConversationEffectWaitSchema,MenuAttemptConfigSchema,IntakeHandoffCaptureSchema,
  type AutomationGraphV1, type FlowNode } from '@jrc/contracts';
import { AiKnowledgeSchema, automationEntryConfig } from '@jrc/contracts';
import type { PublishedAutomation, RuntimeInput, RuntimeResult, RuntimeState } from './types.js';
import { executeDataNode } from './data-nodes.js';
import {BoxDirectorySnapshotSchema,RouteHandoffV3Schema} from '@jrc/contracts';
import {resolveRouteHandoff} from './box-directory.js';
import {directoryMenu} from './box-menu-runtime.js';
import {getDataNodeV2Schema,isDataNodeType,publishedDependencyPolicy,SUBFLOW_MAX_DEPTH} from '@jrc/contracts';
import {SwitchNodeConfigSchema,selectSwitchPort} from '@jrc/contracts';
import {selfServiceGate} from './branef-hours.js';
import { isBusinessOpen } from './business-hours.js';
import { assertRuntimeState, isRuntimeKey as safeKey, renderRuntimeText as renderFlowText,
  renderRuntimeValue, runtimeJson, runtimeStateVersion, runtimeText } from './runtime-state.js';

const dataTypes=new Set(['data-set','data-rename','data-pick','data-merge','data-map','data-filter','json-parse','json-stringify','expression']);
const ioTypes=new Set(['http','sql','code','ai-generate','ai-classify','ai-extract','ai-summarize','ai-agent']);
const string=(value:unknown)=>typeof value==='string'?value:typeof value==='number'||typeof value==='boolean'?String(value):'';
const next=(graph:AutomationGraphV1,nodeId:string,port='next')=>graph.edges.find(edge=>edge.source===nodeId&&edge.port===port)?.target;
const runtimePorts = automationNodePorts;
const schemaMatches=(schema:unknown,value:unknown):boolean=>{
  if(!schema||typeof schema!=='object'||Array.isArray(schema))return true;
  const candidate=schema as Record<string,unknown>,type=candidate.type;
  if(type==='object'){
    if(!value||typeof value!=='object'||Array.isArray(value))return false;
    const object=value as Record<string,unknown>,required=Array.isArray(candidate.required)?candidate.required.filter(item=>typeof item==='string') as string[]:[];
    if(required.some(key=>!(key in object)))return false;
    const properties=candidate.properties&&typeof candidate.properties==='object'&&!Array.isArray(candidate.properties)?candidate.properties as Record<string,unknown>:{};
    return Object.entries(properties).every(([key,child])=>!(key in object)||schemaMatches(child,object[key]));
  }
  if(type==='array')return Array.isArray(value)&&value.every(item=>schemaMatches(candidate.items,item));
  if(type==='string')return typeof value==='string';if(type==='number')return typeof value==='number'&&Number.isFinite(value);
  if(type==='integer')return Number.isInteger(value);if(type==='boolean')return typeof value==='boolean';if(type==='null')return value===null;
  return true;
};

export { validateAutomationGraph } from '@jrc/contracts';

function compareAnswer(operator:string, actual:string, expected:string) {
  if(operator==='present')return Boolean(actual.trim());
  if(operator==='not_equals')return actual!==expected;
  if(operator==='contains'||operator==='not_contains')
    return actual.toLowerCase().includes(expected.toLowerCase())===(operator==='contains');
  if(operator==='starts_with')return actual.toLowerCase().startsWith(expected.toLowerCase());
  if(operator==='in'||operator==='not_in'){
    const choices=expected.split(',').map(v=>v.trim()).filter(Boolean);
    return choices.includes(actual)===(operator==='in');
  }
  if(['lt','lte','gt','gte'].includes(operator)){
    const parse=(s:string)=>/^[+-]?\d+(?:[.,]\d+)?$/.test(s.trim())?Number(s.trim().replace(',','.')):NaN;
    const a=parse(actual),b=parse(expected);
    if(!Number.isFinite(a)||!Number.isFinite(b))return false;
    return operator==='lt'?a<b:operator==='lte'?a<=b:operator==='gt'?a>b:a>=b;
  }
  return actual===expected;
}

// Do not infer a destination in edited copies with different team routes.
function hasNativeJadeTeams(graph:AutomationGraphV1){
  const categories=graph.nodes.find(n=>n.id==='intent'&&n.type==='ai-classify'&&n.data.target==='intencao')?.data.categories;
  const route=SwitchNodeConfigSchema.safeParse(graph.nodes.find(n=>n.id==='route'&&n.type==='switch')?.data);
  if(!route.success||route.data.variable!=='intencao'||!Array.isArray(categories))return false;
  const routesTo=(intent:string,node:string)=>categories.includes(intent)&&
    selectSwitchPort(route.data,{intencao:intent})==='case-v'+intent&&next(graph,'route','case-v'+intent)===node;
  return next(graph,'intent','success')==='route'&&routesTo('COMERCIAL','commercial')&&
    routesTo('COMERCIAL_SEM_DETALHE','sales_detail')&&routesTo('INFORMACAO','info')&&
    graph.nodes.some(n=>n.id==='info'&&n.type==='ai-generate'&&n.data.target==='resposta')&&
    next(graph,'info','success')==='answer'&&next(graph,'answer')==='continue'&&
    ['error','unknown','timeout'].every(port=>next(graph,'info',port)==='clarify')&&
    next(graph,'clarify')==='fallback_support'&&next(graph,'sales_detail')==='sales_exit'&&
    next(graph,'sales_exit','yes')==='done'&&next(graph,'sales_exit','no')==='commercial'&&([
      ['PESSOA_SUPORTE','fallback_support','tech_team'],
      ['PESSOA_FINANCEIRO','fallback_billing','finance_team'],
      ['PESSOA_COMERCIAL','fallback_sales','commercial'],
    ] as const).every(([intent,fallback,team])=>routesTo(intent,team)&&
      next(graph,fallback,'yes')===team&&next(graph,team)==='human');
}

// A bare department is an answer only when Jade explicitly asks for a team.
function jadeTeamAnswer(value:string){
  const text=normalizeJadeText(value);
  if(text==='suporte'||text==='financeiro'||text==='comercial')return text.toUpperCase();
  return handoffRequest(text).intent;
}

export async function executeAutomation(
  root:PublishedAutomation,input:RuntimeInput,resolve:(automationId:string,version:number)=>Promise<PublishedAutomation>,previous?:RuntimeState,
):Promise<RuntimeResult>{
  const voiceEntry=automationEntryConfig(root.graph);
  const jadeVoice=voiceEntry?.audioInputVersion===1&&input.eventType==='MESSAGE'&&
    input.media?.source==='CANONICAL_MESSAGE'&&input.media.kind==='audio'&&
    input.jadeVoice?.messageId===input.media.messageId&&input.jadeVoice.mediaId===input.media.mediaId
    ?input.jadeVoice:undefined;
  if(jadeVoice)input={...input,text:jadeVoice.text??''};
  const nativeJade=root.graph.nodes.some(node=>node.type==='http'&&node.data.jadeConfigVersion===1);
  if(nativeJade&&input.eventType==='MESSAGE')input={...input,text:redactJadeText(input.text)};
  const audioStart=!previous&&input.eventType==='MESSAGE'&&voiceEntry?.audioInputVersion===1&&input.media?.kind==='audio';
  if(input.media&&!previous?.waiting&&!audioStart)throw new Error('AUTOMATION_INPUT_MEDIA_VERSION_MISMATCH');
  const dependencyPolicy=publishedDependencyPolicy(root.graph);
  const menuNavigation=root.graph.nodes.find(node=>node.type==='start')?.data.menuNavigationVersion===1;
  const backHint=menuNavigation?'Digite 0 ou voltar para retornar ao menu anterior.':'';
  const stateVersion=runtimeStateVersion(previous,root.runtimeStateVersion);
  const variables:RuntimeState['variables']=Object.create(null) as RuntimeState['variables'];
  for(const [key,value] of Object.entries(previous?.variables??{}))if(safeKey(key))variables[key]=runtimeJson(stateVersion===1?string(value):value);
  const inputWaiting=previous?.waiting?.waitId!==undefined?previous.waiting:undefined;
  const envelope=input.inputWait;
  const admitted=inputWaiting&&envelope!==undefined&&envelope.waitId===inputWaiting.waitId&&Number.isFinite(envelope.admittedAt)
    &&(inputWaiting.deadlineAt===undefined||envelope.admittedAt!<=inputWaiting.deadlineAt);
  const acceptsMessage=input.eventType==='MESSAGE'&&(!previous?.waiting||previous.waiting.kind==='EVENT')&&(!inputWaiting||admitted);
  const approvedTranscript=!!jadeVoice||voiceEntry?.audioTranscription==='JRC_READY'&&input.media?.source==='CENTRAL_ATTACHMENT_REFERENCE';
  if(stateVersion===1&&!inputWaiting||!previous||acceptsMessage)variables.message=runtimeJson(audioStart&&!approvedTranscript?'':input.text);
  const state:RuntimeState=previous?{...previous,runtimeStateVersion:stateVersion,variables,stack:[...previous.stack]}:{runtimeStateVersion:stateVersion,automationId:root.automationId,version:root.version,
    nodeId:root.graph.nodes.find(node=>node.type==='start')!.id,variables,steps:0,stack:[]};
  if(voiceEntry?.audioInputVersion===1&&acceptsMessage)state.lastInputFormat=input.media?.kind==='audio'?'audio':'text';
  const freshStart=!previous||previous.steps===0&&!previous.waiting&&previous.stack.length===0&&previous.nodeId===root.graph.nodes.find(n=>n.type==='start')?.id;
  const jadeConversation=nativeJade&&root.graph.nodes.some(node=>node.id==='jade_start'&&node.type==='start');
  const jadeTeams=jadeConversation&&stateVersion===2&&voiceEntry?.audioInputVersion===1&&hasNativeJadeTeams(root.graph);
  // Scoped to this admitted turn. Never reuse an answer from a previous wait.
  let clarificationTeam:string|undefined,salesReply:string|undefined;
  if(jadeConversation&&freshStart&&acceptsMessage)captureJadeQuestion(state,variables.message,false);
  if(freshStart&&!state.boxDirectory&&input.boxDirectory)state.boxDirectory=BoxDirectorySnapshotSchema.parse(runtimeJson(input.boxDirectory));
  assertRuntimeState(state);
  const finish=(result:RuntimeResult):RuntimeResult=>{
    if(jadeConversation&&(result.status!=='WAITING'||result.state.automationId!==root.automationId||
      !['intent','info','continue','clarify'].includes(result.state.waiting?.nodeId??'')))delete result.state.jadeQuestions;
    assertRuntimeState(result.state);return result;
  };
  // Ordinals are the emission order within this turn, including nested subflows.
  // Persistence adds the durable turn offset; node IDs are not sequence numbers.
  const effects:RuntimeResult['effects']=[],trace:RuntimeResult['trace']=[];
  const announceTimer=(node:FlowNode,when:'enter'|'waiting'|'finish')=>{
    const messages=node.data.timerMessagesV1 as Partial<Record<typeof when,string>>|undefined;
    if(node.type!=='delay'||!messages?.[when])return;
    const text=renderFlowText(messages[when],variables);
    if(text.trim())effects.push({nodeId:node.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text}});
  };
  const cache=new Map<string,PublishedAutomation>([[`${root.automationId}:${root.version}`,root]]);
  const getPublished=async(automationId:string,version:number)=>{const key=`${automationId}:${version}`,known=cache.get(key);if(known)return known;
    const loaded=await resolve(automationId,version);cache.set(key,loaded);return loaded;};
  let published=await getPublished(state.automationId,state.version);
  let current=state.nodeId;
  if(state.waiting){
    const waiting=published.graph.nodes.find(node=>node.id===state.waiting!.nodeId);
    if(!waiting)throw new Error('AUTOMATION_WAIT_NODE_MISSING');
    const voiceAnswer=jadeVoice&&waiting.type==='input'&&waiting.data.inputConfigVersion===2&&waiting.data.inputType==='text';
    if(input.media&&!voiceAnswer&&(waiting.type!=='input'||waiting.data.inputConfigVersion!==3))throw new Error('AUTOMATION_INPUT_MEDIA_VERSION_MISMATCH');
    // Only opt in validated identity fields whose published question offers the command.
    // The field itself isn't on the menu trail, so restore its parent without popping it.
    const identityBack=menuNavigation&&waiting.type==='input'&&waiting.data.inputConfigVersion===2&&
      ['cpf','cnpj','email'].includes(string(waiting.data.inputType))&&string(waiting.data.text).trim().endsWith('\n'+backHint)&&
      !!state.menuTrail?.length&&!!inputWaiting&&admitted;
    if(menuNavigation&&(waiting.type==='menu'||identityBack)&&state.waiting.kind==='EVENT'&&acceptsMessage&&['voltar','0'].includes(input.text.trim().toLocaleLowerCase('pt-BR'))){
      const trail=[...(state.menuTrail??[])];
      if(!identityBack&&trail.length>1)trail.pop();
      const target=trail.at(-1);
      if(target){
        published=await getPublished(target.automationId,target.version);
        const destination=published.graph.nodes.find(node=>node.id===target.nodeId);
        if(destination?.type!=='menu')throw Error('AUTOMATION_MENU_HISTORY_INVALID');
        state.automationId=target.automationId;state.version=target.version;state.stack=JSON.parse(JSON.stringify(target.stack));
        current=target.nodeId;state.menuTrail=trail;
        for(const key of Object.keys(variables))delete variables[key];
        Object.assign(variables,JSON.parse(JSON.stringify(target.variables)),{message:runtimeJson(input.text)});
        delete state.boxSelection;
        trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{navigation:'previous_menu',target:current}});
      }
    }else if(state.waiting.kind==='DELAY'){
      const wakeAt=state.waiting.wakeAt===undefined?undefined:new Date(state.waiting.wakeAt);
      if(wakeAt&&!Number.isFinite(wakeAt.getTime()))throw new Error('AUTOMATION_DELAY_STATE_INVALID');
      if(input.eventType==='MESSAGE'&&wakeAt&&input.now<wakeAt)announceTimer(waiting,'waiting');
      if(input.eventType!=='TIMER'||(wakeAt&&input.now.getTime()<wakeAt.getTime()))return finish({status:'WAITING',state,effects,trace,wait:{kind:'DELAY',nodeId:waiting.id,...(wakeAt?{wakeAt}:{})}});
      announceTimer(waiting,'finish');
      current=next(published.graph,waiting.id)??null;
    }else if(state.waiting.kind==='IO'){
      if(waiting.data.conversationEffectVersion===2||waiting.data.mediaEffectVersion===2){
        const saved=state.waiting;
        if(!saved.waitId)throw new Error('AUTOMATION_EFFECT_WAIT_INVALID');
        const pending=()=>finish({status:'WAITING',state,effects,trace,wait:{kind:'IO',nodeId:waiting.id,waitId:saved.waitId!}});
        if(input.eventType!=='RESUME'||input.payload?.waitId!==saved.waitId)return pending();
        const outcome=input.payload.outcome;
        if(!['success','error','timeout'].includes(String(outcome))){
          trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{outcome:'unknown',pending:true}});
          return pending();
        }
        if(waiting.type==='resolve'){
          if(outcome!=='success')throw new Error('AUTOMATION_CONVERSATION_RESOLVE_FAILED');
          state.nodeId=null;state.stack=[];delete state.waiting;
          return finish({status:'COMPLETED',state,effects,trace});
        }
      }
      if(input.eventType!=='RESUME')return finish({status:'WAITING',state,effects,trace,wait:{kind:'IO',nodeId:waiting.id}});
      const target=string(waiting.data.target),rawOutput=input.payload?.output;
      let outcome=string(input.payload?.outcome)||'unknown';
      let output=waiting.type==='http'&&waiting.data.httpConfigVersion!==undefined&&waiting.data.responseMode==='body'&&input.payload?.outcome==='success'
        ?(rawOutput&&typeof rawOutput==='object'&&'body' in rawOutput?rawOutput.body:null):rawOutput;
      if(waiting.type==='http'&&waiting.data.httpConfigVersion!==undefined&&waiting.data.responseMode==='selected'){
        const fields=ResponseFieldsSchema.parse(waiting.data.responseFields);
        const selected=outcome==='success'?projectHttpResponse(rawOutput,fields):null;
        // A failed lookup must not expose data left by a previous iteration.
        for(const field of fields){
          if(!selected)delete variables[field.target];
          else variables[field.target]=stateVersion===1?runtimeText(selected.fields[field.target]):runtimeJson(selected.fields[field.target]);
        }
        const status=rawOutput&&typeof rawOutput==='object'&&Object.hasOwn(rawOutput,'status')
          ?(rawOutput as Record<string,unknown>).status:undefined;
        const known=typeof status==='number'&&Number.isInteger(status)&&(
          (outcome==='client_error'&&status>=400&&status<500)||
          (outcome==='server_error'&&status>=500&&status<600));
        const uncertainWrite=waiting.data.httpConfigVersion===2&&(status===408||outcome==='server_error');
        if(!selected&&(outcome==='success'||uncertainWrite))outcome='unknown';
        // In live dispatch the outbox stays UNKNOWN and never schedules a
        // resume for a write without a receipt. Stop the synthetic turn too.
        if(input.flowSimulation&&waiting.data.httpConfigVersion===2&&(outcome==='unknown'||outcome==='timeout')){
          trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{outcome:'unknown',pending:true}});
          return finish({status:'WAITING',state,effects,trace,wait:{kind:'IO',nodeId:waiting.id}});
        }
        output=selected?.status??(known&&!uncertainWrite?status:null);
      }
      if(safeKey(target))variables[target]=stateVersion===1?runtimeJson(runtimeText(runtimeJson(output??null))):runtimeJson(output);
      const allowed=automationNodePorts(waiting);
      current=next(published.graph,waiting.id,allowed.includes(outcome)?outcome:allowed.at(-1))??null;
    }else if(waiting.type==='whatsapp-flow'){
      if(!input.flowSimulation)throw Error('AUTOMATION_FLOW_TRANSPORT_DISABLED');
      const config=WhatsAppFlowConfig.parse(waiting.data);
      const {waitId,deadlineAt}=state.waiting;
      if(!waitId||deadlineAt===undefined||input.inputWait?.waitId!==waitId)throw Error('AUTOMATION_SIMULATION_FLOW_WAIT_MISMATCH');
      let port='timeout';
      if(input.now.getTime()<deadlineAt){
        const event=input.flowResponse;
        if(!event||event.nodeId!==waiting.id||event.waitId!==waitId)throw Error('AUTOMATION_SIMULATION_FLOW_WAIT_MISMATCH');
        const answer=event.type==='FLOW_REPLY'?readFlowReply({type:'nfm_reply',nfm_reply:{name:'flow',response_json:JSON.stringify({...event.fields,flow_token:waitId})}},waitId,config.responseField):null;
        if(answer!==null&&safeKey(config.variable)){
          variables[config.variable]=runtimeJson(answer);
          port='completed';
        }else port='error';
      }
      trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{port}});
      current=next(published.graph,waiting.id,port)??null;
    }else if(waiting.type==='directory-menu'){
      const saved=state.waiting,{config,route,text,errorText,backValue}=directoryMenu(waiting,state);
      if(!route.agents.length)throw Error('AUTOMATION_MENU_WAIT_INVALID');
      if(!saved.waitId||!Number.isInteger(saved.invalidAttempts)||saved.invalidAttempts!<0||saved.invalidAttempts!>=config.maxAttempts||
        (config.timeoutSeconds!==undefined)!==(saved.deadlineAt!==undefined))throw Error('AUTOMATION_MENU_WAIT_INVALID');
      const pending=()=>finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:waiting.id,waitId:state.waiting!.waitId!,
        ...(saved.deadlineAt===undefined?{}:{deadlineAt:new Date(saved.deadlineAt)})}} as RuntimeResult);
      if(input.inputWait?.waitId!==saved.waitId)return pending();
      if(input.eventType==='TIMER'){
        if(saved.deadlineAt===undefined||input.now.getTime()<saved.deadlineAt)return pending();
        current=next(published.graph,waiting.id,'timeout')??null;
      }else if(input.eventType==='MESSAGE'&&Number.isFinite(input.inputWait.admittedAt)){
        if(saved.deadlineAt!==undefined&&input.inputWait.admittedAt!>saved.deadlineAt)current=next(published.graph,waiting.id,'timeout')??null;
        else{
          const value=input.text.trim(),index=route.agents.findIndex((a,i)=>(a.optionValue??String(i+1))===value);
          if(index>=0){state.boxSelection={routeKey:config.routeKey,agentId:route.agents[index]!.id,language:config.language,menuNodeId:waiting.id};current=next(published.graph,waiting.id,'selected')??null;}
          else if(value===backValue){delete state.boxSelection;current=next(published.graph,waiting.id,'back')??null;}
          else if(saved.invalidAttempts!+1>=config.maxAttempts)current=next(published.graph,waiting.id,'exhausted')??null;
          else{state.waiting={...saved,invalidAttempts:saved.invalidAttempts!+1,waitId:randomUUID()};
            effects.push({nodeId:waiting.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text:errorText+'\n'+text}});return pending();}
        }
      }else return pending();
      if(!current)throw Error('AUTOMATION_MENU_CONNECTION_MISSING');
    }else if(waiting.type==='input'&&waiting.data.inputConfigVersion!==undefined){
      const config=InputCaptureConfigSchema.parse(waiting.data);
      const saved=state.waiting;
      if(config.inputConfigVersion===3&&saved.inputConfigVersion!==3)throw new Error('AUTOMATION_INPUT_WAIT_INVALID');
      if(!saved.waitId||saved.deadlineAt!==undefined&&!Number.isFinite(saved.deadlineAt))throw new Error('AUTOMATION_INPUT_WAIT_INVALID');
      if(config.inputConfigVersion!==1&&(!Number.isInteger(saved.invalidAttempts)||saved.invalidAttempts!<0||saved.invalidAttempts!>=config.maxAttempts))
        throw new Error('AUTOMATION_INPUT_WAIT_INVALID');
      const pending=()=>finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:waiting.id,waitId:state.waiting!.waitId!,...(saved.deadlineAt===undefined?{}:{deadlineAt:new Date(saved.deadlineAt)})}} as RuntimeResult);
      if(input.inputWait?.waitId!==saved.waitId)return pending();
      if(input.eventType==='TIMER'){
        if(saved.deadlineAt===undefined||input.now.getTime()<saved.deadlineAt)return pending();
        current=next(published.graph,waiting.id,'timeout')??null;
      }else if(input.eventType==='MESSAGE'&&Number.isFinite(input.inputWait.admittedAt)){
        if(saved.deadlineAt!==undefined&&input.inputWait.admittedAt!>saved.deadlineAt)current=next(published.graph,waiting.id,'timeout')??null;
        else if(voiceAnswer&&!jadeVoice.text){
          state.waiting={...saved,waitId:randomUUID()};
          effects.push({nodeId:waiting.id,ordinal:effects.length,kind:'SEND_TEXT',
            payload:{text:'Não consegui entender o áudio. Pode me responder por texto, por favor?'}});
          return pending();
        }else if(config.inputConfigVersion!==1){
          if(stateVersion!==2)throw new Error('AUTOMATION_INPUT_RUNTIME_VERSION_MISMATCH');
          const captured=config.inputConfigVersion===3?parseMediaInputCapture(config.inputType,input.media):parseInputCapture(config.inputType,input.text);
          if(captured.valid){
            if(jadeConversation&&published===root&&['menu','continue','clarify'].includes(waiting.id))
              captureJadeQuestion(state,captured.value,waiting.id!=='menu');
            if(jadeTeams&&published===root&&config.inputConfigVersion===2&&config.inputType==='text'&&
               config.variable==='pedido'&&typeof captured.value==='string'){
              if(waiting.id==='clarify')clarificationTeam=jadeTeamAnswer(captured.value);
              if(waiting.id==='sales_detail')salesReply=captured.value;
            }
            variables[config.variable]=runtimeJson(captured.value);current=next(published.graph,waiting.id)??null;
            trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{valid:true,inputType:config.inputType,port:'next'}});
          }else{
            const invalidAttempts=saved.invalidAttempts!+1,exhausted=invalidAttempts===config.maxAttempts;
            trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{valid:false,inputType:config.inputType,invalidAttempts,maxAttempts:config.maxAttempts,port:exhausted?'exhausted':'retry'}});
            if(exhausted){current=next(published.graph,waiting.id,'exhausted')??null;if(!current)throw new Error('AUTOMATION_INPUT_EXHAUSTED_CONNECTION_MISSING');}
            else{state.waiting={...saved,waitId:randomUUID(),invalidAttempts};effects.push({nodeId:waiting.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text:config.errorMessage??'Resposta inválida. Confira o formato e tente novamente.'}});return pending();}
          }
        }else{variables[string(waiting.data.variable)]=runtimeJson(input.text);current=next(published.graph,waiting.id)??null;}
      }else return pending();
      if(config.inputConfigVersion!==1&&!current)throw new Error('AUTOMATION_INPUT_CONNECTION_MISSING');
    }else if(waiting.type==='menu'&&waiting.data.menuConfigVersion===2){
      const config=MenuAttemptConfigSchema.parse(waiting.data),saved=state.waiting;
      if(config.menuConfigVersion!==2||!saved.waitId||!Number.isInteger(saved.invalidAttempts)||saved.invalidAttempts!<0||
        saved.invalidAttempts!>=config.maxAttempts||saved.deadlineAt!==undefined&&!Number.isFinite(saved.deadlineAt)||
        (config.timeoutSeconds!==undefined)!==(saved.deadlineAt!==undefined))throw new Error('AUTOMATION_MENU_WAIT_INVALID');
      const pending=()=>finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:waiting.id,waitId:state.waiting!.waitId!,
        ...(saved.deadlineAt===undefined?{}:{deadlineAt:new Date(saved.deadlineAt)})}} as RuntimeResult);
      if(input.inputWait?.waitId!==saved.waitId)return pending();
      if(input.eventType==='TIMER'){
        if(saved.deadlineAt===undefined||input.now.getTime()<saved.deadlineAt)return pending();
        current=next(published.graph,waiting.id,'timeout')??null;
      }else if(input.eventType==='MESSAGE'&&Number.isFinite(input.inputWait.admittedAt)){
        if(saved.deadlineAt!==undefined&&input.inputWait.admittedAt!>saved.deadlineAt)current=next(published.graph,waiting.id,'timeout')??null;
        else{
          const selected=input.text.trim(),option=menuOptions(waiting).find(item=>item.value===selected);
          if(option){
            const variable=string(waiting.data.variable)||'menu.choice';if(config.choiceStorage!=='NONE'&&safeKey(variable))variables[variable]=config.choiceStorage==='LABEL'?option.label:selected;
            current=next(published.graph,waiting.id,`option-${option.value}`)??null;
          }else{
            const invalidAttempts=saved.invalidAttempts!+1;
            trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{invalidAttempts,maxAttempts:config.maxAttempts,
              port:invalidAttempts===config.maxAttempts?'exhausted':'retry'}});
            if(invalidAttempts===config.maxAttempts)current=next(published.graph,waiting.id,'exhausted')??null;
            else{
              state.waiting={...saved,waitId:randomUUID(),invalidAttempts};
              const prompt=renderFlowText(waiting.data.text,variables),list=menuOptions(waiting).map(item=>`${item.value} - ${item.label}`).join('\n');
              effects.push({nodeId:waiting.id,ordinal:effects.length,kind:'SEND_TEXT',
                payload:{text:[renderFlowText(config.errorMessage,variables),prompt,list,backHint].filter(Boolean).join('\n')}});
              return pending();
            }
          }
        }
      }else return pending();
      if(!current)throw new Error('AUTOMATION_MENU_CONNECTION_MISSING');
    }else if(waiting.type==='menu'&&waiting.data.menuConfigVersion!==undefined){
      const config=MenuAttemptConfigSchema.parse(waiting.data),saved=state.waiting;
      const attempts=saved.invalidAttempts;
      if(typeof attempts!=='number'||!Number.isInteger(attempts)||attempts<0||attempts>=config.maxAttempts)throw new Error('AUTOMATION_MENU_WAIT_INVALID');
      const pending=()=>finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:waiting.id}});
      if(input.eventType!=='MESSAGE')return pending();
      const selected=input.text.trim(),option=menuOptions(waiting).find(item=>item.value===selected);
      if(option){
        const variable=string(waiting.data.variable)||'menu.choice';if(safeKey(variable))variables[variable]=selected;
        current=next(published.graph,waiting.id,`option-${option.value}`)??null;
      }else{
        const invalidAttempts=attempts+1;
        trace.push({nodeId:waiting.id,type:waiting.type,label:waiting.label,input:{},output:{invalidAttempts,maxAttempts:config.maxAttempts,port:invalidAttempts===config.maxAttempts?'exhausted':'retry'}});
        if(invalidAttempts===config.maxAttempts){
          current=next(published.graph,waiting.id,'exhausted')??null;
          if(!current)throw new Error('AUTOMATION_MENU_EXHAUSTED_CONNECTION_MISSING');
        }else{
          state.waiting={...saved,invalidAttempts};
          const prompt=renderFlowText(waiting.data.text,variables),list=menuOptions(waiting).map(item=>`${item.value} - ${item.label}`).join('\n');
          effects.push({nodeId:waiting.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text:[prompt,list,'Responda com o número da opção.',backHint].filter(Boolean).join('\n')}});
          return pending();
        }
      }
    }else{
      if(input.eventType==='TIMER')throw new Error('AUTOMATION_EVENT_WAIT_REQUIRES_EVENT');
      if(waiting.type==='input'){
        const variable=string(waiting.data.variable);if(safeKey(variable))variables[variable]=runtimeJson(input.text);
        current=next(published.graph,waiting.id)??null;
      }else if(waiting.type==='menu'){
        const selected=input.text.trim(),option=menuOptions(waiting).find(item=>item.value===selected);
        if(!option){const prompt=renderFlowText(waiting.data.text,variables),list=menuOptions(waiting).map(item=>`${item.value} - ${item.label}`).join('\n');
          effects.push({nodeId:waiting.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text:[prompt,list,'Responda com o número da opção.',backHint].filter(Boolean).join('\n')}});
          return finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:waiting.id}});}
        const variable=string(waiting.data.variable)||'menu.choice';if(safeKey(variable))variables[variable]=selected;
        current=next(published.graph,waiting.id,`option-${option.value}`)??null;
      }else throw new Error('AUTOMATION_EVENT_WAIT_INVALID');
    }
    delete state.waiting;
  }
  for(let turn=0;turn<500;turn++){
    assertRuntimeState(state);
    if(++state.steps>5000)throw new Error('AUTOMATION_STEP_LIMIT');
    const activeFrame=state.stack.at(-1);if(activeFrame?.deadlineAt&&input.now.getTime()>activeFrame.deadlineAt)throw new Error('AUTOMATION_SUBFLOW_TIMEOUT');
    if(!current){
      const frame=state.stack.pop();
      if(!frame){state.nodeId=null;return finish({status:'COMPLETED',state,effects,trace});}
      if(frame.outputSchema&&!schemaMatches(frame.outputSchema,variables))throw new Error('AUTOMATION_SUBFLOW_OUTPUT_SCHEMA_INVALID');
      if(frame.child)trace.push({nodeId:frame.child.nodeId,type:'subflow-result',label:'Subflow concluído',input:frame.child.input,output:{automationId:frame.child.automationId,version:frame.child.version,correlationId:frame.child.correlationId,variables}});
      published=await getPublished(frame.automationId,frame.version);state.automationId=frame.automationId;state.version=frame.version;current=frame.returnNodeId;continue;
    }
    const node=published.graph.nodes.find(candidate=>candidate.id===current);if(!node)throw new Error('AUTOMATION_NODE_MISSING');
    if(node.type==='annotation')throw Error('AUTOMATION_ANNOTATION_NOT_EXECUTABLE');
    const record={nodeId:node.id,type:node.type,label:node.label,input:{message:variables.message??''},output:{} as Record<string,unknown>};trace.push(record);
    if(node.type==='whatsapp-flow'){
      if(!input.flowSimulation||!input.effectWaitId)throw Error('AUTOMATION_FLOW_TRANSPORT_DISABLED');
      const config=WhatsAppFlowConfig.parse(node.data);
      const waitId=input.effectWaitId({automationId:state.automationId,version:state.version,nodeId:node.id,step:state.steps});
      const deadlineAt=input.now.getTime()+config.timeoutSeconds*1000;
      state.nodeId=node.id;
      state.waiting={kind:'EVENT',nodeId:node.id,waitId,deadlineAt};
      record.output={simulated:true,field:config.responseField};
      return finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:node.id,waitId,deadlineAt:new Date(deadlineAt)},
        flowWait:{nodeId:node.id,waitId,field:config.responseField,body:config.body,cta:config.cta}});
    }
    if(node.type==='redirect'){
      const destination=next(published.graph,node.id);
      if(!destination)throw Error('AUTOMATION_REDIRECT_MISSING');
      current=destination;state.nodeId=current;continue;
    }
    if(node.type==='end') {current=null;continue;}
    if(node.type==='handoff'){
      if(node.data.handoffVersion===3){
        const config=RouteHandoffV3Schema.parse(node.data),snapshot=state.boxDirectory;
        if(!snapshot)throw Error('FLOW_BOX_PROFILE_REQUIRED');
        const selected=state.boxSelection?.routeKey===config.routeKey?state.boxSelection:undefined;
        const payload=resolveRouteHandoff(snapshot,config.routeKey,selected?.agentId),route=snapshot.routes.find(r=>r.routeKey===config.routeKey)!;
        const name=route.mode==='TEAM'?route.teamName:route.agents.find(a=>a.id===selected?.agentId)!.name;
        const en=selected?.language==='en'||state.variables.language==='en';
        effects.push({nodeId:node.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text:en?`Please wait, we will transfer your conversation to ${name}.`:`Aguarde, vamos encaminhar seu atendimento para ${name}.`}});
        record.output={status:'HANDOFF_PENDING',target:payload.target};
        effects.push({nodeId:node.id,ordinal:effects.length,kind:'HANDOFF',payload});state.nodeId=null;
        return finish({status:'HANDOFF',state,effects,trace});
      }
      const native=hasNativeHandoffConfig(node.data),parsed=native?AutomationHandoffConfigSchema.safeParse(node.data):null;
      if(parsed&&!parsed.success)throw new Error('AUTOMATION_HANDOFF_CONFIG_INVALID');
      let payload:Record<string,unknown>=parsed?.success?{...parsed.data}:{};
      if(parsed?.success&&parsed.data.handoffVersion===1&&parsed.data.intake){
        const intake=parsed.data.intake;
        delete payload.intake;
        const capture=IntakeHandoffCaptureSchema.safeParse({configuration_id:intake.configurationId,configuration_revision:intake.configurationRevision,
          input:Object.fromEntries(Object.entries(intake.input).map(([key,value])=>[key,renderFlowText(value,variables)])
           .filter(([key,value])=>!['profile','severity','impact','urgency'].includes(key!)||value!==''))});
        // Keep the full text in the mirrored conversation, not a silently shortened ticket.
        const error=!capture.success?'intake_capture_invalid':
          new TextEncoder().encode(JSON.stringify(capture.data)).byteLength>6500?'intake_capture_too_large':null;
        payload.intakeRequest=error?{configuration_id:intake.configurationId,configuration_revision:intake.configurationRevision,input:{},capture_error:error}:capture.data;
      }
      record.output=parsed?.success?{status:'HANDOFF_PENDING',destination:parsed.data.destination,target:parsed.data.target}
        :{status:'ACTION_REQUIRED',reason:'HANDOFF_DESTINATION_REQUIRED'};
      effects.push({nodeId:node.id,ordinal:effects.length,kind:'HANDOFF',payload});state.nodeId=null;return finish({status:'HANDOFF',state,effects,trace});
    }
    if(node.type==='directory-menu'){
      const {config,route,text}=directoryMenu(node,state),waitId=randomUUID(),deadlineAt=config.timeoutSeconds===undefined?undefined:input.now.getTime()+config.timeoutSeconds*1000;
      if(!route.agents.length){
        const back=next(published.graph,node.id,'back');if(published.graph.nodes.find(n=>n.id===back)?.type!=='menu')throw Error('FLOW_BOX_ROUTE_UNAVAILABLE');
        effects.push({nodeId:node.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text:config.language==='en'?'No attendants are available in this department. Please choose another department.':'Não há atendentes disponíveis neste departamento. Escolha outro departamento.'}});
        delete state.boxSelection;current=back!;continue;
      }
      delete state.boxSelection;
      effects.push({nodeId:node.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text}});
      state.nodeId=node.id;state.waiting={kind:'EVENT',nodeId:node.id,waitId,invalidAttempts:0,...(deadlineAt===undefined?{}:{deadlineAt})};
      return finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:node.id,waitId,...(deadlineAt===undefined?{}:{deadlineAt:new Date(deadlineAt)})}});
    }
    if(node.type==='message'){
      const text=renderFlowText(node.data.text,variables);record.output={text};effects.push({nodeId:node.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text,
        ...(node.data.jrcAttendanceProtocolVersion===1?{jrcAttendanceProtocolVersion:1}:{})}});
    }
    if(node.type==='input'||node.type==='menu'){
      if(menuNavigation&&node.type==='menu'){
        const trail=[...(state.menuTrail??[])],last=trail.at(-1);
        if(!last||last.automationId!==state.automationId||last.version!==state.version||last.nodeId!==node.id){
          if(trail.length>=100)trail.shift();
          trail.push({automationId:state.automationId,version:state.version,nodeId:node.id,stack:JSON.parse(JSON.stringify(state.stack)),variables:JSON.parse(JSON.stringify(variables))});
        }
        state.menuTrail=trail;
      }
      const prompt=renderFlowText(node.data.text,variables),text=node.type==='menu'
        ? [prompt,menuOptions(node).map(item=>`${item.value} - ${item.label}`).join('\n'),backHint].filter(Boolean).join('\n'):prompt;
      if(text.trim())effects.push({nodeId:node.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text}});
      if(node.type==='input'&&node.data.inputConfigVersion!==undefined){
        const config=InputCaptureConfigSchema.parse(node.data),waitId=randomUUID(),deadlineAt=config.timeoutSeconds===undefined?undefined:input.now.getTime()+config.timeoutSeconds*1000;
        if(config.inputConfigVersion!==1&&stateVersion!==2)throw new Error('AUTOMATION_INPUT_RUNTIME_VERSION_MISMATCH');
        if(deadlineAt!==undefined&&!Number.isFinite(deadlineAt))throw new Error('AUTOMATION_INPUT_DEADLINE_INVALID');
        state.nodeId=node.id;state.waiting={kind:'EVENT',nodeId:node.id,waitId,...(config.inputConfigVersion===3?{inputConfigVersion:3 as const}:{}),...(config.inputConfigVersion!==1?{invalidAttempts:0}:{}),...(deadlineAt===undefined?{}:{deadlineAt})};
        return finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:node.id,waitId,...(deadlineAt===undefined?{}:{deadlineAt:new Date(deadlineAt)})}});
      }
      const boundedMenu=node.type==='menu'&&node.data.menuConfigVersion!==undefined;
      if(boundedMenu){
        const config=MenuAttemptConfigSchema.parse(node.data);
        if(config.menuConfigVersion===2){
          const deadlineAt=config.timeoutSeconds===undefined?undefined:input.now.getTime()+config.timeoutSeconds*1000,waitId=randomUUID();
          state.nodeId=node.id;state.waiting={kind:'EVENT',nodeId:node.id,waitId,invalidAttempts:0,...(deadlineAt===undefined?{}:{deadlineAt})};
          return finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:node.id,waitId,
            ...(deadlineAt===undefined?{}:{deadlineAt:new Date(deadlineAt)})}});
        }
      }
      state.nodeId=node.id;state.waiting={kind:'EVENT',nodeId:node.id,...(boundedMenu?{invalidAttempts:0}:{})};return finish({status:'WAITING',state,effects,trace,wait:{kind:'EVENT',nodeId:node.id}});
    }
    if(node.type==='delay'){
      announceTimer(node,'enter');
      const seconds=Number(node.data.seconds);const wakeAt=new Date(input.now.getTime()+seconds*1000);
      state.nodeId=node.id;state.waiting={kind:'DELAY',nodeId:node.id,...(stateVersion===2?{wakeAt:wakeAt.getTime()}:{})};return finish({status:'WAITING',state,effects,trace,wait:{kind:'DELAY',nodeId:node.id,wakeAt}});
    }
    if(node.type==='subflow'){
      if(dependencyPolicy===1&&state.stack.length>=SUBFLOW_MAX_DEPTH)throw new Error('AUTOMATION_SUBFLOW_DEPTH_LIMIT');
      const automationId=string(node.data.automationId),version=Number(node.data.version),returnNodeId=next(published.graph,node.id);
      if(!returnNodeId)throw new Error('AUTOMATION_SUBFLOW_RETURN_MISSING');
      if(state.stack.some(frame=>frame.automationId===automationId)||automationId===published.automationId)throw new Error('AUTOMATION_SUBFLOW_RECURSION');
      const child=await getPublished(automationId,version);
      if(runtimeStateVersion(undefined,child.runtimeStateVersion)!==stateVersion)throw new Error('AUTOMATION_SUBFLOW_RUNTIME_VERSION_MISMATCH');
      const inputMap=node.data.input&&typeof node.data.input==='object'&&!Array.isArray(node.data.input)?node.data.input as Record<string,unknown>:{};
      const childInput=Object.fromEntries(Object.entries(inputMap).map(([key,value])=>[key,stateVersion===2?renderRuntimeValue(value,variables):renderFlowText(value,variables)]));
      if(node.data.inputSchema&&!schemaMatches(node.data.inputSchema,childInput))throw new Error('AUTOMATION_SUBFLOW_INPUT_SCHEMA_INVALID');
      for(const [key,value] of Object.entries(childInput))if(safeKey(key))variables[key]=runtimeJson(value);
      const correlationId=randomUUID(),timeoutMs=Number(node.data.timeoutMs??10000);
      record.output={automationId,version,correlationId,input:childInput,status:'STARTED'};
      state.stack.push({automationId:published.automationId,version:published.version,returnNodeId,deadlineAt:input.now.getTime()+timeoutMs,
        ...(node.data.outputSchema&&typeof node.data.outputSchema==='object'?{outputSchema:node.data.outputSchema as Record<string,unknown>}:{ }),child:{nodeId:node.id,automationId,version,correlationId,input:childInput}});published=child;
      state.automationId=automationId;state.version=version;current=published.graph.nodes.find(candidate=>candidate.type==='start')!.id;continue;
    }
    if(dataTypes.has(node.type)){
      if(node.data.configVersion===2){
        if(!isDataNodeType(node.type)||!getDataNodeV2Schema(node.type).safeParse(node.data).success)throw new Error('AUTOMATION_DATA_CONFIG_INVALID');
        try{record.output=executeDataNode(node.type,node.data,variables,stateVersion===2?'json':'legacy',input.now);
          current=next(published.graph,node.id,'success')??null;
        }catch(error){
          const code=error instanceof Error?error.message:'';
          if(!/^(?:AUTOMATION_DATA_|AUTOMATION_JSON_|AUTOMATION_EXPRESSION_|AUTOMATION_STATE_VALUE_)[A-Z_]+$/u.test(code)||code==='AUTOMATION_DATA_RUNTIME_VERSION_MISMATCH')throw error;
          variables[node.data.errorVariable as string]=runtimeJson({code});record.output={outcome:'ERROR',code};
          current=next(published.graph,node.id,'error')??null;
        }
        if(!current)throw new Error('AUTOMATION_DATA_RETURN_MISSING');continue;
      }
      record.output=executeDataNode(node.type,node.data,variables,stateVersion===2?'json':'legacy');
    }
    if(node.data.conversationEffectVersion===2||node.data.mediaEffectVersion===2){
      const config=node.type==='media'?MediaEffectConfigSchema.parse(node.data):ConversationEffectConfigSchema.parse(node.data);
      if('voice' in config&&config.voice){
        const mode=voiceEntry?.audioReplyMode;
        const preferAudio=mode==='MATCH'?state.lastInputFormat==='audio':
          mode==='PREFERENCE'&&/^[aá]udio$/iu.test(string(variables.preferenciaResposta).trim());
        if(!preferAudio){
          const text=renderFlowText(config.caption,variables);
          if(!text.trim())throw Error('AUTOMATION_VOICE_TEXT_REQUIRED');
          record.output={format:'text'};
          effects.push({nodeId:node.id,ordinal:effects.length,kind:'SEND_TEXT',payload:{text}});
          current=next(published.graph,node.id,'success')??null;
          continue;
        }
      }
      if(node.type!=='media'&&(!('operation' in config)||config.operation!==node.type))throw new Error('AUTOMATION_EFFECT_CONFIG_INVALID');
      const waitId=input.effectWaitId?.({automationId:state.automationId,version:state.version,nodeId:node.id,step:state.steps})??randomUUID();
      ConversationEffectWaitSchema.parse({nodeId:node.id,operation:node.type,waitId});
      const kind=node.type==='media'?'SEND_MEDIA':'IO_CONVERSATION';
      const payload={...config,nodeType:node.type,runtimeStateVersion:stateVersion,variables,waitId,
        definitionAutomationId:state.automationId,definitionVersion:state.version};
      record.output={queued:true,kind,waitId};effects.push({nodeId:node.id,ordinal:effects.length,kind,payload});
      state.nodeId=node.id;state.waiting={kind:'IO',nodeId:node.id,waitId};
      return finish({status:'WAITING',state,effects,trace,wait:{kind:'IO',nodeId:node.id,waitId}});
    }
    if(ioTypes.has(node.type)){
      if(node.type==='ai-generate'&&node.data.knowledge!==undefined){
        const profile=AiKnowledgeSchema.safeParse(node.data.knowledge);
        if(node.data.aiConfigVersion!==1||!profile.success||profile.data.automationId!==state.automationId)
          throw Error('AUTOMATION_AI_KNOWLEDGE_SCOPE');
      }
      const kind=node.type==='http'?'IO_HTTP':node.type==='sql'?'IO_SQL':node.type==='code'?'IO_CODE':'IO_AI';
      const prior=jadeConversation&&published===root&&(node.id==='intent'||node.id==='info')?state.jadeQuestions?.previous:undefined;
      const values=nativeJade&&kind==='IO_AI'?jadeModelInput(node.data,variables,prior):{...node.data,variables};
      const payload={...values,nodeType:node.type,runtimeStateVersion:stateVersion};record.output={queued:true,kind};effects.push({nodeId:node.id,ordinal:effects.length,kind,payload});
      state.nodeId=node.id;state.waiting={kind:'IO',nodeId:node.id};return finish({status:'WAITING',state,effects,trace,wait:{kind:'IO',nodeId:node.id}});
    }
    if(node.type==='variable'){
      const key=string(node.data.variable);
      if(node.data.scriptV1!==undefined){
        const script=FlowScriptSchema.parse(node.data.scriptV1);
        if(script.variable!==key||!safeKey(key))throw Error('AUTOMATION_SCRIPT_TARGET_INVALID');
        const value=runFlowScript(script,runtimeText(variables.message),runtimeText(variables.destino),runtimeText(variables.contact),
          field=>Object.hasOwn(variables,field)?runtimeText(variables[field]):undefined);
        if(value===undefined)throw Error('AUTOMATION_SCRIPT_INPUT_REQUIRED');
        variables[key]=value;
      }else if(safeKey(key))variables[key]=stateVersion===2?renderRuntimeValue(node.data.value,variables):renderFlowText(node.data.value,variables);
    }
    let port='next';
    if(node.type==='switch'){
      const config=SwitchNodeConfigSchema.parse(node.data);
      if(jadeTeams&&published===root&&node.id==='route'&&config.variable==='intencao'&&
          ['COMERCIAL','COMERCIAL_SEM_DETALHE','PESSOA_COMERCIAL','PESSOA_SUPORTE','PESSOA_FINANCEIRO'].includes(string(variables.intencao))){
        const text=normalizeJadeText(string(variables.pedido)),request=handoffRequest(text);
        if(request.intent)variables.intencao='PESSOA_'+request.intent;
        else if(!request.human&&declinesOrAsksForInformation(text))variables.intencao='INFORMACAO';
        else if(variables.intencao==='COMERCIAL_SEM_DETALHE'&&hasSalesDetail(text))variables.intencao='COMERCIAL';
      }
      port=selectSwitchPort(config,variables);
      record.output={port};
    }
    if(node.type==='schedule'){
      const open=isBusinessOpen(node.data,input.now)||selfServiceGate(published.automationId,node.id);
      record.output={open,timezone:node.data.timezone,at:input.now.toISOString()};
      port=open?'open':'closed';
    }
    if(node.type==='condition'){
      const normalize=(value:string)=>node.data.comparisonMode==='JRC_NORMALIZED'?value.toLowerCase().trim():value;
      const actual=normalize(runtimeText(variables[string(node.data.field)])),expected=normalize(renderFlowText(node.data.value,variables)),operator=string(node.data.operator);
      port=compareAnswer(operator,actual,expected)?'yes':'no';
      if(jadeTeams&&published===root&&node.data.comparisonMode==='JRC_NORMALIZED'){
        // After the exit check, a change of mind uses Jade's existing public
        // switch. No direct team dispatch or ERP action is performed here.
        if(salesReply&&node.id==='sales_exit'&&node.data.field==='pedido'&&operator==='equals'&&expected==='sair'&&port==='no'){
          const text=normalizeJadeText(salesReply),team=jadeTeamAnswer(salesReply);
          if(team||(!handoffRequest(text).human&&declinesOrAsksForInformation(text))){
            if(!team)captureJadeQuestion(state,salesReply,false);
            variables.intencao=team?'PESSOA_'+team:'INFORMACAO';
            current=next(root.graph,'intent','success')!;state.nodeId=current;
            record.output={port,intencao:variables.intencao};
            salesReply=undefined;
            continue;
          }
        }
        if(clarificationTeam&&node.data.field==='pedido'&&operator==='equals'&&
            ['fallback_support','fallback_billing','fallback_sales'].includes(node.id)&&expected===clarificationTeam.toLowerCase())
          port='yes';
        if(port==='yes'&&operator==='contains'&&(expected==='atendente'||expected==='humano')&&
            ['detail_human','detail_person','billing_person','billing_human','help_human','help_person'].includes(node.id)){
          const text=normalizeJadeText(actual);
          if(declinesOrAsksForInformation(text)&&!handoffRequest(text).human)port='no';
        }
      }
    }
    current=next(published.graph,node.id,port)??null;state.nodeId=current;
  }
  throw new Error('AUTOMATION_TURN_LIMIT');
}

export function automationPorts(node:FlowNode):string[]{return runtimePorts(node);}
export function parseAutomationGraph(value:unknown):AutomationGraphV1{return FlowGraphSchema.parse(value) as AutomationGraphV1;}
