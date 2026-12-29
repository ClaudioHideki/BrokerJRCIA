import {Link} from 'react-router';
import {BlockDraftEditor} from '../automations/BlockDraftEditor.js';
import {ChatbotDraftTools} from '../automations/ChatbotDraftTools.js';
import {ConnectorPanel} from '../automations/ConnectorPanel.js';
import {ReviewRuleEditor} from '../automations/ReviewRuleEditor.js';
import {VoiceDraftEditor} from '../automations/VoiceDraftEditor.js';
import {ConfigureBlock,customPorts,customTitle,customType,newDraft,outputTitle,replaceInGraph,reviewRows} from '../automations/ConfigureBlock.js';
import {adaptImport,adaptFormQuestions} from '../automations/adapt-import.js';
import {AuthoringFields,ExitFields,noteInk} from '../automations/node-editors/AuthoringFields.js';
import {childOf, humanType, initialCardStyle, MiniMap, Neighbours, pathTo, StudioBar, type Drawer, type Studio} from '../automations/DiagramStudio.js';
import {WhatsAppFlowEditor} from '../automations/node-editors/WhatsAppFlowEditor.js';
import {RouteReview} from '../automations/RouteReview.js';
import {blankScript,ScriptDesk,outputNames} from '../automations/ScriptDesk.js';
import {TrialFields} from '../automations/TrialPanel.js';
import {LigoPalette} from '../automations/LigoPalette';
import {BlockLibrary} from '../automations/BlockLibrary.js';
import {available,voiceBlocks,libraryBlocks,normalizeBlockSearch,type LibraryBlock,type CatalogBlock} from '../automations/block-library.js';
import { apiDraft,makeSurvey,mapMenuEdge } from '../automations/ligo.js';
import {StudioOptions,encodeStudio,decodeStudio} from '../automations/StudioOptions.js';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { appendFlowQuestion, AUTOMATION_NODE_CATALOG_V1, FLOW_NODE_CATALOG, automationNodePorts, type FlowGraph, type FlowNode } from '@jrc/contracts';
import { MenuEditor } from '../automations/node-editors/MenuEditor.js';
import {BoxRoutesSchema,BoxRouteSchema} from '@jrc/contracts';
import {DirectoryMenuEditor,directoryMenuDefaults} from '../automations/node-editors/DirectoryMenuEditor.js';
import { HandoffEditor } from '../automations/node-editors/HandoffEditor.js';
import type { ApiClient } from '../api/client.js';
import { InputEditor } from '../automations/node-editors/InputEditor.js';
import { EntryEditor } from '../automations/node-editors/EntryEditor.js';
import { DataReferencePicker } from '../automations/node-editors/DataReferencePicker.js';
import {DataNodeEditor} from '../automations/node-editors/DataNodeEditor.js';
import {isDataNodeType} from '@jrc/contracts';
import {SwitchEditor} from '../automations/node-editors/SwitchEditor.js';
import { ScheduleEditor } from '../automations/node-editors/ScheduleEditor.js';
import {SubflowEditor} from '../automations/node-editors/SubflowEditor.js';
import {AiNodeEditor} from '../automations/node-editors/AiNodeEditor.js';
import {HttpQueryEditor} from '../automations/node-editors/HttpQueryEditor.js';
import {JadeStepEditor} from '../automations/node-editors/JadeStepEditor.js';
import { ConversationActionEditor } from '../automations/node-editors/ConversationActionEditor.js';
import type { ConversationActionTransport } from '../automations/conversation-api.js';

