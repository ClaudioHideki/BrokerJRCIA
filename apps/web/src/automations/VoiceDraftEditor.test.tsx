// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {AutomationGraphV1Schema,validateAutomationGraph,type FlowNode} from '@jrc/contracts';
import {references} from './ligo-palette.js';
import {blankVoice,keyLabel,voiceName,voicePorts,VoiceDraftEditor} from './VoiceDraftEditor.js';

type Data=FlowNode['data'];
const voice=(id:string, values:Record<string,string>={},nodeId='a'):FlowNode=>({
 id:nodeId,type:'unsupported',label:'URA',position:{x:10,y:10},
 data:{...blankVoice(id),voiceV1:{id,values,keys:[]}},
});
function mount(initial:FlowNode,options:{editable?:boolean;nodes?:FlowNode[];names?:string[]}={}){
 let latest=initial;
 const change=vi.fn((data:Data)=>{latest={...latest,data}});
 function Harness(){
  const [node,save]=useState(initial);
  return <VoiceDraftEditor node={node} names={options.names??[]} nodes={options.nodes??[]}
   editable={options.editable??true} onChange={data=>{change(data);save({...node,data})}}/>;
 }
 return {...render(<Harness/>),change,current:()=>latest};
}
const fill=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const button=(name:string)=>screen.getByRole('button',{name});
const click=(name:string)=>fireEvent.click(button(name));
const body=(node:FlowNode)=>node.data.voiceV1 as {values:Record<string,string>;keys:{id:string;digit:string;label:string}[]};

it('opens every catalog voice block empty and reopens all its editable fields without enabling execution',()=>{
 const rows=references.filter(([,area])=>area==='URA');
 expect(rows).toHaveLength(60);
 for(const [id,,,title] of rows){
  const source=voice(id);
  expect(voiceName(source.data)).toBe(title);
  expect(source.data).toEqual({sourceType:'VoiceDraft',trial:{op:'blocked'},voiceV1:{id,values:{},keys:[]}});
  const view=mount(source);
  const inputs=()=>[...view.container.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>('[data-voice-field]')];
  expect(inputs().length,id).toBeGreaterThan(0);
  const expected:Record<string,string>={};
  for(const el of inputs()){
   const key=el.dataset.voiceField!;
   expect(el.value,id+' '+key).toBe('');
   const value=el instanceof HTMLSelectElement?el.options[1]!.value:
    el.type==='number'?'2':el.type==='time'?(key==='end'?'18:00':'09:00'):
    key==='timezone'?'UTC':key==='days'?'Segunda-feira':key==='path'?'/consulta':'exemplo';
   fireEvent.change(el,{target:{value}});
   expected[key]=value;
  }
  const edited=structuredClone(view.current());
  expect(body(edited).values,id).toEqual(expected);
  expect(body(source).values).toEqual({});
  expect(edited.data.trial).toEqual({op:'blocked'});
  expect(AutomationGraphV1Schema.safeParse({nodes:[edited],edges:[]}).success).toBe(true);
  expect(validateAutomationGraph({nodes:[edited],edges:[]}).some(issue=>issue.code==='UNKNOWN_NODE_TYPE')).toBe(true);
  view.unmount();
  const reopened=mount(edited);
  for(const el of reopened.container.querySelectorAll<HTMLInputElement>('[data-voice-field]')){
   expect(el.value,id).toBe(expected[el.dataset.voiceField!]);
   fireEvent.change(el,{target:{value:''}});
  }
  expect(Object.values(body(reopened.current()).values).every(v=>v===''),id).toBe(true);
  reopened.unmount();
 }
});

it('inserts named variables at the selection and uses bare names for variable fields',()=>{
 const view=mount(voice('JRC-110',{speech:'Olá mundo'}),{names:['nome','resultado','nome','__proto__','token','bad name']});
 const select=screen.getByLabelText('Inserir variável');
 expect(select).toBeDisabled();
 expect([...select.querySelectorAll('option')].map(el=>el.value)).toEqual(['','nome','resultado']);
 const speech=screen.getByLabelText('Texto falado') as HTMLTextAreaElement;
 fireEvent.focus(speech);
 speech.setSelectionRange(4,9);
 fill('Inserir variável','nome');
 expect(speech).toHaveValue('Olá {{nome}}');
 fireEvent.focus(screen.getByLabelText('Salvar resultado em'));
 fill('Inserir variável','resultado');
 expect(body(view.current()).values.variable).toBe('resultado');
 fireEvent.focus(screen.getByLabelText('Tentativas'));
 expect(select).toBeDisabled();
});

it('offers reusable audio names from this diagram only and keeps independent manual entry',()=>{
 const view=mount(voice('JRC-109'),{nodes:[
  voice('JRC-083',{audio:'Saudação'},'b'),voice('JRC-111',{audio:'Saudação'},'c'),
  voice('JRC-083',{audio:'{{dinamico}}'},'d'),voice('JRC-083',{audio:'senha: exemplo'},'e'),
  {...voice('JRC-083',{audio:'Indevido'},'f'),type:'message'},
 ]});
 const select=screen.getByLabelText('Reutilizar áudio do diagrama');
 expect([...select.querySelectorAll('option')].map(el=>el.value)).toEqual(['','Saudação']);
 fill('Reutilizar áudio do diagrama','Saudação');
 expect(body(view.current()).values.audio).toBe('Saudação');
 fill('Nome do áudio','Nova referência');
 expect(body(view.current()).values.audio).toBe('Nova referência');
 expect(select).toHaveValue('');
});

