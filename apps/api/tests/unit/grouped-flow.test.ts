import {it,expect} from 'vitest';
import {executeAutomation} from '../../src/modules/automations/engine.js';
import {forwardContactConfig,previewGroupedDraft,GroupedInputSchema} from '../../src/modules/automations/grouped-flow.js';
import type {DefinitionRow} from '../../src/modules/automations/repository.js';
import type {PublishedAutomation} from '../../src/modules/automations/types.js';

const id='0c478e25-02f5-4230-97ae-996525abbe74';
const nodes=[
 ['start',{op:'next'}],['Script',{op:'set',variable:'destino',value:'sales'}],
 ['Script',{op:'context',variable:'packet'}],['APIV2',{op:'post',service:'A',variable:'packet'}],
 ['Human',{op:'handoff'}]
] as const;
const row={id,organizationId:'tenant',draftRevision:2,lifecycleStatus:'DRAFT',draftGraph:{
 nodes:nodes.map(([type,trial],i)=>({id:'n'+i,type:i?'unsupported':'start',label:type,position:{x:0,y:i},
 data:{trial,sourceType:type}})),
 edges:nodes.slice(1).map((_,i)=>({id:'e'+i,source:'n'+i,target:'n'+(i+1),port:'next'}))
}} as unknown as DefinitionRow;
const input={diagrams:[{id,revision:2}],answers:[],hours:true,outcome:'ok'} as const;
it('executes typed translations and constants in the regular runtime without reinterpreting values',async()=>{
 const graph={nodes:[{id:'s',type:'start',data:{}},{id:'v',type:'variable',data:{variable:'rating',scriptV1:{op:'translate',values:['Good','Bad'],variable:'rating'}}},
 {id:'t',type:'variable',data:{variable:'destino',scriptV1:{op:'set',variable:'destino',value:'sales'}}},
 {id:'j',type:'variable',data:{variable:'packet',scriptV1:{op:'context',variable:'packet'}}},{id:'end',type:'end',data:{}}],
 edges:['s','v','t','j'].map((source,i)=>({source,target:['v','t','j','end'][i],port:'next'}))};
 const flow={automationId:id,version:1,runtimeStateVersion:2,graph} as unknown as PublishedAutomation;
 const result=await executeAutomation(flow,{eventType:'MESSAGE',text:'2',now:new Date()},async()=>flow,
 {automationId:id,version:1,runtimeStateVersion:2,variables:{contact:'fixture'},stack:[],nodeId:'s',steps:0});
 expect(result.state.variables).toMatchObject({rating:'Bad',destino:'sales',packet:JSON.stringify({destination:'sales',contact:'fixture'})});
});
it('dispatches one scoped HTTP v2 effect to the in-memory receiver and stops on uncertainty',async()=>{
 for(const outcome of ['ok','error','timeout','unknown'] as const){
  const result=await previewGroupedDraft('tenant',id,GroupedInputSchema.parse({...input,outcome}),[row]);
  expect(result.status).toBe(outcome==='ok'?'handoff':outcome);
  expect(result.requests).toEqual([{nodeId:'n3',service:'A',outcome}]);
  expect(result.trace.length).toBe(outcome==='ok'?5:4);
 }
});
it('rejects client destinations, additional groups, stale drafts and wrong tenants',async()=>{
 expect(GroupedInputSchema.safeParse({...input,url:'https://example.invalid'}).success).toBe(false);
 const args=GroupedInputSchema.parse(input);
 for(const invalid of [{...row,organizationId:'other'},{...row,draftRevision:3},{...row,lifecycleStatus:'ARCHIVED' as const}])
  await expect(previewGroupedDraft('tenant',id,args,[invalid])).rejects.toThrow();
 await expect(previewGroupedDraft('tenant',id,args,[row,row])).rejects.toThrow();
});

