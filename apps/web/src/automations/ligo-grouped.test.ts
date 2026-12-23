import {expect,it} from 'vitest';
import {validateAutomationGraph,walkGroupedDraft} from '@jrc/contracts';
import {parseLigo} from './ligo.js';
import {buildGroupedReview,applyReviewedRoutes} from './ligo-grouped.js';

const [a,b,c,d,e]=['1','2','3','4','5'].map(s=>s.repeat(24)) as [string,string,string,string,string];
const node=(id:string,type:string,...fields:string[])=>({id,type,fields});
const sheet=(id:string,nodes:unknown[],edges:string[][])=>({bot:'Demo',nav:'Demo / Conteúdo',nodes:[node(id,'StartPoint'),...nodes],
  edges:edges.map(([x,y],i)=>[String(i).padStart(24,'0'),'Edge from '+x+' to '+y])});
const source=parseLigo(JSON.stringify([
  sheet(a,[node(b,'Group','Grupo')],[[a,b]]),
  sheet(b,[node(c,'Text','Título','Olá'),node(d,'APIV2','Agente','https://example.invalid'),node(e,'Script','Código','unsafe()')],[[b,c],[c,d],[d,e]])
]));
it('navigates the child, renders safe text and stops at the inert integration',()=>{
  const graphs=buildGroupedReview(source,[{group:b,node:d,alias:'agent-one',operation:'AGENT'}]);
  const step=walkGroupedDraft(graphs.map((g,i)=>({...g,root:source[i]!.root})),[],{}).next();
  expect(step.done).toBe(true);
  expect(step.value).toMatchObject({status:'blocked',trace:[{id:a},{id:b},{id:b},{id:c,text:'Olá'},{id:d}]});
  expect(graphs[1]?.nodes[2]?.data.n8nReview).toMatchObject({alias:'agent-one',operation:'AGENT',enabled:false});
  expect(JSON.stringify(graphs)).not.toMatch(/unsafe|example\.invalid/);
  expect(graphs.every(g=>validateAutomationGraph(g).length>0)).toBe(true);
});
it('rejects ambiguous, unsafe and misdirected assignments',()=>{
  const ref={group:b,node:d,alias:'agent-one',operation:'AGENT'} as const;
  for(const refs of [[ref,ref],[{...ref,group:a}],[{...ref,node:e}],[{...ref,alias:'https://example.invalid'}]]){
    expect(()=>buildGroupedReview(source,refs)).toThrow();
  }
});
it('never infers a menu port or copies a sensitive prompt',()=>{
  const [g]=buildGroupedReview(parseLigo(JSON.stringify([sheet(a,[node(b,'Menu','Menu','[revisar]','A','B'),node(c,'Human','Equipe')],[[a,b],[b,c]])])));
  expect(g!.nodes[1]?.data.trial).toEqual({op:'blocked'});
  expect(g!.edges[1]?.port).toMatch(/^review-/);
  expect(JSON.stringify(g)).not.toContain('[revisar]');
});
it('matches the complete set of destinations rather than source order',()=>{
  const [g]=buildGroupedReview(parseLigo(JSON.stringify([sheet(a,[node(b,'Menu','Menu','Escolha','A','B'),node(c,'Human','C'),node(d,'Human','D')],[[a,b],[b,c],[b,d]])])));
  const reviewed=applyReviewedRoutes(g!,[{id:b,kind:'menu',targets:[d,c]}]);
  expect(reviewed.edges.map(e=>e.port)).toEqual(['next','option-2','option-1']);
  expect(g!.edges[1]!.port).toMatch(/^review-/);
  for(const targets of [[c],[c,c],[c,e]]){
    expect(()=>applyReviewedRoutes(g!,[{id:b,kind:'menu',targets}])).toThrow();
  }
});
it('can stop outside business hours when the source has no default',()=>{
  const [g]=buildGroupedReview(parseLigo(JSON.stringify([sheet(a,[node(b,'Conditional','Horário'),node(c,'Human','Equipe')],[[a,b],[b,c]])])));
  const reviewed=applyReviewedRoutes(g!,[{id:b,kind:'hours',open:c}]);
  for(const hours of [true,false]){
    const trial=walkGroupedDraft([{...reviewed,root:a}],[],{hours}).next();
    expect(trial.value).toMatchObject({status:hours?'handoff':'blocked'});
  }
  expect(()=>applyReviewedRoutes(g!,[{id:b,kind:'hours',open:c,closed:d}])).toThrow();
});