it('preserves DTMF output IDs on edits, rejects duplicate digits and keeps all twelve keys available',()=>{
 const view=mount(voice('JRC-109'));
 const digits='0123456789*#';
 for(let i=0;i<digits.length;i++){
  click('Adicionar tecla');
  fill('Tecla '+(i+1),digits[i]!);
 }
 expect(button('Adicionar tecla')).toBeDisabled();
 const initial=voicePorts(view.current().data);
 expect(initial).toHaveLength(14);
 expect(within(screen.getByLabelText('Tecla 2')).getByRole('option',{name:'0'})).toBeDisabled();
 fill('Tecla 2','0');
 expect(body(view.current()).keys[1]?.digit).toBe('1');
 fill('Descrição 1','Voltar');
 expect(keyLabel(view.current().data,initial[0]!)).toBe('Tecla 0 · Voltar');
 click('Remover tecla 2');
 fill('Tecla 1','1');
 const revised=voicePorts(view.current().data);
 expect(revised).toEqual(initial.filter((_,i)=>i!==1));
 expect(keyLabel(view.current().data,initial[0]!)).toBe('Tecla 1 · Voltar');
});

it('preserves free-form legacy schedules until the operator chooses days, and checks time and zone',()=>{
 const view=mount(voice('JRC-088',{days:'seg a sex',timezone:'ZonaInexistente',start:'10:00',end:'10:00'}));
 const monday=screen.getByLabelText('Segunda-feira');
 expect(monday).toBeDisabled();
 expect(screen.getByLabelText('Dias da semana')).toHaveValue('seg a sex');
 expect(screen.getByLabelText('Fuso horário')).toHaveAttribute('aria-invalid','true');
 expect(screen.getByLabelText('Hora final')).toHaveAttribute('aria-invalid','true');
 fill('Fuso horário','America/Sao_Paulo');
 fill('Hora final','17:00');
 fill('Dias da semana','');
 fireEvent.click(monday);
 fireEvent.click(screen.getByLabelText('Quarta-feira'));
 expect(body(view.current()).values.days).toBe('Segunda-feira, Quarta-feira');
 expect(screen.getByLabelText('Hora final')).not.toHaveAttribute('aria-invalid','true');
 expect(voicePorts(view.current().data)).toEqual(['open','closed']);
});

it('retains unknown legacy values and warns without silently losing a selection',()=>{
 const view=mount(voice('JRC-100',{method:'CUSTOM',otherLegacy:'preservar'}));
 expect(screen.getByLabelText('Método')).toHaveValue('CUSTOM');
 expect(screen.getByLabelText('Método')).toHaveAttribute('aria-invalid','true');
 fill('Método','GET');
 expect(body(view.current()).values).toMatchObject({method:'GET',otherLegacy:'preservar'});
 for(const unsafe of ['https://example.invalid/path','//example.invalid/a','/../consulta','/x?token=lab']){
  fill('Caminho relativo',unsafe);
  expect(body(view.current()).values.path).toBeUndefined();
 }
 fill('Caminho relativo','/consulta/{{pedido}}');
 expect(body(view.current()).values.path).toBe('/consulta/{{pedido}}');
});
it('retains the original cost-center continuation and makes rejection independently routable',()=>{
 expect(voicePorts(voice('JRC-096').data)).toEqual(['next','error']);
});
it('configures a single safe response path and waiting prompt without storing a sample response',()=>{
 const view=mount(voice('JRC-100'));
 fill('Campo da resposta JSON','constructor.name');
 expect(view.change).not.toHaveBeenCalled();
 fill('Campo da resposta JSON','pedido.status');
 fill('Mensagem de espera','Só um instante');
 expect(body(view.current()).values).toEqual({responsePath:'pedido.status',waitSpeech:'Só um instante'});
});
it('allows separate redial references within a queue without changing a legacy draft until edited',()=>{
 const view=mount(voice('JRC-098',{queue:'teste',seconds:'4',attempts:'2'}));
 expect(view.change).not.toHaveBeenCalled();
 fill('Identificador ou variável','chave');
 expect(body(view.current()).values).toEqual({queue:'teste',seconds:'4',attempts:'2',reference:'chave'});
});
it('refuses invalid numbers, unsafe output names, and credential-like content without changing the draft',()=>{
 const view=mount(voice('JRC-110'));
 for(const value of ['-1','0','1.5'])fill('Tempo em segundos',value);
 for(const value of ['constructor','{{nome}}','x.__proto__','token'])fill('Salvar resultado em',value);
 for(const value of ['{"password":"test"}','senha: exemplo','Bearer teste'])fill('Texto falado',value);
 expect(view.change).not.toHaveBeenCalled();
 expect(screen.getByRole('alert')).toBeVisible();
 fill('Salvar resultado em','nome');
 expect(body(view.current()).values.variable).toBe('nome');
 click('Adicionar tecla');
 fill('Descrição 1','authorization: exemplo');
 expect(body(view.current()).keys[0]?.label).toBe('');
 expect(screen.getByRole('alert')).toBeVisible();
});

it('preserves a blocked trial, respects read-only mode and rejects mismatched source or active data',()=>{
 const readOnly=mount(voice('JRC-109'),{editable:false});
 expect(screen.getByLabelText('Nome do áudio')).toBeDisabled();
 expect(button('Adicionar tecla')).toBeDisabled();
 fill('Nome do áudio','Nome');
 expect(readOnly.change).not.toHaveBeenCalled();
 readOnly.unmount();
 for(const patch of [{sourceType:'Imported'},{trial:{op:'next'}},{n8nReview:{enabled:true}}]){
  const original=voice('JRC-109');
  const view=mount({...original,data:{...original.data,...patch}});
  expect(voicePorts(view.current().data)).toEqual([]);
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.queryByRole('button',{name:'Adicionar tecla'})).toBeNull();
  view.unmount();
 }
});
