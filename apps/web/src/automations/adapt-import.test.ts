import { describe, expect, it } from 'vitest';
import { automationNodePorts, getNodeDefinition, type FlowGraph, type FlowNode } from '@jrc/contracts';
import { adaptFormQuestions, adaptImport, adaptOrderedDecision, expandAdaptedForm, suggestDraftId, suggestNativeType } from './adapt-import.js';

const imported = (sourceType: string, data: FlowNode['data'] = {}): FlowNode => ({
  id: 'a', label: 'Caso A', type: 'unsupported', position: {x: 300, y: 100},
  data: {sourceType, sourceGroup: 'old-group', trial: {op: 'blocked'}, ...data},
});
const adapt = (node: FlowNode, type = suggestNativeType(node)!, defaults: FlowNode['data'] = {}) =>
  adaptImport(node, type, defaults);
const forms = () => imported('Form', {
  reviewFixture: {kind: 'fields', fields: [
    {prompt:'Como posso ajudar, {nome}?', variable:'motivo', format:'text'},
    {prompt:'E-mail', variable:'contato', format:'email'},
    {prompt:'Documento', variable:'documento', format:'cpf'},
  ]},
});
const graph = (original: FlowNode): FlowGraph => ({
  nodes: [
    {...original, type:'input', data:adapt(original).data},
    {...original, type:'message', id:'b', data:{text:'Recebido'}},
  ],
  edges: [{source:'a', target:'b', id:'ab', port:'next'}],
});

