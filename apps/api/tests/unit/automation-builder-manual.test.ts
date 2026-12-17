import {describe, expect, it} from 'vitest';
import {appendFlowQuestion,getNodeDefinition, parseInputCapture, validateAutomationGraph, type FlowGraph, type FlowNode, type InputCaptureType} from '@jrc/contracts';
import {executeAutomation} from '../../src/modules/automations/engine.js';
import {convertAutomationArtifact} from '../../src/modules/automation-integrations/importer.js';
import type {RuntimeState} from '../../src/modules/automations/types.js';

const node=(id:string,type:string,data:FlowNode['data']={}):FlowNode=>({id,type,label:id,data,position:{x:80,y:80}});
const edge=(source:string,target:string,port='next')=>({id:source+'-'+port,source,target,port});
const graph=(middle:FlowNode[],edges:FlowGraph['edges']):FlowGraph=>({
  nodes:[node('start','start'),...middle,node('end','end')],edges:[edge('start',middle[0]!.id),...edges],
});
function run(g:FlowGraph,text='Oi',previous?:RuntimeState,seconds=0,eventType:'MESSAGE'|'TIMER'='MESSAGE'){
  const now=new Date(1720000000000+seconds*1000),waitId=previous?.waiting?.waitId;
  return executeAutomation({automationId:'synthetic',version:1,runtimeStateVersion:2,graph:g},
    {text,now,eventType,...(waitId?{inputWait:{waitId,admittedAt:now.getTime()}}:{})},
    async()=>{throw Error('sem integração')},previous);
}

