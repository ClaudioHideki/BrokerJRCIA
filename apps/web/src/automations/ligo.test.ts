import { describe, it, expect } from 'vitest';
import { validateAutomationGraph, AutomationGraphV1Schema } from '@jrc/contracts';
import { parseLigo, buildLigoDraft } from './ligo.js';

const a='1'.repeat(24), b='2'.repeat(24), c='3'.repeat(24);
const fixture = () => [{
  bot:'Demo', nav:'', nodes:[
    {id:a,type:'StartPoint',fields:[],xy:'translate(0px, 0px)'},
    {id:b,type:'Text',fields:['Título','Boas vindas'],xy:'translate(300px, 0px)'},
    {id:c,type:'Script',fields:['Interno','private-source'],xy:'translate(600px, 0px)'}
  ],edges:[[a,`Edge from ${a} to ${b}`,''],[b,`Edge from ${b} to ${c}`,'']]
}];
describe('Ligo R2',()=>{
  it('preserves topology but excludes scripts and gates publication',()=>{
    const [diagram]=parseLigo(JSON.stringify(fixture()));
    const graph=buildLigoDraft(diagram!,true);
    expect(AutomationGraphV1Schema.safeParse(graph).success).toBe(true);
    expect(graph.edges).toHaveLength(2);
    expect(graph.nodes[1]?.data.text).toBe('Boas vindas');
    expect(JSON.stringify(graph)).not.toContain('private-source');
    expect(validateAutomationGraph(graph).some(x=>x.code==='UNKNOWN_NODE_TYPE')).toBe(true);
    expect(JSON.stringify(buildLigoDraft(diagram!,false))).not.toContain('Boas vindas');
  });
  it('rejects duplicate nodes, broken links and oversized files',()=>{
    for(const id of [a,'4'.repeat(24)]){
      const f=fixture(); f[0]!.nodes[1]!.id=id;
      expect(()=>parseLigo(JSON.stringify(f))).toThrow();
    }
    expect(()=>parseLigo(' '.repeat(2000001)+'[]')).toThrow();
  });
  it('never infers menu choices from connection order',()=>{
    const f=fixture(); Object.assign(f[0]!.nodes[1]!,{type:'Menu',fields:['Menu','Escolha','Um','Dois']});
    const graph=buildLigoDraft(parseLigo(JSON.stringify(f))[0]!,true);
    expect(graph.nodes[1]?.type).toBe('menu');
    expect(graph.edges[1]?.port).not.toMatch(/^option-/);
    expect(validateAutomationGraph(graph).some(x=>x.code==='INVALID_PORT')).toBe(true);
  });
});

it('maps an explicit choice without overwriting an occupied port',async()=>{
  const {mapMenuEdge}=await import('./ligo.js');
  const f=fixture();
  Object.assign(f[0]!.nodes[1]!,{type:'Menu',fields:['Menu','Escolha','Um','Dois']});
  const graph=buildLigoDraft(parseLigo(JSON.stringify(f))[0]!,true);
  const mapped=mapMenuEdge(graph,b,'option-2');
  expect(mapped.edges[1]?.port).toBe('option-2');
  expect(mapMenuEdge(graph,b,'option-3')).toBe(graph);
  const extra={...mapped,edges:[...mapped.edges,{...graph.edges[1]!,id:c}]};
  expect(mapMenuEdge(extra,c,'option-2')).toBe(extra);
});

