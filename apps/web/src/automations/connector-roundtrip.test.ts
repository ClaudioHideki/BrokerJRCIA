import {expect,it,vi} from 'vitest';
import {automationNodePorts,validateAutomationGraph,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {connectorExample,planConnector} from './connector-contract.js';
import {getDraftDefinition,readBlockDraft} from './block-draft.js';
import {references} from './ligo-palette.js';
import {prepareConnectorHttp} from './connector-http.js';

// Only the tests load the engine and effect renderer. Network transport, credential
// lookup and audit are replaced with local functions and never reach the outbox.
const enginePath='../../../api/src/modules/automations/engine.ts';
const dispatcherPath='../../../api/src/modules/automations/http-effect.ts';
const id='00000000-0000-4000-8000-000000000001';
const org='00000000-0000-4000-8000-000000000002';
const origin='https://example.invalid';
const now=new Date('2030-01-01T00:00:00Z');
const node=(id:string,type:string,data:FlowNode['data']={}):FlowNode=>({id,type,label:id,position:{x:0,y:0},data});
const edge=(source:string,port:string,target:string)=>({id:source+'-'+port,source,port,target});
const noSubflows=async()=>{throw Error('NO_SUBFLOW')};
const response={data:{status:false},count:0};
const reads=references.map(([key])=>key)
  .filter(key=>getDraftDefinition(key)&&planConnector(connectorExample(key))?.mode==='read');

async function prepare(blockId:string,mapped=true){
  const data=connectorExample(blockId),draft=readBlockDraft(data)!;
  if(blockId==='JRC-046'){
    draft.values.ticket='{{numero}}';
    draft.groups.inputs=[{id:'field',values:{key:'referencia',value:'ID {{numero}}'}}];
  }
  if(mapped)draft.groups.outputs=[
    {id:'flag',values:{path:'data.status',target:'estado'}},
    {id:'count',values:{path:'count',target:'quantidade'}},
  ];
  const plan=planConnector(data)!;
  expect(plan.errors).toEqual([]);
  const original:FlowGraph={
    nodes:[
      node('start','start'),node('number','variable',{variable:'numero',value:'{{message}}'}),
      node('request','unsupported',data),node('accepted','message',{text:'Sucesso'}),node('end','end'),
    ],
    edges:[edge('start','next','number'),edge('number','next','request'),
      edge('request','success','accepted'),edge('accepted','next','end')],
  };
  const graph=prepareConnectorHttp(original,'request',plan).next!;
  const request=graph.nodes.find(n=>n.id==='request')!;
  expect(request.data).toMatchObject({url:'',credentialId:'',retryAttempts:0});
  Object.assign(request.data,{url:origin+'/consulta',credentialId:id,credentialRevision:1});
  for(const port of automationNodePorts(request)){
    if(!graph.edges.some(e=>e.source===request.id&&e.port===port)){
      expect(['client_error','server_error','timeout']).toContain(port);
      graph.edges.push(edge(request.id,port,'end'));
    }
  }
  expect(validateAutomationGraph(graph)).toEqual([]);
  const {executeAutomation}=await import(/* @vite-ignore */ enginePath);
  const root={automationId:'local-test',version:1,runtimeStateVersion:2,graph};
  const text='LAB "consulta"';
  const pending=await executeAutomation(root,{eventType:'MESSAGE',text,now},noSubflows);
  expect(pending.status).toBe('WAITING');
  expect(pending.effects).toHaveLength(1);
  expect(pending.effects[0]).toMatchObject({kind:'IO_HTTP',nodeId:'request'});
  const resume=(payload:unknown)=>executeAutomation(root,{eventType:'RESUME',text:'',now,payload},
    noSubflows,structuredClone(pending.state));
  return {pending,resume,text,plan};
}

function verifyResult(result:{status:string;state:{variables:Record<string,unknown>};effects:unknown[]},ok:boolean){
  expect(result.status).toBe('COMPLETED');
  if(ok){
    expect(result.state.variables).toMatchObject({resultado:response,estado:false,quantidade:0});
    expect(result.effects).toMatchObject([{nodeId:'accepted',kind:'SEND_TEXT',payload:{text:'Sucesso'}}]);
  }else{
    expect(result.effects).toEqual([]);
    expect(result.state.variables).not.toHaveProperty('resultado');
    expect(result.state.variables).not.toHaveProperty('estado');
    expect(result.state.variables).not.toHaveProperty('quantidade');
  }
}

it('runs the full local HTTP dispatch with rendered parameters, response mappings and error routing',async()=>{
  const {createAutomationHttpEffectDispatcher}=await import(/* @vite-ignore */ dispatcherPath);
  const {pending,resume,text,plan}=await prepare('JRC-046');
  const cases=[
    {status:200,outcome:'success',body:JSON.stringify(response),ok:true},
    {status:404,outcome:'client_error',body:JSON.stringify(response),ok:false},
    {status:503,outcome:'server_error',body:JSON.stringify(response),ok:false},
    {status:200,outcome:'success',body:'{',ok:false},
    {status:200,outcome:'success',body:'{"data":{"status":true}}',ok:false},
  ];
  for(const {status,outcome,body,ok} of cases){
    const request=vi.fn().mockResolvedValue({status,outcome,body,headers:{},bytes:body.length});
    const resolveCredential=vi.fn().mockResolvedValue({type:'BEARER',secret:{token:'synthetic'},
      revision:1,metadata:{allowedOrigins:[origin]}});
    const dispatch=createAutomationHttpEffectDispatcher({request,resolveCredential,audit:vi.fn().mockResolvedValue(undefined)});
    const sent=await dispatch.dispatch({id:'local',organizationId:org,payload:pending.effects[0].payload});
    expect(sent.kind).toBe('SENT');
    expect(resolveCredential).toHaveBeenCalledWith(org,id);
    expect(request).toHaveBeenCalledTimes(1);
    const http=request.mock.calls[0]![0];
    expect(http).toMatchObject({method:'POST',url:origin+'/consulta',retryAttempts:0,redirectLimit:0});
    expect(JSON.parse(http.body)).toEqual({...plan.body,inputs:{ticket:text},extra:{referencia:'ID '+text}});
    verifyResult(await resume(sent.resumePayload),ok);
  }
});

it('continues only after a complete response for every read operation',async()=>{
  expect(reads).toHaveLength(28);
  for(const id of reads){
    const {resume}=await prepare(id);
    const body=JSON.stringify(response);
    verifyResult(await resume({outcome:'success',output:{body}}),true);
    for(const malformed of ['{"data":{"status":true}}','{','null']){
      verifyResult(await resume({outcome:'success',output:{body:malformed}}),false);
    }
    for(const outcome of ['client_error','server_error','timeout','unknown']){
      verifyResult(await resume({outcome,output:{body}}),false);
    }
  }
});

it('does not retry a POST or simulate success if the transport does not confirm the outcome',async()=>{
  const {createAutomationHttpEffectDispatcher}=await import(/* @vite-ignore */ dispatcherPath);
  const {pending}=await prepare('JRC-046');
  const request=vi.fn().mockRejectedValue(new Error('test transport closed'));
  const resolveCredential=vi.fn().mockResolvedValue({type:'BEARER',secret:{token:'synthetic'},
    revision:1,metadata:{allowedOrigins:[origin]}});
  const dispatch=createAutomationHttpEffectDispatcher({request,resolveCredential,audit:vi.fn().mockResolvedValue(undefined)});
  const result=await dispatch.dispatch({id:'local',organizationId:org,payload:pending.effects[0].payload});
  expect(result.kind).toBe('UNKNOWN');
  expect(result).not.toHaveProperty('resumePayload');
  expect(request).toHaveBeenCalledTimes(1);
});

it('accepts only objects without mappings and preserves the prior result on failure for each read',async()=>{
  for(const id of reads){
    const {resume,pending}=await prepare(id,false);
    pending.state.variables.resultado={before:true};
    for(const valid of [{},response,{nested:{values:[true,0]},unknown:null}]){
      const result=await resume({outcome:'success',output:{body:JSON.stringify(valid)}});
      expect(result.state.variables.resultado).toEqual(valid);
      expect(result.effects).toMatchObject([{nodeId:'accepted'}]);
    }
    const invalid=[
      ...['{','null','[]','42','"text"','false'].map(body=>({outcome:'success',output:{body}})),
      ...['client_error','server_error','timeout','unknown'].map(outcome=>({outcome,output:{body:'{}'}})),
    ];
    for(const payload of invalid){
      const result=await resume(payload);
      expect(result.status).toBe('COMPLETED');
      expect(result.state.variables.resultado).toEqual({before:true});
      expect(result.effects).toEqual([]);
    }
  }
});