describe('choosing a native block for an imported reference', () => {
  it('suggests functions according to the original role without converting an unrelated node', () => {
    for (const [source, type] of Object.entries({
      Text:'message', Form:'input', RdStationInput:'input', APIV2:'http',
      Script:'variable', Group:'subflow', Redirect:'redirect', Conditional:'condition',
      Image:'media', Video:'media', Human:'handoff',
    })) {
      expect(suggestNativeType(imported(source))).toBe(type);
    }
    for (const [source, id] of Object.entries({
      BotTransfer:'JRC-032', EMAIL:'JRC-020', RdStationInput:'JRC-062', RdStationSubmitLead:'JRC-063',
    })) expect(suggestDraftId(imported(source))).toBe(id);
    expect(suggestNativeType(imported('BotTransfer'))).toBeUndefined();
    expect(suggestNativeType(imported('constructor'))).toBeUndefined();
    expect(suggestDraftId(imported('__proto__'))).toBeUndefined();
    expect(suggestNativeType({...imported('Text'),type:'message'})).toBeUndefined();
  });
  it('preserves rendered text and named slots in a fresh, independent native draft', () => {
    const node = imported('Text', {
      reviewProgram:{steps:[['render','Pedido {pedido} de {nome}']]},
      n8nReview:{enabled:false}, credentialId:'do-not-copy',
    });
    const before = structuredClone(node);
    const result = adapt(node);
    expect(result.data).toEqual({text:'Pedido {{pedido}} de {{nome}}'});
    expect(node).toEqual(before);
    expect(getNodeDefinition('message',1)?.schema.safeParse(result.data).success).toBe(true);
    expect(adapt(imported('Text',{text:'{{nome}} e $$pedido$$'})).data.text).toBe('{{nome}} e {{pedido}}');
  });
  it('keeps a reviewed placeholder visible, never restores omitted content or copies secrets', () => {
    const masked = imported('Text',{text:'do-not-copy',reviewFixture:{kind:'masked',preview:'Acesse [omitido]'}});
    expect(adapt(masked).data.text).toBe('Acesse [omitido]');
    expect(adapt(masked).warnings.length).toBeGreaterThan(0);
    for (const unsafe of ['Bearer example_only', 'senha: example_only', '{{constructor}}', '{token}', 'https://example.invalid/path']) {
      const {data,warnings} = adapt(imported('Text',{text:unsafe}), 'message', {text:'Nova mensagem'});
      expect(data.text).toBe('');
      expect(warnings.length).toBeGreaterThan(0);
    }
  });
  it('keeps single captures and typed RD questions, rejecting unsafe variables', () => {
    const capture = imported('Form',{text:'Nome',trial:{op:'capture',variable:'nome'}});
    expect(adapt(capture).data).toMatchObject({inputConfigVersion:1,variable:'nome',text:'Nome'});
    const rd = imported('RdStationInput',{reviewFixture:{kind:'fields',fields:[
      {prompt:'E-mail de {nome}',variable:'contato',format:'email'},
    ]}});
    const result = adapt(rd);
    expect(result.data).toMatchObject({inputConfigVersion:2,variable:'contato',text:'E-mail de {{nome}}',inputType:'email',maxAttempts:3});
    expect(result.warnings.join(' ')).toContain('RD Station');
    expect(adaptFormQuestions(imported('Form',{reviewFixture:{kind:'fields',fields:[
      {prompt:'Nome',variable:'__proto__',format:'text'},
    ]}}))).toEqual([]);
  });
  it('converts all questions into independently editable inputs and preserves the final success destination', () => {
    const original = forms(), g = graph(original), before = structuredClone(g);
    const result = expandAdaptedForm(g, original)!;
    expect(result.nodes).toHaveLength(4);
    expect(result.edges).toHaveLength(3);
    const inputs = result.nodes.filter(n=>n.type==='input');
    expect(inputs.map(n=>n.data.variable)).toEqual(['motivo','contato','documento']);
    expect(inputs[0]?.data.text).toBe('Como posso ajudar, {{nome}}?');
    expect(inputs[2]?.data.inputType).toBe('cpf');
    expect(automationNodePorts(inputs[2]!)).toEqual(['next','exhausted']);
    expect(new Set(inputs.map(n=>n.data.formGroupV1)).size).toBe(1);
    expect(inputs[0]?.data.formGroupV1).toBeTruthy();
    inputs.forEach((n,i)=>{
      expect(getNodeDefinition('input',1)?.schema.safeParse(n.data).success).toBe(true);
      expect(result.edges.find(e=>e.source===n.id&&e.port==='next')?.target).toBe(inputs[i+1]?.id??'b');
    });
    expect(g).toEqual(before);
  });
  it('carries pending routes to the last question and refuses partial replacement on graph limits', () => {
    const original = forms(), g = graph(original);
    g.edges[0]!.port='review-4';
    const result = expandAdaptedForm(g,original)!;
    expect(result.edges.find(e=>e.port==='review-4')).toEqual({
      id:'ab',source:result.nodes.at(-1)?.id,port:'review-4',target:'b',
    });
    const full = {...g,nodes:[...g.nodes,...Array.from({length:147},(_,i)=>({...g.nodes[1]!,id:'c'+i}))]};
    expect(expandAdaptedForm(full,original)).toBeNull();
    expect(full.nodes).toHaveLength(149);
    expect(expandAdaptedForm(g,{...original,id:'b'})).toBeNull();
  });
  it('distinguishes opening hours, single predicates and alternative values without retaining destinations', () => {
    const hours = imported('Conditional',{trial:{op:'condition',field:'hours',cases:[['true','open']]}});
    expect(suggestNativeType(hours)).toBe('schedule');
    expect(adapt(hours,'schedule',{timezone:'UTC',weekly:[{day:1}]}).data).toMatchObject({timezone:'UTC',weekly:[]});
    const branch = imported('Conditional',{reviewBranches:{cases:[['valor','>','4','review-3']],otherwise:'review-4'}});
    expect(adapt(branch).data).toEqual({field:'valor',operator:'gt',value:'4'});
    const many = imported('Conditional',{reviewFixture:{kind:'decision',cases:[
      ['rota','==','azul','first-old-id'],['rota','==','verde','second-old-id'],
    ],otherwise:'fallback-old-id'}});
    expect(suggestNativeType(many)).toBe('switch');
    const switched = adapt(many).data;
    expect(switched.variable).toBe('rota');
    expect(getNodeDefinition('switch',1)?.schema.safeParse(switched).success).toBe(true);
    expect(automationNodePorts({...many,type:'switch',data:switched})).toEqual(['case-route1','case-route2','default']);
    expect(JSON.stringify(switched)).not.toContain('old-id');
    const reply = imported('Conditional',{trial:{op:'condition',field:'reply',cases:[['A','r1'],['B','r2']]}});
    expect(adapt(reply).data.variable).toBe('message');
  });
  it('does not collapse multiple predicates or scripts into only the first instruction', () => {
    const mixed = imported('Conditional',{reviewFixture:{kind:'decision',cases:[
      ['a','==','x','first'],['b','!=','y','second'],
    ],otherwise:'other'}});
    const {data,warnings} = adapt(mixed);
    expect(data.field).toBe('');
    expect(warnings.length).toBeGreaterThan(0);
    const script = imported('Script',{reviewProgram:{steps:[['set','x','a'],['set','y','b']]}});
    expect(adapt(script).data.scriptV1).toBeUndefined();
    expect(adapt(script).warnings.length).toBeGreaterThan(0);
    const simple = imported('Script',{reviewProgram:{steps:[['set','x','a']]}});
    expect(adapt(simple).data).toEqual({variable:'x',scriptV1:{op:'set',variable:'x',value:'a'}});
  });
  it('keeps the priority of a reviewed decision, replacing local IDs with separate output ports', () => {
    const fixture = {kind:'decision',cases:[
      ['a','==','x','private-first'],['b','!=','y','private-second'],['a','==','z','private-first'],
    ],otherwise:'private-second'};
    const node=imported('Conditional',{reviewFixture:fixture});
    const before=structuredClone(node);
    expect(adaptOrderedDecision(node)).toEqual({
      sourceType:'Conditional',trial:{op:'blocked'},reviewBranches:{cases:[
        ['a','==','x','regra-1'],['b','!=','y','regra-2'],['a','==','z','regra-3'],
      ],otherwise:'senao'},
    });
    expect(node).toEqual(before);
    for (const invalid of [{...fixture,otherwise:''},{...fixture,cases:[['a','==','x','id'],['b','!=','{token}','other']]},
      {...fixture,cases:[['owner.password','==','value','id']]},{...fixture,cases:[['a','==','x']]}]){
      expect(adaptOrderedDecision(imported('Conditional',{reviewFixture:invalid}))).toBeUndefined();
    }
    expect(adaptOrderedDecision(imported('APIV2',{reviewFixture:fixture}))).toBeUndefined();
    expect(adaptOrderedDecision(imported('Conditional',{reviewFixture:fixture,n8nReview:{enabled:false}}))).toBeUndefined();
    expect(adaptOrderedDecision(imported('Conditional',{trial:{op:'condition',field:'hours',cases:[]}}))).toBeUndefined();
  });
  it('prepares blank destinations and leaves external assignments and samples behind', () => {
    for (const source of ['Group','Redirect','Human','APIV2','Image','Video']) {
      const node = imported(source,{
        automationId:'origin',credentialId:'origin',channelId:'origin',agency:'origin',routeKey:'origin',
        url:'https://example.invalid',requestProfile:'origin',bodyJson:'origin',trial:{op:'handoff',offline:['origin','origin']},
      });
      const defaults = source==='Human'?{handoffVersion:3,routeKey:'first-team'}:{};
      const {data,warnings} = adapt(node,suggestNativeType(node)!,defaults);
      expect(JSON.stringify(data)).not.toMatch(/origin|first-team|old-group|example.invalid/);
      expect(warnings.length).toBeGreaterThan(0);
      if(source==='Human')expect(data.routeKey).toBe('');
      if(source==='APIV2')expect(data).toMatchObject({url:'',credentialId:'',retryAttempts:0});
    }
  });
});