import * as review from './ligo.js'
it('distinguishes ambiguous, missing, invalid and escape cases in local condition review',()=>{
 const rule={variavel:'x',operador:'>',valor:'1',id_destino:a}
 expect(review.decideLigo).toBeTypeOf('function')
 expect(review.decideLigo([rule],{x:'2'})).toEqual({status:'matched',to:a})
 expect(review.decideLigo([rule,rule],{x:'2'}).status).toBe('ambiguous')
 expect(review.decideLigo([rule],{x:'1'}).status).toBe('review_escape')
 expect(review.decideLigo([rule],{}).status).toBe('missing')
 expect(review.decideLigo([rule],{x:''}).status).toBe('invalid')
 expect(review.decideLigo([{...rule,id_destino:null}],{x:'2'}).status).toBe('unresolved')
})
it('validates condition references against local edges without executing inventory scripts',()=>{
 const map=fixture();map[0]!.nodes[1]!.type='Conditional'
 const diagrams=parseLigo(JSON.stringify(map))
 const rule={variavel:'x',operador:'==',valor:'ok',ordem:1,id_destino:c}
 const inventory=[{bot:'Demo',tipo:'Conditional',diagrama:0,id:b,quantidade:1,comparacoes:[rule]}]
 expect(review.readConditions(JSON.stringify(inventory),diagrams)[0]?.routes).toEqual([rule])
 rule.id_destino=a
 expect(()=>review.readConditions(JSON.stringify(inventory),diagrams)).toThrow()
})

it('reviews channel restrictions, overlapping keywords and timers without dispatching',()=>{
 const maps=parseLigo(JSON.stringify(fixture()))
 const action={regra:'Ao receber a(s) palavra(s)\nMenu\nMENU\nExecutar ação\nBloco\n'+b,restricoes:[],valores:[]}
 const input=[action,{...action,restricoes:[true,false]},{regra:'Tempo de inatividade\nExecutar ação',restricoes:[false,false],valores:['00:05:00','private']}]
 expect(review.readRules).toBeTypeOf('function')
 const rules=review.readRules(JSON.stringify(input),maps)
 expect(rules[2]?.seconds).toBe(300)
 expect(JSON.stringify(rules)).not.toContain('private')
 expect(review.reviewKeyword(rules,' menu ')).toEqual('restricted')
 expect(review.reviewKeyword([rules[0]!,rules[0]!],'menu')).toEqual('ambiguous')
 expect(review.reviewKeyword([rules[0]!],'menu')).toEqual('matched')
 expect(review.reviewKeyword(rules,'x')).toEqual('none')
})

it('requires explicit local escape and a fresh Broker literal, preserving other edges',()=>{
 const map=fixture(),d='4'.repeat(24)
 map[0]!.nodes[1]!.type='Conditional'
 map[0]!.nodes.push({id:d,type:'Text',fields:[],xy:'translate(1px, 1px)'})
 map[0]!.edges.push([c,'Edge from '+b+' to '+d,''])
 const graph=buildLigoDraft(parseLigo(JSON.stringify(map))[0]!,false)
 const route={variavel:'old',operador:'==',valor:'private-source',id_destino:c}
 const condition={id:b,group:a,routes:[route]}
 const choice={condition,escape:d,field:'answer',value:'sim'}
 const result=review.applyChoice(graph,choice)
 expect(result.nodes[1]).toMatchObject({id:b,type:'condition',data:{field:'answer',operator:'equals',value:'sim'}})
 expect(result.edges.map(e=>e.port)).toEqual(['next','yes','no'])
 expect(JSON.stringify(result)).not.toContain('private-source')
 expect(graph.nodes[1]?.type).toBe('unsupported')
 for(const other of [{escape:c},{escape:a},{field:'constructor'},{value:'{{token}}'},{condition:{...condition,group:d}},{condition:{...condition,routes:[route,route]}},{condition:{...condition,routes:[{...route,operador:'contém'}]}}])expect(()=>review.applyChoice(graph,{...choice,...other})).toThrow()
 expect(()=>review.applyChoice({...graph,edges:[...graph.edges,{id:'x',source:b,target:a,port:'review-4'}]},choice)).toThrow()
})

