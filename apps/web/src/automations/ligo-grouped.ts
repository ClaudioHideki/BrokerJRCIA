import {AutomationGraphV1Schema,type AutomationGraphV1} from '@jrc/contracts';
import {buildLigoDraft,type Diagram} from './ligo.js';

export type ReviewPoint={
  group:string;
  node:string;
  alias:string;
  operation:'AGENT'|'CONFIRM'|'CANCEL';
};

function display(value:string|undefined,max:number){
  if(!value||value.length>max||/\[revisar\]|https?:|www\.|@|[{}]|\$\$|[<>]|(?:\d[\s().-]*){8}|authorization|bearer|api.?key|password|token\s*[:=]|secret\s*[:=]/iu.test(value))return '';
  return value.trim();
}

// Only accepts reviewed diagrams from parseLigo. Connector aliases are inert metadata,
// never a route, a credential, or authority to dispatch a workflow.
export function buildGroupedReview(diagrams:Diagram[],points:readonly ReviewPoint[]=[]):AutomationGraphV1[]{
  const links=new Map<string,ReviewPoint>();
  for(const p of points){
    const key=p.group+'/'+p.node;
    const diagram=diagrams.find(g=>g.root===p.group);
    if(links.has(key)||!diagram?.nodes.some(n=>n.id===p.node&&n.type==='APIV2')||
       !/^[a-z][a-z0-9-]{0,47}$/.test(p.alias)||!['AGENT','CONFIRM','CANCEL'].includes(p.operation)){
      throw new Error('Ponto de integração inválido ou repetido.');
    }
    links.set(key,p);
  }
  return diagrams.map(g=>{
    const graph=buildLigoDraft(g,false);
    for(const [i,n] of graph.nodes.entries()){
      const src=g.nodes[i]!;
      const next=graph.edges.filter(e=>e.source===n.id);
      const title=display(src.fields[0],95);
      if(title)n.label=title;
      const ref=links.get(g.root+'/'+n.id);
      const data=n.data;
      data.trial={op:'blocked'};
      if(ref){
        data.n8nReview={enabled:false,alias:ref.alias,operation:ref.operation};
        n.label='n8n · '+(title||ref.alias);
        continue;
      }
      if(src.type==='Group'){data.trial={op:'group'};continue;}
      if(src.type==='Human'){data.trial={op:'handoff'};continue;}
      if(src.type==='StartPoint'){
        if(next.length===1)data.trial={op:'next'};
        continue;
      }
      if(!['Text','Menu','Form'].includes(src.type))continue;
      const text=display(src.fields[1],1500)||
        (src.type==='Menu'&&/\{\w+\}/.test(src.fields[1]??'')?'Ensaio de menu · texto dinâmico omitido.':'');
      if(!text)continue;
      data.text=text;
      if(src.type==='Menu'){
        const labels=src.fields.slice(2).map(s=>display(s,120));
        if(labels.length>=2&&labels.length<=10&&labels.every(Boolean)){
          n.type='menu';
          data.options=labels.map((label,index)=>({label,value:String(index+1)}));
          // Never infer port order from the position of edges in the source array.
          data.trial={op:'menu',provisional:true};
        }
      }else if(src.type==='Text'){
        n.type='message';
        if(next.length<=1)data.trial={op:next.length?'next':'end'};
        if(next[0]&&next.length===1)next[0].port='next';
      }else if(next.length===1){
        data.trial={op:'capture',variable:'resposta'+i};
        next[0]!.port='next';
      }
    }
    return AutomationGraphV1Schema.parse(graph);
  });
}

type ReviewedRoute=
  | {kind:'menu';id:string;targets:string[]}
  | {kind:'hours';id:string;open:string;closed?:string};

// Match the complete multiset, including repeated destinations. No implicit defaults.
export function applyReviewedRoutes(input:AutomationGraphV1,routes:ReviewedRoute[]):AutomationGraphV1{
  const graph=AutomationGraphV1Schema.parse(structuredClone(input));
  const seen=new Set<string>();
  for(const rule of routes){
    const node=graph.nodes.find(n=>n.id===rule.id);
    const edges=graph.edges.filter(e=>e.source===rule.id);
    if(!node||seen.has(rule.id)||edges.some(e=>!/^review-\d+$/.test(e.port))){
      throw new Error('Origem ausente ou já mapeada.');
    }
    seen.add(node.id);
    const take=(target:string,port:string)=>{
      const pos=edges.findIndex(e=>e.target===target);
      if(pos<0||!graph.nodes.some(n=>n.id===target))throw new Error('Destino divergente.');
      edges.splice(pos,1)[0]!.port=port;
    };
    if(rule.kind==='hours'){
      if(node.data.sourceType!=='Conditional'||node.type!=='unsupported')throw new Error('Condição inválida.');
      take(rule.open,'open');
      if(rule.closed!==undefined)take(rule.closed,'default');
      node.data.trial={op:'condition',field:'hours',cases:[['true','open']],
        ...(rule.closed!==undefined?{fallback:[node.data.sourceGroup,rule.closed]}:{})};
    }else{
      if(node.type!=='menu'||node.data.sourceType!=='Menu'||!Array.isArray(node.data.options)||
         node.data.options.length!==rule.targets.length||rule.targets.length<2)throw new Error('Menu incompleto.');
      rule.targets.forEach((id,i)=>take(id,'option-'+(i+1)));
      node.data.trial={op:'menu',provisional:false};
    }
    if(edges.length)throw new Error('Saída sem confirmação.');
  }
  return AutomationGraphV1Schema.parse(graph);
}