describe('Criador de chatbot · comportamento documentado',()=>{
  it('reabre anotação e direcionador sem executar o texto da nota e permite referência entre notas',async()=>{
    const g=graph([node('go','redirect'),node('hello','message',{text:'Olá'}),
      node('a','annotation',{color:'#DDECFF',text:'Descrição interna',linkedNodeId:'hello'}),
      node('b','annotation',{color:'#FFF7BF',text:'Outra nota',linkedNodeId:'a'})],[edge('go','hello'),edge('hello','end')]);
    const json=JSON.stringify({format:'jrc-broker-flows/1',flow:{name:'Sintético',graph:g}});
    const {report,graph:copy}=convertAutomationArtifact('AUTO',json);
    expect(report.summary).toMatchObject({exact:6,total:6,manualReviewRequired:false});
    expect(validateAutomationGraph(copy)).toEqual([]);
    expect(copy.nodes.find(n=>n.id==='a')?.data).toMatchObject({text:'Descrição interna',linkedNodeId:'hello'});
    const result=await run(copy);
    expect(result.effects.map(e=>e.payload.text)).toEqual(['Olá']);
    expect(result.trace.map(e=>e.nodeId)).not.toContain('a');
    expect(result.trace.map(e=>e.nodeId)).toContain('go');
  });
  it('impede entrada, saída executável e referência órfã de anotação, ciclo e direcionador sem destino',()=>{
    const a=node('a','annotation',{color:'#DDECFF',text:'Nota',linkedNodeId:'missing'});
    const bad=validateAutomationGraph(graph([a],[edge('a','end')])).map(i=>i.code);
    expect(bad).toEqual(expect.arrayContaining(['ANNOTATION_INBOUND','INVALID_PORT','ANNOTATION_LINK']));
    expect(validateAutomationGraph(graph([node('g','redirect')],[])).some(i=>i.code==='MISSING_CONNECTION')).toBe(true);
    expect(validateAutomationGraph(graph([node('g','redirect')],[edge('g','g')])).some(i=>/CYCLE/.test(i.code))).toBe(true);
  });
  it('valida e percorre a trigésima opção numérica, com porta estável e texto escolhido',async()=>{
    const options=Array.from({length:30},(_,i)=>({value:String(i+1),label:'Item '+(i+1)}));
    const m=node('m','menu',{menuConfigVersion:2,maxAttempts:2,errorMessage:'Tente de novo',text:'Selecione',choiceStorage:'LABEL',variable:'escolha',options});
    const g=graph([m],[...options.map(o=>edge('m','end','option-'+o.value)),edge('m','end','exhausted')]);
    expect(validateAutomationGraph(g)).toEqual([]);
    const start=await run(g);
    expect(start.effects[0]!.payload.text).toContain('30 - Item 30');
    const done=await run(g,'30',start.state,1);
    expect(done.state.variables.escolha).toBe('Item 30');
    options.push({value:'31',label:'Excesso'});
    expect(getNodeDefinition('menu',1)!.schema.safeParse(m.data).success).toBe(false);
  });
  it('responde durante a pausa sem reiniciar o relógio e conclui só no vencimento',async()=>{
    const g=graph([node('t','delay',{seconds:8,timerMessagesV1:{enter:'Início',waiting:'Em andamento',finish:'Fim'}})],[edge('t','end')]);
    expect(validateAutomationGraph(g)).toEqual([]);
    const a=await run(g),b=await run(g,'Quase?',a.state,4);
    expect(a.effects.map(e=>e.payload.text)).toEqual(['Início']);
    expect(b.effects.map(e=>e.payload.text)).toEqual(['Em andamento']);
    expect(b.state.waiting?.wakeAt).toBe(a.state.waiting?.wakeAt);
    expect((await run(g,'',b.state,7,'TIMER')).effects).toEqual([]);
    const c=await run(g,'',b.state,8,'TIMER');
    expect(c.effects.map(e=>e.payload.text)).toEqual(['Fim']);
    expect(c.status).toBe('COMPLETED');
    expect(getNodeDefinition('delay',1)!.schema.safeParse({seconds:1,timerMessagesV1:{enter:'x'.repeat(1001)}}).success).toBe(false);
  });
  it.each([
    ['date-br','29.02.2024','29/02/2024','29/02/2023'],
    ['date-br','20-11-2026','20/11/2026','31/04/2026'],
    ['phone-br','(11) 1234-5678','1112345678','1234567'],
    ['phone-br','+55 (11) 12345-6789','5511123456789','123456789012'],
    ['digits','00041','00041','1,25'],
    ['url','exemplo.com.br/teste','exemplo.com.br/teste','javascript:alert(1)'],
    ['plate-br','ABC-1D23','ABC-1D23','ABC-X123'],
  ])('pergunta %s rejeita, tenta de novo e salva o dado sem consulta externa',async(t,raw,expected,bad)=>{
    const type=t as InputCaptureType;
    expect(parseInputCapture(type,bad)).toEqual({valid:false});
    const q=node('q','input',{inputConfigVersion:2,variable:'resposta',inputType:type,text:'Informe',errorMessage:'Inválido',maxAttempts:2,timeoutSeconds:90});
    const g=graph([q],[edge('q','end'),edge('q','end','exhausted'),edge('q','end','timeout')]);
    expect(validateAutomationGraph(g)).toEqual([]);
    const begin=await run(g),retry=await run(g,bad,begin.state,2);
    expect(retry.state.waiting?.deadlineAt).toBe(begin.state.waiting?.deadlineAt);
    expect(retry.state.variables.resposta).toBeUndefined();
    expect((await run(g,raw,retry.state,4)).state.variables.resposta).toBe(expected);
  });
  it.each([
    ['lt','1','2',true],['lte','2','2',true],['gt','10','2',true],['gte','1,5','1.25',true],
    ['lt','x','2',false],['gte','','0',false],['not_contains','azul','verde',true],
    ['in','azul','azul, verde',true],['not_in','azul','verde, rosa',true],['in','a','azul',false],
  ])('interpreta a comparação %s para %s e %s',async(operator,text,value,ok)=>{
    const g=graph([node('c','condition',{operator,field:'message',value}),node('ok','message',{text:'sim'})],
      [edge('c','ok','yes'),edge('c','end','no'),edge('ok','end')]);
    expect(validateAutomationGraph(g)).toEqual([]);
    expect((await run(g,text)).effects.map(e=>e.payload.text)).toEqual(ok?['sim']:[]);
  });

  it('permite 15 perguntas no formulário, mantém a continuação e valida o JSON com excesso',()=>{
    let form=graph([node('q','input',{formGroupV1:'form-1',variable:'nome',inputConfigVersion:1,text:'Nome'})],[edge('q','end')]);
    for(let index=2;index<=15;index++){
      form=appendFlowQuestion(form,'q','q'+index,'eq'+index)!;
      expect(validateAutomationGraph(form)).toEqual([]);
    }
    expect(form.edges.find(e=>e.source==='q2'&&e.port==='next')?.target).toBe('end');
    expect(appendFlowQuestion(form,'q','extra','extra')).toBeNull();
    form.nodes.push({...form.nodes[1]!,id:'extra'});
    expect(validateAutomationGraph(form).some(i=>i.code==='FORM_LIMIT')).toBe(true);
  });
});
