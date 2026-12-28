import type { AutomationGraphV1 } from '@jrc/contracts';

// Read responses keep the existing graph shape and credential references.
// Never mutate a draft or a published version used by authors or the engine.
export function withoutKnowledge(graph:AutomationGraphV1):AutomationGraphV1{
  return {...graph,nodes:graph.nodes.map(node=>{
    if(node.type!=='ai-generate'||node.data.knowledge===undefined)return node;
    const data={...node.data};
    delete data.knowledge;
    return {...node,data};
  })};
}
