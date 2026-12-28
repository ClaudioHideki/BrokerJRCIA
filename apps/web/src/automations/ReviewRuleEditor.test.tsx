// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {readGroupedRule,runReview,walkGroupedDraft,type FlowNode} from '@jrc/contracts';
import {blankReviewRule,ReviewRuleEditor,reviewPorts,reviewPortLabel} from './ReviewRuleEditor.js';
import {newStep,operations,stepError,type Operation,type Step} from './ReviewRuleEditorFields.js';

afterEach(cleanup);
const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const button=(name:string)=>screen.getByRole('button',{name});
const click=(name:string)=>fireEvent.click(button(name));
function open(data:FlowNode['data'],editable=true) {
 const node:FlowNode={id:'x',type:'unsupported',position:{x:0,y:0},label:'Revisão',data};
 const onChange=vi.fn();
 const {rerender}=render(<ReviewRuleEditor node={node} names={['pedido','canal']} editable={editable} onChange={onChange}/>);
 return {onChange,reopen:(next:FlowNode['data'])=>rerender(<ReviewRuleEditor node={{...node,data:next}} names={[]} editable={editable} onChange={onChange}/>)};
}
const apply='Aplicar alterações';
const program=(...steps:unknown[])=>({sourceType:'Script',trial:{op:'blocked'},reviewProgram:{steps}});
const branches=(...cases:unknown[])=>({sourceType:'Conditional',trial:{op:'blocked'},reviewBranches:{cases,otherwise:'fallback'}});

