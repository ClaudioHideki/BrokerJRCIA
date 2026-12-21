import {expect,it} from 'vitest';
import {buildLigoDraft,parseLigo} from './ligo.js';
import {diagramFamily,reviewGraph} from './diagram-family.js';
import type {AutomationDefinitionV1} from '@jrc/contracts';
const id=(i:number)=>i.toString().padStart(24,'a');
function make(i:number,kids:number[]=[],organizationId='org'){
 const draft=buildLigoDraft({root:id(i),name:'demo',nodes:[i,...kids].map((v,j)=>({
  id:id(v),type:j?'Group':'StartPoint',fields:[],position:{x:j*350,y:0}
 })),edges:[]},false);
 return {organizationId,id:'flow'+i,name:'Flow '+i,draft:{graph:draft,revision:1},lifecycleStatus:'DRAFT'} as AutomationDefinitionV1;
}
it('links groups by parent and start across levels without joining tenants or versions',()=>{
 const root=make(1,[2,3]), child=make(2,[4]),leaf=make(4);
 const family=diagramFamily([child,make(3),leaf,root,make(4,[],'other')],leaf);
 expect(family.map(f=>[f.item.id,f.depth])).toEqual([['flow1',0],['flow2',1],['flow4',2],['flow3',1]]);
 expect(diagramFamily([root,child,{...child,id:'new'},leaf],root)).toHaveLength(1);
 expect(diagramFamily([root,make(2,[1])],root)).toHaveLength(1);
});
it('keeps a disconnected node and excludes script content and secrets',()=>{
 const maps=parseLigo(JSON.stringify([{bot:'demo',nav:'',edges:[],nodes:[
 {type:'StartPoint',id:id(1),fields:[]},{type:'Script',id:id(2),fields:['Rotina','DO_NOT_COPY']},
 {type:'Text',id:id(3),fields:['Senha privada','token=SECRET']},
 {type:'Menu',id:id(4),fields:['Escolha','Olá','Sim','Não']}
 ]}]));
 const graph=reviewGraph(maps[0]!,maps);
 expect(graph.nodes).toHaveLength(4);
 expect(graph.edges).toHaveLength(0);
 expect(graph.nodes[3]?.type).toBe('menu');
 expect(JSON.stringify(graph)).not.toMatch(/privada|SECRET|DO_NOT_COPY/);
});

it('separates overlapping imported cards without adding routes or moving the entry',()=>{
 const m={name:'Mapa',root:id(1),nodes:[1,2,3].map(i=>({type:i===1?'StartPoint':'Text',id:id(i),fields:[],position:{x:0,y:0}})),edges:[]};
 const g=reviewGraph(m,[m]);
 expect(g.nodes[0]?.position.y).toBe(60);
 expect(new Set(g.nodes.map(n=>n.position.y)).size).toBe(3);
 expect(g.edges).toHaveLength(0);
});