it('matches R2 keywords without accents or case while preserving collisions and exact comparisons',()=>{
 const maps=parseLigo(JSON.stringify(fixture()))
 const action=(word:string)=>({regra:'Ao receber a(s) palavra(s)\n'+word+'\nExecutar ação\nBloco\n'+b,restricoes:[],valores:[]})
 const rules=review.readRules(JSON.stringify([action('ATENÇÃO'),action('atencao')]),maps)
 expect(review.reviewKeyword([rules[0]!],' atencao ')).toBe('matched')
 expect(review.reviewKeyword(rules,'Atenc\u0327a\u0303o')).toBe('ambiguous')
 expect(review.reviewKeyword(rules,'atenção!')).toBe('none')
 expect(review.decideLigo([{variavel:'x',operador:'==',valor:'atenção',id_destino:b}],{x:'atencao'}).status).toBe('review_escape')
})

import {readApiInventory,adaptApiMethods} from './ligo.js'
it('imports only the HTTP method, rejects ambiguous matches and preserves unconfirmed edges',()=>{
 const raw=fixture();raw[0]!.nodes[1]!.type='APIV2'
 const maps=parseLigo(JSON.stringify(raw))
 const row={id:b,tipo:'APIV2',metodo:'POST',url:'https://private.test',payload:'sensitive'}
 for(const bad of [[],[row,row],[{...row,id:c}],[{...row,metodo:'OTHER'}]])expect(()=>readApiInventory(JSON.stringify(bad),maps)).toThrow()
 const draft=adaptApiMethods(buildLigoDraft(maps[0]!,false),readApiInventory(JSON.stringify([row]),maps))
 expect(draft.nodes[1]).toMatchObject({type:'http',data:{method:'POST',url:'',bodyJson:'{}'}})
 expect(draft.edges[1]!.port).toMatch(/^review-/)
 expect(JSON.stringify(draft)).not.toMatch(/sensitive|private.test/)
 expect(validateAutomationGraph(draft).length).toBeGreaterThan(0)
})

import {reviewTopology,makeSurvey,prepareMenuRoute} from './ligo.js'
it('traces branches and cycles and keeps other entries separate',()=>{
 const raw=fixture()
 raw[0]!.nodes[1]!.type='Nps'
 raw[0]!.edges[1]=[b,'Edge from '+b+' to '+a,'']
 const d=parseLigo(JSON.stringify(raw))[0]!
 const review=reviewTopology(d)
 expect(review.unreached).toEqual([c])
 expect(review.routes.get(b)).toEqual([a,b])
 expect(review.cycles).toEqual([a,b])
 const graph=buildLigoDraft(d,false)
 expect(graph.nodes[1]!.data.sourceType).toBe('Nps')
 expect(makeSurvey().maxAttempts).toBe(3)
})
it('builds an independent menu rehearsal with no IO or automatic port inference',()=>{
 const raw=fixture()
 raw[0]!.nodes[1]={id:b,type:'Menu',fields:['Demo','Escolha','Pedidos','Suporte'],xy:''}
 const graph=prepareMenuRoute(parseLigo(JSON.stringify(raw))[0]!.nodes[1]!)
 expect(validateAutomationGraph(graph)).toEqual([])
 expect(graph.nodes.map(n=>n.type)).toEqual(['start','menu','message','message','message','message','end'])
 expect(JSON.stringify(graph)).not.toContain('private-source')
 expect(()=>prepareMenuRoute({...parseLigo(JSON.stringify(raw))[0]!.nodes[1]!,fields:['','hi','{{unsafe}}','ok']})).toThrow()
})
it('maps only configured menu escape and timeout ports once',async()=>{
 const {mapMenuEdge}=await import('./ligo.js')
 const graph=buildLigoDraft(parseLigo(JSON.stringify(fixture()))[0]!,false)
 graph.nodes[1]={...graph.nodes[1]!,type:'menu',data:makeSurvey()}
 for(const port of ['timeout','exhausted']){
  const next=mapMenuEdge(graph,b,port)
  expect(next.edges[1]!.port).toBe(port)
  next.edges.push({...graph.edges[1]!,id:'other'})
  expect(mapMenuEdge(next,'other',port)).toBe(next)
 }
 expect(mapMenuEdge(graph,b,'next')).toBe(graph)
 delete graph.nodes[1]!.data.timeoutSeconds
 expect(mapMenuEdge(graph,b,'timeout')).toBe(graph)
})
