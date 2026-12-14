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
