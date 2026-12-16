import {expect,it} from 'vitest';
import {simulate,type Sheet} from './trial.js';

const sheet:Sheet={root:'a',nodes:[
 {id:'a',label:'Início',data:{trial:{op:'next'}}},
 {id:'b',label:'Escolha',data:{trial:{op:'menu'},options:[{label:'Sim'},{label:'Não'}]}},
 {id:'c',label:'Fila',data:{trial:{op:'set',variable:'destino',value:'vendas'}}},
 {id:'d',label:'Contexto',data:{trial:{op:'context',variable:'payload'}}},
 {id:'e',label:'Pedido',data:{trial:{op:'post',variable:'payload',service:'A'}}},
 {id:'f',label:'Equipe',data:{trial:{op:'handoff'}}},
 {id:'g',label:'Nota',data:{trial:{op:'translate',variable:'nota',values:['Boa','Ruim']}}},
],edges:[['a','b'],['b','g','option-2'],['b','c','option-1'],['c','d'],['d','e'],['e','f'],['g','f']].map(([source,target,port])=>({source:source!,target:target!,port:port||'next'}))};
it('waits, binds by port and isolates each run',()=>{
 expect(simulate([sheet],[]).choices).toEqual(['Sim','Não']);
 expect(simulate([sheet],['1']).status).toBe('handoff');
 expect(simulate([sheet],['Não']).vars).toEqual({nota:'Ruim'});
 expect(simulate([sheet],['0','0','0']).status).toBe('invalid');
});
it('blocks missing context, failed requests and uncertain delivery',()=>{
 for(const outcome of ['error','timeout','unknown'] as const)
  expect(simulate([sheet],['1'],{outcome}).status).toBe(outcome);
 expect(simulate([sheet],[],{start:['a','e']}).status).toBe('blocked');
 expect(simulate([sheet],['1']).vars.payload).toEqual(JSON.stringify({destination:'vendas',contact:'LAB'}));
});
it('rejects ambiguous trees, duplicate ports and missing rules',()=>{
 expect(simulate([sheet,sheet],[]).status).toBe('blocked');
 expect(simulate([{...sheet,edges:[...sheet.edges,sheet.edges[1]!]}],['2']).status).toBe('blocked');
 expect(simulate([{...sheet,nodes:[{id:'a',label:'?',data:{}}]}],[]).status).toBe('blocked');
});
it('qualifies groups, follows named escapes and limits loops',()=>{
 const root:Sheet={root:'r',nodes:[{id:'r',label:'Hora',data:{trial:{op:'condition',field:'hours',cases:[],fallback:['r','a']}}},
 {id:'a',label:'Grupo',data:{trial:{op:'group'}}}],edges:[]};
 expect(simulate([root,sheet],['1']).status).toBe('handoff');
 expect(simulate([root],[]).status).toBe('blocked');
 expect(simulate([{...sheet,edges:[{source:'a',target:'a',port:'next'}]}],[]).status).toBe('limit');
});