it('generates a native POST for the worker with revision pinning and no retry',async()=>{
 const config=forwardContactConfig({url:'https://partner.example.test/forward',credentialId:id,credentialRevision:4});
 const graph={nodes:[{id:'s',type:'start',data:{}},{id:'api',type:'http',data:config}],
  edges:[{source:'s',target:'api',port:'next'}]};
 const flow={automationId:id,version:1,runtimeStateVersion:2,graph} as unknown as PublishedAutomation;
 const r=await executeAutomation(flow,{eventType:'MESSAGE',text:'test',now:new Date()},async()=>flow);
 expect(r.status).toBe('WAITING');
 expect(r.effects).toMatchObject([{kind:'IO_HTTP',payload:{method:'POST',requestProfile:'FORWARD_CONTACT',credentialRevision:4,retryAttempts:0}}]);
});
it('requires the outgoing connection to use the success port on a native POST',async()=>{
 const changed=structuredClone(row);
 const api=changed.draftGraph.nodes[3]!;
 api.type='http';
 api.data={...forwardContactConfig({url:'https://partner.example.test/forward',credentialId:id,credentialRevision:4}),forwardService:'B',contextVariable:'packet'};
 changed.draftGraph.edges[3]!.port='success';
 const result=await previewGroupedDraft('tenant',id,GroupedInputSchema.parse(input),[changed]);
 expect(result.requests).toMatchObject([{service:'B',outcome:'ok'}]);
 expect(result.status).toBe('handoff');
 api.data.bodyJson='{}';
 expect((await previewGroupedDraft('tenant',id,GroupedInputSchema.parse(input),[changed])).status).toBe('blocked');
});

it('permits an explicit start only in the verified saved family, without wiring a disconnected segment',async()=>{
 const separate=structuredClone(row);
 separate.draftGraph.edges.shift();
 const base=GroupedInputSchema.parse(input);
 expect((await previewGroupedDraft('tenant',id,base,[separate])).status).toBe('blocked');
 const args=GroupedInputSchema.parse({...input,start:{diagramId:id,nodeId:'n1'}});
 const result=await previewGroupedDraft('tenant',id,args,[separate]);
 expect(result.trace.map(t=>t.id)).toEqual(['n1','n2','n3','n4']);
 expect(result.status).toBe('handoff');
 for(const start of [{diagramId:id,nodeId:'absent'},{diagramId:'9fc1e95e-8dea-4a0c-8549-4739364f76d5',nodeId:'n1'}]){
  await expect(previewGroupedDraft('tenant',id,GroupedInputSchema.parse({...input,start}),[separate])).rejects.toThrow();
 }
 expect(separate.draftGraph.edges).toHaveLength(3);
});

it('handles saved shortcuts before a menu, weekly windows and idle boundaries on the server',async()=>{
 const copy=structuredClone(row);
 const source=copy.draftGraph.nodes[0]!;
 source.data={trial:{op:'menu'},options:[{label:'Continue'}],behaviorV1:{
  triggers:[{words:['Go'],to:['n0','n1']},{words:['Help'],message:'How can we help?'}],
  expire:12,idle:[{minute:4,message:'Hello?'}],week:[{day:2,open:540,close:600}]
 }};
 copy.draftGraph.edges[0]!.port='option-1';
 const run=(args:object)=>previewGroupedDraft('tenant',id,GroupedInputSchema.parse({...input,...args}),[copy]);
 const reply=await run({answers:['mistake','Help','Go']});
 expect(reply.status).toBe('handoff');
 expect(reply.requests).toHaveLength(1);
 expect(reply.trace.some(t=>t.text==='How can we help?')).toBe(true);
 expect((await run({idleMinutes:3})).trace).toHaveLength(1);
 expect((await run({idleMinutes:4})).trace.at(-1)?.text).toBe('Hello?');
 expect((await run({idleMinutes:12})).status).toBe('expired');
 expect((await run({idleMinutes:12,answers:['1']})).status).toBe('handoff');
 source.data.trial={op:'condition',field:'hours',cases:[['true','option-1']],fallback:['n0','n4']};
 for(const [day,minute,count] of [[2,539,0],[2,540,1],[2,599,1],[2,600,0],[6,560,0]]){
  expect((await run({localTime:{day,minute}})).requests).toHaveLength(count!);
 }
 expect(GroupedInputSchema.safeParse({...input,localTime:{day:1,minute:1440}}).success).toBe(false);
});