const portName=(port:string,node?:FlowNode)=> (node&&outputTitle(node,port))??nativePortName(port,node);
const nativePortName=(port:string,node?:FlowNode)=>node?.type==='switch'?(port==='default'?'Saída padrão':String((Array.isArray(node.data.cases)?node.data.cases:[]).find((item:unknown)=>item!==null&&typeof item==='object'&&'id' in item&&'case-'+item.id===port)?.label??port)):port==='selected'?'Atendente escolhido':port==='back'?'Voltar':port==='success'?'Sucesso':port==='error'?'Erro':port==='client_error'?'Erro do cliente':port==='server_error'?'Erro do servidor':port==='exhausted'?'Sem tentativas':port==='timeout'?'Tempo limite':port==='unknown'?'Resultado desconhecido':port==='yes'?'Sim':port==='no'?'Não':port==='open'?'Dentro do horário':port==='closed'?'Fora do horário':port.startsWith('option-')?'Opção '+port.slice(7):'Continuar';
const ioTypes=['http','sql','code','ai-generate','ai-classify','ai-extract','ai-summarize','ai-agent'];
type CatalogItem=CatalogBlock;
export function FlowCanvas({studio,preferredChannel,graph:stored,onChange:store,editable,catalog=FLOW_NODE_CATALOG as readonly CatalogItem[],errorNodeIds=[],focusRequest,trackExternalChanges=false,handoffContext,subflowContext,httpContext,aiContext,actionContext}:{studio?:Studio|undefined;preferredChannel?:string|undefined;graph:FlowGraph;onChange:(graph:FlowGraph)=>void;editable:boolean;catalog?:readonly CatalogItem[];errorNodeIds?:readonly string[];focusRequest?:{nodeId:string;sequence:number}|undefined;trackExternalChanges?:boolean;handoffContext?:{client:ApiClient;organizationId:string}|undefined;subflowContext?:{client:ApiClient;organizationId:string;rootAutomationId:string}|undefined;aiContext?:{client:ApiClient;organizationId:string;rootAutomationId:string}|undefined;httpContext?:{client:ApiClient;organizationId:string;rootAutomationId:string}|undefined;actionContext?:{transport:ConversationActionTransport}|undefined}){
 const graph=useMemo(()=>decodeStudio(stored),[stored]);
 const onChange=(next:FlowGraph)=>store(encodeStudio(next));
 const [style,setStyle]=useState(initialCardStyle);
 const [panel,setPanel]=useState<Drawer>(studio?.openLibrary?'library':'');
 const [selected,setSelected]=useState(graph.nodes[0]?.id??'');
 const [historyVersion,setHistoryVersion]=useState(0);
 const history=useRef<{items:FlowGraph[];index:number}>({items:[graph],index:0});
 const expectedGraph=useRef<FlowGraph|null>(null);
 const currentGraph=useRef(graph);currentGraph.current=graph;
 useLayoutEffect(()=>{if(graph===expectedGraph.current){expectedGraph.current=null;return;}if(graph!==history.current.items[history.current.index]&&JSON.stringify(graph)!==JSON.stringify(history.current.items[history.current.index])){if(trackExternalChanges&&editable){const items=[...history.current.items.slice(0,history.current.index+1),graph].slice(-100);history.current={items,index:items.length-1};}else history.current={items:[graph],index:0};setHistoryVersion(v=>v+1);}},[graph,trackExternalChanges,editable]);
 function emitGraph(next:FlowGraph,coalesce=false){const state=history.current;if(JSON.stringify(next)===JSON.stringify(state.items[state.index]))return;if(coalesce)state.items[state.index]=next;else{state.items=[...state.items.slice(0,state.index+1),next].slice(-100);state.index=state.items.length-1;}expectedGraph.current=next;setHistoryVersion(v=>v+1);onChange(next);}
 function stepHistory(direction:-1|1){const state=history.current,next=state.index+direction;if(!editable||next<0||next>=state.items.length)return;state.index=next;expectedGraph.current=state.items[next]!;setHistoryVersion(v=>v+1);onChange(state.items[next]!);}
 const [zoom,setZoom]=useState(1);
 const [pan,setPan]=useState({x:0,y:0});
 const view=useRef({zoom:1,pan:{x:0,y:0}});
 const panning=useRef<{x:number;y:number;origin:{x:number;y:number}}|null>(null);
 const updateView=(nextZoom:number,nextPan:{x:number;y:number})=>{view.current={zoom:nextZoom,pan:nextPan};setZoom(nextZoom);setPan(nextPan);};
 const scrollRef=useRef<HTMLDivElement>(null);
 const graphBounds=()=>({x:60-Math.min(...graph.nodes.map(n=>n.position.x),0),y:80-Math.min(...graph.nodes.map(n=>n.position.y),0)});
 const [offset,setOffset]=useState(graphBounds);
 const autoFrame=useRef<'initial'|'overview'|null>('initial');
 const minimumZoom=useRef(.02);
 function fit(initial=false){
  const viewport=scrollRef.current;
  if(!viewport)return;
  const nodes=graph.nodes;
  const {x,y}=graphBounds();
  const cards=viewport.querySelectorAll<HTMLElement>('.flow-node');
  const left=nodes.length?Math.min(...nodes.map(n=>n.position.x)):0;
  const top=nodes.length?Math.min(...nodes.map(n=>n.position.y)):0;
  const right=Math.max(left+220,...nodes.map(n=>n.position.x+220));
  const bottom=Math.max(top+106,...nodes.map((n,i)=>n.position.y+(cards[i]?.offsetHeight||140)));
  const width=viewport.clientWidth||800,height=viewport.clientHeight||600;
  const tools=viewport.previousElementSibling;
  const inset=studio?0:tools instanceof HTMLElement&&getComputedStyle(tools).position==='absolute'?tools.offsetHeight+16:0;
  const fitted=Math.min(1,Math.max(1,width-32)/(right-left),Math.max(1,height-inset-(studio?172:32))/(bottom-top));
  minimumZoom.current=Math.min(.02,fitted);
  // At very small scales start on the entry card. Overview always shows the full graph.
  const entry=initial&&fitted<(studio&&nodes.length>9 ? .28 : .1)?(nodes.find(n=>n.type==='start')??nodes[0]):undefined;
  const scale=entry ? (studio ? .78 : .25) : fitted;
  const cx=entry?entry.position.x+110:(left+right)/2;
  const cy=entry?entry.position.y+70:(top+bottom)/2;
  autoFrame.current=initial?'initial':'overview';
  setOffset({x,y});
  updateView(scale,{x:width/2-(cx+x)*scale,y:(height+inset)/2-(cy+y)*scale});
  viewport.scrollLeft=0;viewport.scrollTop=0;
 }
 // Resize only an automatic view. Keep manual zoom, panning and selection intact.
 const fitRef=useRef(fit);
 useLayoutEffect(()=>{fitRef.current=fit;});
 useLayoutEffect(()=>{
  fitRef.current(true);
  const viewport=scrollRef.current;
  if(!viewport||typeof ResizeObserver==='undefined')return;
  const observer=new ResizeObserver(()=>{
   if(autoFrame.current&&viewport.clientWidth&&viewport.clientHeight)fitRef.current(autoFrame.current==='initial');
  });
  observer.observe(viewport);
  return ()=>observer.disconnect();
 },[]);
 function zoomAt(next:number,x:number,y:number){
  autoFrame.current=null;const current=view.current;const bounded=Math.max(minimumZoom.current,Math.min(2,next));const ratio=bounded/current.zoom;
  updateView(bounded,{x:x-(x-current.pan.x)*ratio,y:y-(y-current.pan.y)*ratio});
 }
 function toolbarZoom(factor:number){const viewport=scrollRef.current;zoomAt(view.current.zoom*factor,(viewport?.clientWidth||800)/2,(viewport?.clientHeight||600)/2);}
 function focusNode(id:string){const current=graph.nodes.find(n=>n.id===id);if(!current)return;autoFrame.current=null;setSelected(id);const viewport=scrollRef.current;updateView(1,{x:(viewport?.clientWidth||800)/2-(current.position.x+offset.x+110),y:(viewport?.clientHeight||600)/2-(current.position.y+offset.y+70)});}
 useLayoutEffect(()=>{if(focusRequest){focusNode(focusRequest.nodeId);if(studio&&graph.nodes.some(n=>n.id===focusRequest.nodeId))setPanel('details')}},[focusRequest]);
 function removeNode(id:string){const target=graph.nodes.find(entry=>entry.id===id);if(!editable||!target||target.type==='start')return;const connected=graph.edges.filter(edge=>edge.source===id||edge.target===id).length;if(connected&&!window.confirm('Remover “'+target.label+'” e suas '+connected+' conexões? Você poderá desfazer esta alteração.'))return;emitGraph({...graph,nodes:graph.nodes.filter(entry=>entry.id!==id).map(n=>{
    if(n.type!=='annotation'||n.data.linkedNodeId!==id)return n;
    const data={...n.data};delete data.linkedNodeId;return {...n,data};
  }),edges:graph.edges.filter(edge=>edge.source!==id&&edge.target!==id)});setSelected(graph.nodes.find(entry=>entry.type==='start')?.id??'');setConnecting(null);}
 function centerSelection(){focusNode(graph.nodes.find(n=>n.id===selected)?.id??graph.nodes[0]?.id??'');}
 function duplicate(){
  if(!editable||!node||node.type==='start'||graph.nodes.length>=150)return;
  const id=crypto.randomUUID(),data=structuredClone(node.data);
  // A copy must not pretend to be the parent of an existing subdiagram.
  if(node.type==='unsupported'&&data.sourceType==='Group'){
   delete data.sourceGroup;data.sourceType='GroupCopy';data.trial={op:'blocked'};
  }
  if('formGroupV1' in data)delete data.formGroupV1;
  const base=node.label.slice(0,145);
  let label=base+' (cópia)',i=1;
  while(graph.nodes.some(n=>n.label===label))label=base+' (cópia '+(++i)+')';
  const {x,y}=node.position;
  const position=[{x:x+270,y},{x,y:y+190},{x:x-270,y},{x,y:y-190}]
    .find(p=>p.x>=0&&p.y>=0&&p.x<=100000&&p.y<=100000&&
     !graph.nodes.some(n=>Math.abs(n.position.x-p.x)<230&&Math.abs(n.position.y-p.y)<150))??nextPosition();
  added.current=id;
  emitGraph({...graph,nodes:[...graph.nodes,{...node,id,label,position,data}]});
  setConnecting(null);inspect(id);
 }
 useLayoutEffect(()=>{
  const viewport=scrollRef.current;if(!viewport)return;
  const wheel=(event:WheelEvent)=>{event.preventDefault();const rect=viewport.getBoundingClientRect();const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight||600:1);zoomAt(view.current.zoom*Math.exp(-Math.max(-300,Math.min(300,delta))*.002),event.clientX-rect.left,event.clientY-rect.top);};
  viewport.addEventListener('wheel',wheel,{passive:false});return()=>viewport.removeEventListener('wheel',wheel);
 },[]);
 const [connecting,setConnecting]=useState<{source:string;port:string}|null>(null);
 const [search,setSearch]=useState('');
 const [failedQuestion,setFailedQuestion]=useState<string|null>(null);
 const [locate,setLocate]=useState('');
 const term=normalizeBlockSearch(locate);
 const matches=term?graph.nodes.filter(n=>[n.id,n.label,n.type].some(s=>normalizeBlockSearch(s).includes(term))):[];
 const drag=useRef<{id:string;x:number;y:number;originX:number;originY:number;moved:boolean}|null>(null);
 const node=graph.nodes.find(n=>n.id===selected);
 const patch=(value:Partial<FlowNode>)=>{if(node)emitGraph({...graph,nodes:graph.nodes.map(n=>n.id===node.id?{...n,...value}:n)});};
 const start=graph.nodes.find(n=>n.type==='start'),declared=BoxRoutesSchema.safeParse(start?.data.boxRoutes),boxRoutes=declared.success?declared.data:[];
 const data=(key:string,value:string)=>{if(node)patch({data:{...node.data,[key]:value}});};
 const connect=(source:string,port:string,target:string)=>{
  if(!editable||graph.nodes.some(n=>n.type==='annotation'&&(n.id===source||n.id===target)))return;
  const edges=graph.edges.filter(e=>!(e.source===source&&e.port===port));
  if(target)edges.push({id:crypto.randomUUID(),source,port,target});
  emitGraph({...graph,edges});setConnecting(null);
 };
 const ports=(current:FlowNode)=>customPorts(current)??(catalog===AUTOMATION_NODE_CATALOG_V1?automationNodePorts(current):['delay','subflow'].includes(current.type)?['next']:automationNodePorts(current));
 const alternatives:Record<string,string[]>={
  Script:['variable','data-set','data-rename','data-pick','data-merge','data-map','data-filter','json-parse','json-stringify','expression'],
  Form:['input'],Text:['message'],Menu:['menu'],Conditional:['condition','switch','schedule'],
  Image:['media'],Video:['media'],Human:['handoff'],Redirect:['condition','switch']
 };
 const choices=node?.type==='unsupported'&&!customType(node)&&!node.data.reviewFixture&&adaptFormQuestions(node).length<2&&typeof node.data.sourceType==='string'
  ?catalog.filter(item=>available(item)&&Object.hasOwn(alternatives,String(node.data.sourceType))&&alternatives[String(node.data.sourceType)]!.includes(item.type)):[];
 const initialData=(type:string)=>{
  const defaults:Record<string,unknown>=type==='switch'?{switchVersion:1,variable:'message',cases:[{id:'first',label:'Primeira opção',value:'1'},{id:'second',label:'Segunda opção',value:'2'}]}:type==='message'?{text:'Nova mensagem'}:type==='input'?{inputConfigVersion:1,text:'Qual é sua resposta?',variable:'resposta'}:type==='menu'?{text:'Escolha uma opção:',variable:'menu.choice',options:[{value:'1',label:'Opção 1'},{value:'2',label:'Opção 2'}]}:type==='variable'?{variable:'variavel',value:''}:type==='condition'?{field:'message',operator:'equals',value:''}:type==='handoff'?{handoffVersion:1}:type==='delay'?{seconds:60}:type==='subflow'?{automationId:'',timeoutMs:10000}:type==='http'?{httpConfigVersion:1,method:'GET',url:'',credentialId:'',queryParameters:{},target:'http.result',timeoutMs:15000,maxResponseBytes:32768,retryAttempts:0}:type==='sql'?{credentialId:'',query:'SELECT 1',parameters:[],target:'sql.result',timeoutMs:5000,maxRows:100}:type==='code'?{code:'return input;',input:{},target:'code.result'}:type.startsWith('ai-')?{aiConfigVersion:1,operation:type.replace('ai-',''),credentialId:'',model:'',content:'{{message}}',target:'ai.result',timeoutMs:15000,maxOutputTokens:256,maxResponseBytes:32768,maxCostMicros:100000,...(type==='ai-classify'?{categories:['Categoria 1','Categoria 2']}:type==='ai-extract'?{fields:[{name:'nome',type:'string'}]}:{})}:isDataNodeType(type)?{configVersion:2,target:'resultado',errorVariable:'erro',...(type==='data-set'?{valueSource:{kind:'LITERAL',value:''}}:type==='data-merge'?{sources:['','']}:type==='data-pick'?{source:'',keys:['']}:type==='data-map'?{source:'',field:''}:type==='data-filter'?{source:'',field:'',operator:'equals',valueSource:{kind:'LITERAL',value:''}}:type==='expression'?{source:'',operation:'REFERENCE'}:{source:''})}:{};
  if(type==='annotation')Object.assign(defaults,{text:'',color:'#fff3b6'});
  if(type==='schedule')Object.assign(defaults,{timezone:'America/Sao_Paulo',weekly:[{day:1,start:'09:00',end:'18:00'}],exceptions:[]});
  if(type==='directory-menu')Object.assign(defaults,directoryMenuDefaults(boxRoutes));
  if(type==='handoff'&&boxRoutes.length)Object.assign(defaults,{handoffVersion:3,routeKey:boxRoutes[0]!.routeKey});
  if(type==='media')Object.assign(defaults,{mediaEffectVersion:2,channelId:'',mediaId:'',mediaRevision:1,caption:'',target:'media.result',timeoutMs:15000});
  if(type==='domain')Object.assign(defaults,{conversationEffectVersion:2,operation:'domain',channelId:'',command:'create_lead',target:'domain.result',timeoutMs:15000});
  if(['tag','attribute','note','resolve'].includes(type))Object.assign(defaults,{conversationEffectVersion:2,operation:type,channelId:'',target:'action.result',timeoutMs:15000,...(type==='note'?{text:''}:type==='resolve'?{status:'RESOLVED'}:{resourceId:'',resourceRevision:'',...(type==='attribute'?{valueSource:{kind:'LITERAL',value:''}}:{})})});
  return defaults;
 };
 const library=Boolean(studio)||catalog.some(c=>c.version===1);
 const rows=library?[...libraryBlocks(catalog,Boolean(handoffContext)),...reviewRows]:[];
 const config=node&&customType(node);
 const names=()=>outputNames(studio?studio.branches.filter(b=>b.item.organizationId===studio.item.organizationId)
  .flatMap(b=>b.item.id===studio.item.id?graph.nodes:b.item.draft.graph.nodes):graph.nodes);
 function editDraft(data:FlowNode['data']){
  if(!editable||!node)return;
  emitGraph(replaceInGraph(graph,{...node,data}));setConnecting(null);
 }
 const [referenceOpen,setReferenceOpen]=useState(false);
 const nameInput=useRef<HTMLInputElement>(null);
 const added=useRef('');
 useLayoutEffect(()=>{
  if(!selected||added.current!==selected||!node)return;
  added.current='';
  focusNode(selected);
  nameInput.current?.select();
 },[selected,node]);

 function nextPosition(){
  for(let i=0;i<600;i++){
   const p={x:80+i%4*270,y:80+Math.floor(i/4)*190};
   if(!graph.nodes.some(n=>Math.abs(n.position.x-p.x)<230&&Math.abs(n.position.y-p.y)<150))return p;
  }
  return {x:80,y:80+graph.nodes.length*190};
 }
 function insertNode(type:string,label:string,data:FlowNode['data'],position?:FlowNode['position']){
  const id=crypto.randomUUID();
  const labels=new Set(graph.nodes.map(n=>n.label));
  let name=label,index=2;
  while(labels.has(name))name=label+' '+index++;
  const fresh=library&&graph.nodes.every(n=>n.type==='start'||n.type==='annotation')&&start&&graph.edges.length===0&&Object.keys(start.data).length===0;
  const source=connecting??(fresh&&start?{source:start.id,port:'next'}:null);
  const link=type!=='annotation'&&source&&graph.edges.length<300&&graph.nodes.some(n=>n.id===source.source&&ports(n).includes(source.port))
    &&!graph.edges.some(e=>e.source===source.source&&e.port===source.port)&&type!=='start';
  const edges=link?[...graph.edges,{...source,id:crypto.randomUUID(),target:id}]:graph.edges;
  if(library)added.current=id;
  setConnecting(null);
  emitGraph({...graph,nodes:[...graph.nodes,{id,type,label:name,position:position??nextPosition(),data}],edges});
  setSelected(id);if(studio)setPanel('details');
 }
 function defaultsFor(row:LibraryBlock){
  if(row.draft)return newDraft(row);
  if(row.preview)return {flowVersion:1,connectionId:'',flowId:'',screen:'',body:'',cta:''};
  if(row.id==='native-rating')return makeSurvey();
  const defaults=initialData(row.type!);
  if(row.id==='JRC-029')return blankScript();
  if(row.type==='http'||row.type==='media')defaults.target='';
  if(row.type==='condition')defaults.field='';
  if(row.type==='schedule')defaults.weekly=[];
  if(row.id==='JRC-004'){
   let group=1;while(graph.nodes.some(n=>n.data.formGroupV1==='form-'+group))group++;
   defaults.formGroupV1='form-'+group;
  }
  if(row.id==='JRC-010')Object.assign(defaults,{inputConfigVersion:3,inputType:'file',variable:'arquivo',
    text:'',maxAttempts:3,errorMessage:''});
  if(row.type==='message'||row.type==='input'||row.type==='menu')defaults.text='';
  if(row.type==='input'||row.type==='menu')defaults.variable='';
  if(row.type==='menu')defaults.options=[{value:'1',label:''},{value:'2',label:''}];
  if(row.type==='handoff'&&defaults.handoffVersion===3)defaults.routeKey='';
  return defaults;
 }
 const add=(type:string,position?:FlowNode['position'],script=false,survey=false,row?:LibraryBlock)=>{
  const definition=catalog.find(n=>n.type===type);
  if(!editable||graph.nodes.length>=150||!definition||(type==='start'&&start))return;
  if(definition.version!==undefined&&!available(definition))return;
  const defaults=row?defaultsFor(row):survey?makeSurvey():script?blankScript():initialData(type);
  insertNode(type,row?.name??(survey?'Pesquisa local':script?'Novo script':definition.label),defaults,position);
 };
 function addWhatsAppDraft(position?:FlowNode['position']){
   if(!editable||graph.nodes.length>=150||!handoffContext)return;
   insertNode('whatsapp-flow','WhatsApp Flow',{flowVersion:1,connectionId:'',flowId:'',screen:'',body:'',cta:'Abrir formulário'},position);
 }
 function insertBlock(row:LibraryBlock,position?:FlowNode['position']){
   if(!row.type||!editable||!library||graph.nodes.length>=150)return;
   if(row.draft)insertNode('unsupported',row.name,newDraft(row),position);
   else if(row.preview)addWhatsAppDraft(position);
   else add(row.type,position,row.id==='JRC-029',row.id==='native-rating',row);
 }
 const width=Math.max(1200,...graph.nodes.map(n=>n.position.x+offset.x+300));
 const height=Math.max(650,...graph.nodes.map(n=>n.position.y+offset.y+360));
 function inspect(id:string){setSelected(id);if(studio)setPanel('details')}
 const jump=(id:string)=>{focusNode(id);if(studio&&window.innerWidth<760)setPanel('')};
 const authoring=library&&node?{graph,node,editable,patch,save:emitGraph,connect,has:(t:string)=>catalog.some(c=>c.type===t&&available(c))}:null;
 const formCount=node?.type==='input'&&typeof node.data.formGroupV1==='string'?graph.nodes.filter(n=>n.type==='input'&&n.data.formGroupV1===node.data.formGroupV1).length:0;
 const child=studio&&node?childOf(studio,node):undefined;
 return <div className={'flows-builder'+(studio?' jrc-studio':'')} data-drawer={panel} data-style={studio?style:undefined} onKeyDown={e=>{if(e.key==='Escape'){setConnecting(null);if(studio)setPanel('')}}}>
  {studio&&<StudioBar s={studio} panel={panel} open={setPanel} focus={focusNode} editable={editable}
   style={style} apply={setStyle} add={type=>type==='script'?add('variable',undefined,true):add(type)} allowed={type=>graph.nodes.length<150&&catalog.some(entry=>entry.type===type)}/>}
  <aside className={'flows-palette'+(library?' jrc-shelf':'')}>
   {library?<>
    {(!referenceOpen||studio)&&<BlockLibrary rows={rows} editable={editable} hasStart={!!start} atLimit={graph.nodes.length>=150}
      insert={row=>insertBlock(row)} close={studio?()=>setPanel(''):undefined}/>}
    <div className="jrc-library-tools">
     <RouteReview graph={graph} focus={focusNode}/>
     {!studio&&<LigoPalette catalog={catalog} editable={editable&&graph.nodes.length<150} onOpenChange={setReferenceOpen}
       onAdd={type=>add(type,undefined,type==='variable')} onSurvey={()=>add('menu',undefined,false,true)} onPreview={handoffContext?()=>addWhatsAppDraft():undefined}/>}
     <small>Clique ou arraste. Para conectar, selecione uma saída e depois o destino. Os rascunhos permitem configurar e ligar saídas. A execução depende de um conector compatível.</small>
    </div>
   </>:<>
   <h3>Blocos</h3><p>Construa o caminho da conversa.</p><label>Buscar bloco<input aria-label="Buscar bloco" value={search} onChange={event=>setSearch(event.target.value)}/></label>
   {handoffContext&&normalizeBlockSearch('WhatsApp Flow Meta oficial prévia').includes(normalizeBlockSearch(search))&&<button className="wa-draft-action" type="button" onClick={()=>addWhatsAppDraft()} disabled={!editable||graph.nodes.length>=150}>WhatsApp Flow · Prévia</button>}
   {catalog.filter(item=>normalizeBlockSearch([item.label,item.category,item.type].join(' ')).includes(normalizeBlockSearch(search))).map(c=><button type="button" draggable={editable} onDragStart={event=>event.dataTransfer.setData('application/x-jrc-node',c.type)} key={c.type} disabled={!editable||graph.nodes.length>=150||(c.type==='start'&&graph.nodes.some(n=>n.type==='start'))} onClick={()=>add(c.type)} title={c.description}><span className={'flow-dot flow-dot--'+c.type}/><span>{c.label}{c.category&&<small>{c.category}</small>}</span></button>)}
   <small>Arraste os blocos. Clique em uma saída e depois no bloco de destino, ou use “Próximos passos”.</small>
   </>}
   {!studio&&<>
   <div className="bot-locate"><label>Localizar bloco<input type="search" placeholder="Nome ou ID no fluxo" value={locate} maxLength={160} onChange={e=>setLocate(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setLocate('');if(e.key==='Enter'&&matches[0]){e.preventDefault();focusNode(matches[0].id)}}}/></label>
   {term&&<div aria-live="polite">{!matches.length?'Nenhum bloco encontrado':matches.map(n=><button type="button" key={n.id} title={n.id} onClick={()=>focusNode(n.id)}>Ir para {n.label}</button>)}</div>}</div>
   </>}
  </aside>
  <section className="flows-canvas-wrap" aria-label="Canvas do flow">
   {studio&&graph.nodes.length>9&&<MiniMap graph={graph} node={selected} go={focusNode}/>}
   <div className="flows-canvas-tools"><button type="button" onClick={()=>toolbarZoom(1/1.2)} aria-label="Diminuir zoom">−</button><span>{zoom<.01?'<1':Math.round(zoom*100)}%</span><button type="button" onClick={()=>toolbarZoom(1.2)} aria-label="Aumentar zoom">+</button><button type="button" onClick={()=>fit()}>Visão geral</button><button type="button" aria-label="Centralizar seleção em 100%" onClick={centerSelection}>100%</button><button type="button" onClick={()=>focusNode(graph.nodes.find(n=>n.type==='start')?.id??'')} aria-label="Localizar início">Início</button><button type="button" disabled={!errorNodeIds.some(id=>graph.nodes.some(n=>n.id===id))} onClick={()=>focusNode(errorNodeIds.find(id=>graph.nodes.some(n=>n.id===id))??'')} aria-label="Localizar bloco com erro">Erro</button><button type="button" disabled={!editable||history.current.index===0} onClick={()=>stepHistory(-1)} aria-label="Desfazer">↶</button><button type="button" disabled={!editable||history.current.index>=history.current.items.length-1} onClick={()=>stepHistory(1)} aria-label="Refazer">↷</button><button type="button" disabled={!editable||!node||node.type==='start'||graph.nodes.length>=150} onClick={duplicate} aria-label="Duplicar bloco selecionado">Duplicar</button>{connecting&&<button type="button" onClick={()=>setConnecting(null)}>Cancelar conexão</button>}</div>
   <div ref={scrollRef} className="flows-canvas-scroll" style={{overflow:'hidden',touchAction:'none',cursor:'grab'}}
    onPointerDown={event=>{if(event.button!==0||(event.target as Element).closest('.flow-node'))return;event.preventDefault();if(studio)setPanel('');autoFrame.current=null;panning.current={x:event.clientX,y:event.clientY,origin:view.current.pan};event.currentTarget.setPointerCapture(event.pointerId);}}
    onPointerMove={event=>{const active=panning.current;if(active)updateView(view.current.zoom,{x:active.origin.x+event.clientX-active.x,y:active.origin.y+event.clientY-active.y});}}
    onPointerUp={event=>{if(panning.current){panning.current=null;event.currentTarget.releasePointerCapture(event.pointerId);}}}
    onPointerCancel={()=>{panning.current=null;}} onLostPointerCapture={()=>{panning.current=null;}}
    onDragOver={event=>{if(editable)event.preventDefault();}} onDrop={event=>{
      event.preventDefault();
      if(!editable)return;
      const rect=event.currentTarget.getBoundingClientRect();
      const coord=(v:number)=>Number.isFinite(v)?Math.max(-10000,Math.min(100000,v)):80;
      const position={x:coord((event.clientX-rect.left-pan.x)/zoom-offset.x),y:coord((event.clientY-rect.top-pan.y)/zoom-offset.y)};
      const key=event.dataTransfer.getData('application/x-jrc-block');
      if(key){
        const row=[...rows,...voiceBlocks].find(item=>item.id===key);
        if(row)insertBlock(row,position);
        return;
      }
      const type=event.dataTransfer.getData('application/x-jrc-node');
      if(library&&!catalog.some(n=>n.type===type&&available(n)))return;
      add(type,position);
    }}>
    <div style={{width:width*zoom,height:height*zoom}}>
     <div className="flows-canvas" style={{width,height,transform:'translate('+pan.x+'px, '+pan.y+'px) scale('+zoom+')',transformOrigin:'top left'}}>
      <svg width={width} height={height} className="flows-wires" aria-label="Conexões entre blocos">
       {graph.nodes.filter(n=>n.type==='annotation'&&n.data.linkedNodeId).map(a=>{
        const b=graph.nodes.find(n=>n.id===a.data.linkedNodeId);
        if(!b)return null;
        return <path key={'note-'+a.id} className="jrc-note-wire" d={'M '+(a.position.x+offset.x+110)+' '+(a.position.y+offset.y+45)+' L '+(b.position.x+offset.x+110)+' '+(b.position.y+offset.y+45)}><title>{a.label+' · '+b.label}</title></path>;
       })}
       {graph.edges.map(edge=>{
        const a=graph.nodes.find(n=>n.id===edge.source),b=graph.nodes.find(n=>n.id===edge.target);
        if(!a||!b||a.type==='redirect')return null;
        const x=a.position.x+offset.x+220,y=a.position.y+offset.y+72+Math.max(0,ports(a).indexOf(edge.port))*25,bx=b.position.x+offset.x,by=b.position.y+offset.y+45;
        return <path key={edge.id} data-review={studio&&edge.port.startsWith('review-')?'yes':undefined} data-active={studio&&(edge.source===selected||edge.target===selected)?'yes':undefined} d={'M '+x+' '+y+' C '+(x+70)+' '+y+', '+(bx-70)+' '+by+', '+bx+' '+by}><title>{a.label+' → '+b.label}</title></path>;
       })}
      </svg>
      {graph.nodes.map(n=><div key={n.id} className={'flow-node '+(selected===n.id?'flow-node--selected ':'')+(errorNodeIds.includes(n.id)?'flow-node--error ':'')+(!catalog.some(c=>c.type===n.type)?'flow-node--unsupported':'')} data-kind={String(n.data.sourceType??n.type)} style={{left:n.position.x+offset.x,top:n.position.y+offset.y,...(n.type==='annotation'?{backgroundColor:/^#[\da-f]{6}$/i.test(String(n.data.color))?String(n.data.color):'#fff3b6',color:noteInk(n.data.color)}:{})}}>
       <button type="button" className="flow-node-heading" title={n.label} aria-label={'Configurar '+n.label}
        onClick={()=>{if(connecting&&editable&&n.type!=='start'&&n.type!=='annotation'&&connecting.source!==n.id)connect(connecting.source,connecting.port,n.id);else inspect(n.id);}}
        onPointerDown={event=>{if(event.button!==0||!editable||connecting)return;drag.current={id:n.id,x:event.clientX,y:event.clientY,originX:n.position.x,originY:n.position.y,moved:false};event.currentTarget.setPointerCapture(event.pointerId);}}
        onPointerMove={event=>{const d=drag.current;if(d?.id!==n.id||!editable)return;const x=Math.min(100000,Math.max(-10000,d.originX+(event.clientX-d.x)/zoom)),y=Math.min(100000,Math.max(-10000,d.originY+(event.clientY-d.y)/zoom));if(Math.abs(event.clientX-d.x)+Math.abs(event.clientY-d.y)>3){emitGraph({...currentGraph.current,nodes:currentGraph.current.nodes.map(item=>item.id===n.id?{...item,position:{x,y}}:item)},d.moved);d.moved=true;}}}
        onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onKeyDown={event=>{if(!editable)return;if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();removeNode(n.id);return;}const delta=event.shiftKey?20:5;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();const dx=event.key==='ArrowLeft'?-delta:event.key==='ArrowRight'?delta:0,dy=event.key==='ArrowUp'?-delta:event.key==='ArrowDown'?delta:0;emitGraph({...graph,nodes:graph.nodes.map(item=>item.id===n.id?{...item,position:{x:Math.max(-10000,item.position.x+dx),y:Math.max(-10000,item.position.y+dy)}}:item)});}}}>
        <span className={'flow-dot flow-dot--'+n.type}/><strong>{n.label}</strong>
       </button>
       <small>{customTitle(n)||(n.data.scriptV1?'Script':studio&&humanType(n))||catalog.find(c=>c.type===n.type)?.label||(n.type==='whatsapp-flow'?'Prévia Meta':'Requer adaptação')}</small>
       {studio&&childOf(studio,n)&&<Link className="jrc-group" aria-label={'Abrir grupo '+n.label} to={pathTo(studio,childOf(studio,n)!)}>Abrir grupo · {childOf(studio,n)!.draft.graph.nodes.length} blocos →</Link>}
       {n.type==='annotation'&&<p className="jrc-note-content">{String(n.data.text||'Escreva uma anotação')}</p>}
       {n.type==='redirect'&&<p className="jrc-note-content">↪ {graph.nodes.find(z=>z.id===graph.edges.find(e=>e.source===n.id&&e.port==='next')?.target)?.label??'Selecionar destino'}</p>}
       <div className="flow-node-ports">{n.type!=='redirect'&&ports(n).map(port=><button type="button" key={port} disabled={!editable} aria-label={'Conectar '+n.label+' '+portName(port,n)} onClick={()=>{setSelected(n.id);if(studio)setPanel('');setConnecting({source:n.id,port});}}>{studio&&n.type==='menu'&&port.startsWith('option-')&&Array.isArray(n.data.options)?String(n.data.options.find(o=>String(o?.value)===port.slice(7))?.label??portName(port,n)):portName(port,n)}<span/></button>)}</div>
      </div>)}
     </div>
    </div>
   </div>
   <p className="flows-canvas-hint" aria-live="polite">{studio&&!connecting?graph.nodes.length+(graph.nodes.length===1?' bloco · ':' blocos · ')+graph.edges.length+(graph.edges.length===1?' conexão':' conexões')+(graph.edges.some(e=>e.port.startsWith('review-'))?' · Saídas em revisão':''):connecting?'Selecione o destino ou adicione um bloco. Esc cancela.':'Arraste o fundo para navegar. Use + e − para ajustar o zoom ou 100% para centralizar a seleção.'}</p>
  </section>
  <aside className="flows-inspector">
   {studio&&<button type="button" className="jrc-x" aria-label="Fechar detalhes" onClick={()=>setPanel('')}>×</button>}
   <h3>Configurar bloco</h3>
   {node&&<label className="jrc-block-name">Nome do bloco<input ref={nameInput} disabled={!editable} value={node.label} maxLength={160} onChange={e=>patch({label:e.target.value})}/></label>}
   {studio&&node&&<>
    {child&&<Link className="jrc-group" to={pathTo(studio,child)}>Entrar em {child.name} →</Link>}
    {node.type==='unsupported'&&!config&&<p className="jrc-warning">{humanType(node)} · Referência em revisão. Sem execução externa.</p>}
    <Neighbours graph={graph} node={node} go={jump}/>
   </>}{node?.type==='variable'&&<ScriptDesk key={node.id} node={node} names={outputNames(studio?studio.branches.filter(b=>b.item.organizationId===studio.item.organizationId).flatMap(b=>b.item.id===studio.item.id?graph.nodes:b.item.draft.graph.nodes):graph.nodes)} apply={editable?data=>patch({data}):undefined}/>}
   {node&&library&&!Object.hasOwn(node.data,'jadeConfigVersion')&&<ConfigureBlock key={node.id+'-'+node.type} graph={graph} node={node} editable={editable} rows={rows} defaults={defaultsFor}
    save={next=>{setConnecting(null);emitGraph(next)}}/>}
   {library&&node&&!Object.hasOwn(node.data,'jadeConfigVersion')&&<StudioOptions key={'more-'+node.id} node={node} graph={graph} names={names()} editable={editable} onChange={data=>patch({data})}/>}
   {node?<fieldset disabled={!editable}>
   {config==='draft'&&<BlockDraftEditor key={node.id} node={node} nodes={graph.nodes} editable={editable} names={names()} onChange={editDraft}/>}
   {config==='draft'&&<ChatbotDraftTools key={'chatbot-'+node.id} node={node} graph={graph} catalog={catalog}
    editable={editable} save={next=>{setConnecting(null);emitGraph(next)}}/>}
   {config==='draft'&&<ConnectorPanel key={'connector-'+node.id} node={node} graph={graph} catalog={catalog}
    editable={editable} save={next=>{setConnecting(null);emitGraph(next)}}/>}
   {config==='voice'&&<VoiceDraftEditor key={node.id} node={node} nodes={graph.nodes} edges={graph.edges} editable={editable} names={names()} onChange={editDraft}/>}
   {config==='review'&&<ReviewRuleEditor key={node.id} node={node} editable={editable} names={names()} onChange={editDraft}/>}
   {!config&&node.type!=='annotation'&&!Object.hasOwn(node.data,'jadeConfigVersion')&&(studio||node.type==='variable')&&<TrialFields key={'trial-'+node.id} node={node} change={data=>patch({data})}/>}
   {node.type==='whatsapp-flow'&&(handoffContext?<WhatsAppFlowEditor preferredId={preferredChannel} key={handoffContext.organizationId+':'+node.id} data={node.data} client={handoffContext.client} editable={editable} onChange={next=>patch({data:next})}/>:<p>Abra este rascunho no editor de automações da empresa.</p>)}
   {node.type==='start'&&catalog.some(item=>item.type==='start'&&item.version===1)&&<EntryEditor node={node} editable={editable} onChange={next=>patch({data:next})}/>}
   {node.type==='directory-menu'&&<DirectoryMenuEditor key={node.id} node={node} routes={boxRoutes} editable={editable} canCreateRoute={Boolean(start&&(start.data.boxRoutes===undefined||declared.success))} onChange={next=>patch({data:next})} onCreateRoute={(pt,en)=>{
    if(!start)return;let base=pt.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,55)||'department';
    if(!/^[a-z]/.test(base)||['constructor','prototype'].includes(base))base='department';let key=base,n=2;while(boxRoutes.some(r=>r.routeKey===key))key=`${base}-${n++}`;
    const route=BoxRouteSchema.parse({routeKey:key,labels:{pt,en},mode:'AGENT'}),routes=BoxRoutesSchema.parse([...boxRoutes,route]);
    emitGraph({...graph,nodes:graph.nodes.map(current=>current.id===start.id?{...current,data:{...current.data,boxRoutes:routes}}:current.id===node.id?{...current,data:{...current.data,routeKey:key}}:current)});
   }}/>}
   {node.type==='handoff'&&node.data.handoffVersion===3&&<label>Departamento deste encaminhamento<select value={String(node.data.routeKey??'')} onChange={e=>patch({data:{handoffVersion:3,routeKey:e.target.value}})}><option value="">Selecione o departamento</option>{boxRoutes.map(r=><option key={r.routeKey} value={r.routeKey}>{r.labels.pt} / {r.labels.en}</option>)}</select></label>}
   {['message','menu'].includes(node.type)&&<label>{node.type==='message'?'Mensagem':'Mensagem do menu'}<textarea rows={5} maxLength={4096} value={String(node.data.text??'')} onChange={e=>data('text',e.target.value)}/></label>}
   {!node.data.scriptV1&&['variable','menu'].includes(node.type)&&!(node.type==='menu'&&node.data.menuConfigVersion===2&&node.data.choiceStorage==='NONE')&&<label>Variável<input value={String(node.data.variable??'')} maxLength={100} onChange={e=>data('variable',e.target.value)}/></label>}
   {authoring&&<AuthoringFields key={'fields-'+node.id} {...authoring}/>}
   {node.type==='input'&&<InputEditor managedExits={!!authoring} node={node} editable={editable} allowTypedCapture={catalog.some(item=>item.type==='input'&&item.version===1)} onChange={next=>patch({data:next})}/>}
   {node.type==='input'&&node.data.captureOrigin!=='text'&&catalog.some(item=>item.type==='input'&&item.version===1)&&<div>
    {formCount>0&&<p>{formCount} de 15 perguntas neste formulário</p>}
    <button type="button" disabled={!editable||formCount>=15||graph.nodes.length>=150||graph.edges.length>=300} onClick={()=>{
      if(!editable||formCount>=15)return;
      const id=crypto.randomUUID(), updated=appendFlowQuestion(graph,node.id,id,crypto.randomUUID());
      if(!updated){setFailedQuestion(node.id);return}
      setFailedQuestion(null);added.current=id;emitGraph(updated);setSelected(id);
    }}>Adicionar pergunta</button>
    <small>A próxima pergunta será feita após uma resposta válida. Revise a variável e configure o prazo de cada pergunta.</small>
    {failedQuestion===node.id&&<p role="alert">Não foi possível inserir a pergunta. Revise as saídas e os limites do fluxo.</p>}
   </div>}
   {node.type==='switch'&&<SwitchEditor key={node.id} node={node} nodes={graph.nodes} editable={editable} onChange={next=>patch({data:next})}/>}
   {['tag','attribute','note','resolve','media','domain'].includes(node.type)&&(actionContext?<ConversationActionEditor key={node.id} node={node} editable={editable} transport={actionContext.transport} onChange={next=>patch({data:next})}/>:<p>Abra este bloco no editor de Automações para escolher a caixa e seus recursos pelo nome.</p>)}
   {node.type==='menu'&&<MenuEditor managedExits={!!authoring} node={node} edges={graph.edges} editable={editable} allowAttemptLimit={catalog.some(item=>item.type==='menu'&&item.version===1)} onChange={(nextData,edges)=>emitGraph({...graph,nodes:graph.nodes.map(current=>current.id===node.id?{...current,data:nextData}:current),edges})}/>}
   {node.type==='condition'&&<><DataReferencePicker key={node.id} nodes={graph.nodes} value={String(node.data.field??'message')} editable={editable} onChange={value=>data('field',value)}/><label>Comparação<select value={String(node.data.operator??'equals')} onChange={e=>data('operator',e.target.value)}><option value="equals">Igual a</option><option value="not_equals">Diferente de</option><option value="contains">Contém</option>
      {library&&<><option value="not_contains">Não contém</option><option value="lt">Menor que</option><option value="lte">Menor ou igual a</option>
       <option value="gt">Maior que</option><option value="gte">Maior ou igual a</option><option value="in">Está contido em</option>
       <option value="not_in">Não está contido em</option></>}
      <option value="starts_with">Começa com</option><option value="present">Está preenchido</option></select></label></>}
   {!node.data.scriptV1&&(node.type==='variable'||node.type==='condition'&&node.data.operator!=='present')&&<label>Valor<input value={String(node.data.value??'')} maxLength={4096} onChange={e=>data('value',e.target.value)}/></label>}
   {node.type==='delay'&&<label>Segundos<input type="number" min="1" max="604800" value={String(node.data.seconds??60)} onChange={e=>data('seconds',e.target.value)}/></label>}
   {node.type==='schedule'&&<ScheduleEditor data={node.data} editable={editable} onChange={next=>patch({data:next})}/>}
   {node.type==='subflow'&&(subflowContext?<SubflowEditor node={node} nodes={graph.nodes} editable={editable} {...subflowContext} onChange={next=>patch({data:next})}/>:<p>Abra este bloco no editor de Automações para selecionar uma versão publicada com o acesso desta empresa.</p>)}
   {isDataNodeType(node.type)&&<DataNodeEditor key={node.id} node={node} nodes={graph.nodes} editable={editable} onChange={next=>patch({data:next})}/>}
   {ioTypes.includes(node.type)&&node.type!=='http'&&!node.type.startsWith('ai-')&&<label>Variável de destino<input value={String(node.data.target??'')} onChange={e=>data('target',e.target.value)}/></label>}
   {ioTypes.includes(node.type)&&node.type!=='code'&&node.type!=='http'&&!node.type.startsWith('ai-')&&<label>ID da credencial<input value={String(node.data.credentialId??'')} onChange={e=>data('credentialId',e.target.value)} placeholder="UUID do cofre"/></label>}
   {node.type==='http'&&(Object.hasOwn(node.data,'jadeConfigVersion')?
     <JadeStepEditor node={node} editable={editable} onChange={next=>patch({data:next})}/>:
     httpContext?<HttpQueryEditor node={node} editable={editable} {...httpContext} onChange={next=>patch({data:next})}/>:<p>Abra este bloco no editor de Automações para escolher a credencial da empresa pelo nome.</p>)}
   {node.type==='sql'&&<label>Consulta somente leitura<textarea rows={6} value={String(node.data.query??'')} onChange={e=>data('query',e.target.value)}/></label>}
   {node.type==='code'&&<label>JavaScript isolado<textarea rows={8} value={String(node.data.code??'')} onChange={e=>data('code',e.target.value)}/></label>}
   {node.type.startsWith('ai-')&&(aiContext?<AiNodeEditor key={aiContext.organizationId+':'+node.id} node={node} editable={editable} {...aiContext} siblings={graph.nodes} onChange={next=>patch({data:next})}/>:<p>Abra este bloco no editor de Automações para selecionar uma credencial e modelo pelo nome.</p>)}
   {node.type==='unsupported'&&choices.length>0&&<label>Adaptar bloco importado
    <select value="" disabled={!editable} onChange={event=>{
      const option=choices.find(value=>value.type===event.target.value);
      if(option&&editable)emitGraph(replaceInGraph(graph,{...node,type:option.type,data:adaptImport(node,option.type,initialData(option.type)).data}));
    }}>
     <option value="">Escolha a operação e revise os parâmetros</option>
     {choices.map(option=><option key={option.type} value={option.type}>{option.label}</option>)}
    </select>
   </label>}
   {node.type==='unsupported'&&node.data.sourceType==='APIV2'&&catalog.some(item=>item.type==='http'&&item.version===1)&&<>
    <label>Método da API v2
     <select disabled={!editable} value="" onChange={event=>{
       const m=event.target.value
       if(editable&&(m==='GET'||m==='POST'||m==='PUT'||m==='PATCH'))patch(apiDraft(node.id,m))
     }}>
      <option value="">Escolha o método confirmado</option>
      {['GET','POST','PUT','PATCH'].map(m=><option key={m} value={m}>{m}</option>)}
     </select>
    </label>
    <p>Revise endereço, credencial, resposta e saídas. O Broker prepara a configuração sem disparar uma chamada.</p>
   </>}
   {node.type==='unsupported'&&node.data.sourceType==='Nps'&&catalog.some(item=>item.type==='menu'&&item.version===1)&&<>
    <p>Pesquisa do Broker com nota de 1 a 5, sem vínculo externo. Revise a variável nota e associe as saídas.</p>
    <button type="button" disabled={!editable} onClick={()=>patch({type:'menu',label:'Pesquisa local',data:makeSurvey()})}>Configurar pesquisa local de 1 a 5</button>
   </>}
   {node.type==='unsupported'&&node.data.sourceType==='Group'&&subflowContext&&<button type="button" disabled={!editable} onClick={()=>patch({type:'subflow',data:{}})}>Configurar como subfluxo versionado</button>}
   {node.type==='unsupported'&&!config&&<p role="note">{node.data.sourceType==='IMPORT_REVIEW_REQUIRED'?'Revise todos os campos, expressões, credenciais e caminhos importados. Depois remova este aviso, salve, valide e teste antes de publicar.':'Este bloco importado precisa ser substituído por um bloco JRC. O rascunho pode ser salvo; a publicação fica bloqueada até a adaptação.'}</p>}
   {node.type==='handoff'&&(handoffContext?<HandoffEditor key={handoffContext.organizationId+':'+node.id} node={node} editable={editable} client={handoffContext.client} organizationId={handoffContext.organizationId} onChange={next=>patch({data:next})}/>:<p>Configure o destino humano no editor de Automações para obter uma transferência confirmada.</p>)}
   {graph.edges.filter(edge=>edge.source===node.id&&/^review-\d+$/.test(edge.port)&&!(config&&ports(node).includes(edge.port))).map(edge=>
     <div key={edge.id}>Ligação sem opção confirmada → {graph.nodes.find(n=>n.id===edge.target)?.label}
       {(node.type!=='unsupported'||config)&&node.type!=='menu'&&<label>Associar à saída
        <select value="" disabled={!editable} onChange={event=>{
          const port=event.target.value;
          if(!editable||!ports(node).includes(port)||graph.edges.some(e=>e.source===node.id&&e.port===port))return;
          emitGraph({...graph,edges:graph.edges.map(e=>e.id===edge.id?{...e,port}:e)});
        }}>
          <option value="">Selecione a saída</option>
          {ports(node).filter(port=>!graph.edges.some(e=>e.source===node.id&&e.port===port)).map(port=><option key={port} value={port}>{portName(port,node)}</option>)}
        </select>
       </label>}
       {node.type==='menu'&&<label>Associar à opção
         <select value="" disabled={!editable} onChange={event=>emitGraph(mapMenuEdge(graph,edge.id,event.target.value))}>
           <option value="">Selecione a saída</option>
           {ports(node).filter(port=>!graph.edges.some(e=>e.source===node.id&&e.port===port))
             .map(port=><option key={port} value={port}>{portName(port,node)}</option>)}
         </select>
       </label>}
       <button type="button" disabled={!editable} onClick={()=>emitGraph({...graph,edges:graph.edges.filter(e=>e.id!==edge.id)})}>
         Remover referência
       </button>
     </div>)}
   {authoring&&<ExitFields key={'exits-'+node.id} {...authoring}/>}
   {!['annotation','redirect'].includes(node.type)&&<><h4>Próximos passos</h4>{ports(node).map(port=><label key={port}>{portName(port,node)}<select aria-label={'Destino '+portName(port,node)} value={graph.edges.find(e=>e.source===node.id&&e.port===port)?.target??''} onChange={e=>connect(node.id,port,e.target.value)}><option value="">Sem conexão</option>{graph.nodes.filter(n=>n.id!==node.id&&n.type!=='start'&&n.type!=='annotation').map(n=><option key={n.id} value={n.id}>{n.label}</option>)}</select></label>)}</>}
   {!['annotation','redirect'].includes(node.type)&&<p className="flows-help">Use {'{{message}}'} ou uma variável definida no fluxo, como {'{{nome}}'}.</p>}
   {node.type!=='start'&&<button type="button" className="flows-delete" onClick={()=>removeNode(node.id)}>Remover bloco</button>}
  </fieldset>:<p>Selecione um bloco no canvas.</p>}</aside>
 </div>;
}