it('configura um programa vazio por campos, testa a saída e reabre o bloco salvo',()=>{
 const empty=blankReviewRule('program');
 expect(reviewPorts(empty)).toEqual(['next']);
 expect(reviewPorts({})).toEqual([]);
 expect(readGroupedRule(empty)).toBeUndefined();
 const {onChange,reopen}=open(empty);
 expect(button(apply)).toBeDisabled();
 change('Salvar em 1','cliente');
 change('Valor 1','Exemplo');
 click('Adicionar etapa');
 change('Operação 2','copy');
 change('Salvar em 2','saida');
 change('Variável de origem 2','pedido');
 click(apply);
 const next=onChange.mock.calls[0]![0];
 expect(next).toEqual(program(['set','cliente','Exemplo'],['copy','saida','pedido']));
 const result=runReview(next.reviewProgram,{pedido:'LAB'},{event:'LAB',contact:'LAB',hours:true,stamp:'20260101000000'});
 expect(result?.vars).toMatchObject({cliente:'Exemplo',saida:'LAB'});
 reopen(next);
 expect(screen.getByLabelText('Salvar em 2')).toHaveValue('saida');
 change('Valor 1','Alterado');
 click('Descartar alterações');
 expect(screen.getByLabelText('Valor 1')).toHaveValue('Exemplo');
 expect(onChange).toHaveBeenCalledTimes(1);
});
it('preserva a fonte importada e recusa modelos malformados e entradas inválidas',()=>{
 const data={...program(['render','Pedido {pedido}']),sourceType:'Text',sourceGroup:'g',text:'original'};
 const {onChange}=open(data);
 expect(screen.queryByRole('button',{name:'Adicionar etapa'})).toBeNull();
 change('Texto 1','Pedido {{pedido}}');
 expect(button(apply)).toBeDisabled();
 change('Texto 1','Olá {pedido}');
 click(apply);
 expect(onChange).toHaveBeenCalledWith({...data,reviewProgram:{steps:[['render','Olá {pedido}']]}});
 expect(data.reviewProgram.steps).toEqual([['render','Pedido {pedido}']]);
});
it('bloqueia regras mistas, nomes reservados, saídas duplicadas e edição por leitor',()=>{
 const data=program(['set','origem','a'],['copy','destino','canal']);
 const {onChange,reopen}=open(data);
 change('Salvar em 1','constructor');
 expect(button(apply)).toBeDisabled();
 change('Salvar em 1','destino');
 expect(button(apply)).toBeDisabled();
 change('Salvar em 1','nome');
 change('Valor 1','https://example.invalid');
 expect(button(apply)).toBeDisabled();
 reopen({...data,scriptV1:{op:'set',variable:'nome',value:'a'}});
 expect(screen.getByRole('alert')).toHaveTextContent('incompatível');
 expect(screen.queryByRole('button',{name:apply})).toBeNull();
 expect(onChange).not.toHaveBeenCalled();
 cleanup();
 open(data,false);
 expect(screen.getByLabelText('Salvar em 1')).toBeDisabled();
 expect(button(apply)).toBeDisabled();
});
it('ordena e remove etapas, mantendo o mapeamento de filas configurável',()=>{
 const data=program(['queue','destino','area',[['AJUDA','suporte']]],['set','nome','teste']);
 const {onChange}=open(data);
 click('Adicionar fila');
 change('Área da fila 2 na etapa 1','VENDAS');
 change('Destino da fila 2 na etapa 1','comercial');
 click('Subir etapa 2');
 click('Remover etapa 1');
 click(apply);
 expect(onChange).toHaveBeenCalledWith(program(['queue','destino','area',[['AJUDA','suporte'],['VENDAS','comercial']]]));
 expect(data.reviewProgram.steps).toHaveLength(2);
});
it('mantém portas importadas compartilhadas e separa somente a saída escolhida',()=>{
 const data=branches(['canal','==','a','review-1'],['canal','==','b','review-1']);
 expect(reviewPorts(data)).toEqual(['review-1','fallback']);
 expect(reviewPortLabel(data,'review-1')).toBe('Condições 1 e 2');
 const {onChange}=open(data);
 click('Separar saída da condição 2');
 click('Subir condição 2');
 click(apply);
 const next=onChange.mock.calls[0]![0];
 const [newPort,existing,otherwise]=reviewPorts(next);
 expect(existing).toBe('review-1');
 expect(otherwise).toBe('fallback');
 expect(newPort).toMatch(/^regra-[a-z0-9-]{1,44}$/);
 expect(next.reviewBranches.cases).toEqual([['canal','==','b',newPort],['canal','==','a','review-1']]);
 expect(data.reviewBranches.cases[1]).toEqual(['canal','==','b','review-1']);
});
it('cria decisões ordenadas, testa um limite numérico e preserva a saída padrão',()=>{
 const data=blankReviewRule('branches');
 const [first,fallback]=reviewPorts(data);
 expect(first).toBeTruthy();
 expect(fallback).toBe('senao');
 const {onChange}=open(data);
 change('Variável 1','itens');
 change('Comparação 1','>');
 change('Valor da condição 1','abc');
 expect(button(apply)).toBeDisabled();
 change('Valor da condição 1','2');
 click('Adicionar condição');
 change('Variável 2','canal');
 change('Comparação 2','contains');
 change('Valor da condição 2','abc');
 click(apply);
 const next=onChange.mock.calls[0]![0];
 const ports=reviewPorts(next);
 expect(ports).toHaveLength(3);
 expect(ports[0]).toBe(first);
 expect(ports[2]).toBe(fallback);
 const sheet={root:'init',nodes:[{id:'init',label:'',data:program(['set','itens','3'])},{id:'rule',label:'',data:next},
  ...ports.map(id=>({id,label:'',data:{trial:{op:'end'}}}))],
  edges:[{source:'init',port:'next',target:'rule'},...ports.map(port=>({source:'rule',port,target:port}))]};
 expect(walkGroupedDraft([sheet],[]).next().value).toMatchObject({status:'end',trace:[{},{},{id:first}]});
});
it('não oferece rotas de uma regra incompatível',()=>{
 expect(reviewPorts({...blankReviewRule('branches'),forwardService:'A'})).toEqual([]);
 expect(reviewPorts(branches(['ok','==','x','bad route']))).toEqual([]);
 expect(reviewPorts({...program(['set','x','1']),trial:{op:'next'}})).toEqual([]);
 expect(reviewPorts({...program(['set','x','1']),reviewFixture:{kind:'omit'}})).toEqual([]);
 expect(reviewPorts({...program(['set','x','1']),n8nReview:{enabled:false}})).toEqual([]);
});
it('cobre os campos das 28 operações do contrato sem introduzir parâmetros da migração',()=>{
 const all=Object.keys(operations) as Operation[];
 expect(all).toHaveLength(28);
 for(const op of all){
  const inputs=operations[op].fields.map(({kind,options},i)=>{
   if(kind==='list')return Object.keys(options!)[0]!;
   if(kind==='queues')return [['LAB','fila']] as [string,string][];
   if(kind==='model')return '{nome}';
   return 'campo'+i;
  });
  const step:Step=[op,...inputs];
  expect(newStep(op).length,op).toBe(step.length);
  expect(stepError([step]),op).toBeUndefined();
  expect(readGroupedRule(program(step))?.op,op).toBe('review');
 }
});