it('requires the configured agent check before falling back to the saved questionnaire',async()=>{
 const copy=structuredClone(row);
 const graph=copy.draftGraph;
 const handoff=graph.nodes[4]!;
 handoff.data.trial={op:'handoff',checkOnline:true,offline:['n0','questions']};
 const fields=[
  {prompt:'Nome',variable:'nome',format:'text'},
  {prompt:'E-mail',variable:'email',format:'email',invalid:['n0','survey']},
  {prompt:'Telefone',variable:'telefone',format:'phone',invalid:['n0','survey']}
 ];
 graph.nodes.push({...handoff,id:'questions',label:'Formulário',data:{trial:{op:'form',fields}}},
  {...handoff,id:'survey',label:'Pesquisa',data:{trial:{op:'end'}}});
 graph.edges.push({...graph.edges[0]!,id:'exit',source:'questions',target:'survey'});
 const run=(answers:string[],agentsOnline=false,outcome='ok')=>previewGroupedDraft('tenant',id,GroupedInputSchema.parse({...input,agentsOnline,answers,outcome}),[copy]);
 expect((await run([],true)).status).toBe('handoff');
 expect((await run([],false,'unknown')).status).toBe('unknown');
 expect((await run([])).trace.at(-1)?.text).toBe('Nome');
 const retry=await run(['Teste','bad']);
 expect(retry).toMatchObject({status:'waiting',attempts:1,vars:{nome:'Teste'}});
 expect(retry.vars.email).toBeUndefined();
 for(const answers of [['Teste','bad','bad','bad'],['Teste','lab@example.test','x','x','x']]){
  const result=await run(answers);
  expect(result.status).toBe('end');
  expect(result.trace.at(-1)?.id).toBe('survey');
  expect(result.vars.telefone).toBeUndefined();
 }
 const ok=await run(['Teste','lab@example.test','(11) 00000-0000']);
 expect(ok.vars).toMatchObject({nome:'Teste',email:'lab@example.test',telefone:'(11) 00000-0000'});
 expect(ok.requests).toHaveLength(1);
 handoff.data.trial={op:'handoff',checkOnline:false,offline:['n0','questions']};
 expect((await run([])).status).toBe('handoff');
 handoff.data.trial={op:'handoff',checkOnline:true,offline:['foreign','questions']};
 expect((await run([])).status).toBe('blocked');
});
it('distinguishes an empty start from a group with detached nodes and will not infer an edge',async()=>{
 const copy=structuredClone(row);
 const graph=copy.draftGraph;
 graph.edges=[];
 graph.nodes[0]!.data.trial={op:'blocked'};
 const run=()=>previewGroupedDraft('tenant',id,GroupedInputSchema.parse(input),[copy]);
 expect(await run()).toMatchObject({status:'blocked',diagnostic:'detached',requests:[]});
 graph.nodes.splice(1);
 expect(await run()).toMatchObject({status:'blocked',diagnostic:'empty'});
});
it('validates an isolated contact field before applying the next rule',async()=>{
 const copy=structuredClone(row);
 const first=copy.draftGraph.nodes[0]!;
 first.data.trial={op:'capture',variable:'email',format:'email'};
 const run=(answers:string[])=>previewGroupedDraft('tenant',id,GroupedInputSchema.parse({...input,answers}),[copy]);
 expect((await run(['bad','bad','bad'])).status).toBe('invalid');
 expect((await run(['bad','lab@example.test'])).status).toBe('handoff');
});

it('renders typed templates once in the runtime and grouped preview and fails closed on missing input',async()=>{
 const {FlowScriptSchema,runFlowScript}=await import('@jrc/contracts');
 const rule={op:'template',variable:'greeting',template:'Olá {{nome}} · {{message}}',transform:'upper'} as const;
 expect(FlowScriptSchema.safeParse(rule).success).toBe(true);
 for(const template of ['{{constructor}}','{{a.b}}','{{fn()}}','{{a}', '{{__proto__}}','{{ x }}','{{a}}'.repeat(33)]){
  expect(FlowScriptSchema.safeParse({...rule,template}).success).toBe(false);
 }
 expect(runFlowScript(rule,'ok','','',()=>undefined)).toBeUndefined();
 expect(runFlowScript(rule,'ok','','',()=> 'x'.repeat(4100))).toBeUndefined();
 const graph={nodes:[{id:'s',type:'start',label:'Start',data:{trial:{op:'next'}}},
 {id:'a',type:'variable',label:'A',data:{variable:'nome',scriptV1:{op:'set',variable:'nome',value:'{{outra}}'}}},
 {id:'b',type:'variable',label:'B',data:{variable:'greeting',scriptV1:rule}},{id:'end',type:'end',label:'Fim',data:{trial:{op:'end'}}}],
 edges:['s','a','b'].map((source,i)=>({source,target:['a','b','end'][i],port:'next'}))};
 const flow={automationId:id,version:1,runtimeStateVersion:2,graph} as unknown as PublishedAutomation;
 const result=await executeAutomation(flow,{eventType:'MESSAGE',text:'oi',now:new Date()},async()=>flow);
 expect(result.state.variables.greeting).toBe('OLÁ {{OUTRA}} · OI');
 graph.nodes[0]!.data={trial:{op:'capture',variable:'resposta'}} as never;
 const preview=await previewGroupedDraft('tenant',id,GroupedInputSchema.parse({...input,answers:['oi']}),[{...row,draftGraph:graph} as unknown as DefinitionRow]);
 expect(preview.vars.greeting).toBe('OLÁ {{OUTRA}} · OI');
});
