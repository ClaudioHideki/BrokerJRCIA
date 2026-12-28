// Offline review only. The graph is an upper bound on reachability, including
// all drawn branches, even ones that can never be chosen by a real condition.
// Each call must receive exactly one bot. Its first diagram is the entry point.
export function checkPaths(diagrams){
 const graph=new Map(), groups=new Map(), key=(group,id)=>JSON.stringify([group,id]);
 const valid=id=>typeof id==='string'&&id.length>0;
 if(!diagrams.length)throw Error('missing root');
 for(const d of diagrams){
  if(!valid(d.id)||groups.has(d.id)||!d.nodes.length)throw Error('invalid group');
  groups.set(d.id,key(d.id,d.nodes[0]));
  for(const id of d.nodes){
   const k=key(d.id,id);
   if(!valid(id)||graph.has(k))throw Error('invalid node');
   graph.set(k,[]);
  }
 }
 function link(from,to){
  if(!graph.has(from)||!graph.has(to))throw Error('unknown endpoint');
  graph.get(from).push(to);
 }
 for(const d of diagrams){
  for(const [a,b] of d.edges)link(key(d.id,a),key(d.id,b));
  for(const [a,g,b] of d.jumps)link(key(d.id,a),key(g,b));
  // Child maps use the parent group node ID. Never match a group by label.
  for(const n of d.nodes)if(n!==d.id&&groups.has(n))link(key(d.id,n),groups.get(n));
 }
 const reached=new Set([groups.get(diagrams[0].id)]);
 for(const current of reached)for(const next of graph.get(current))reached.add(next);
 return diagrams.map(d=>d.nodes.map(n=>reached.has(key(d.id,n))));
}

export function verifyOptions(ids,connections){
 if(!ids.length||new Set(ids).size!==ids.length||ids.length!==connections.length)return null;
 const map=new Map(connections);
 if(map.size!==ids.length||!ids.every(k=>typeof k==='string'&&k.trim()&&
  typeof map.get(k)==='string'&&map.get(k).trim()))return null;
 return ids.map(k=>map.get(k));
}

// Audit minute-of-day comparisons as rendered. This makes no assumption
// about the provider's time zone, holiday calendar or AND/OR settings.
export function minuteCoverage(conditions,mode){
 if(!['any','all'].includes(mode)||!conditions.length||conditions.some(([op,t])=>
   !['>','<'].includes(op)||!Number.isInteger(t)||t<0||t>=1440))throw Error('invalid comparison');
 const totals={matched:0,overlap:0,atStart:false,atEnd:false};
 for(let t=0;t<1440;t++){
  const hits=conditions.filter(([op,bound])=>op==='>'?t>bound:t<bound).length;
  const pass=mode==='any'?hits>0:hits===conditions.length;
  if(pass)totals.matched++;
  if(hits>1)totals.overlap++;
  if(t===540)totals.atStart=pass;
  if(t===1080)totals.atEnd=pass;
 }
 return totals;
}

// A synthetic server reservation, never an authentication or persistence layer.
// This function has no network, credentials or side effects on the real queue.
export function createQueueReview(reservation){
 const keys=['organization','channel','session','queue','request','operation'];
 const valid=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&
   keys.every(k=>Object.hasOwn(o,k)&&typeof o[k]==='string'&&/^[\w-]{1,80}$/.test(o[k]));
 if(!valid(reservation)||reservation.operation!=='context')throw Error('invalid reservation');
 const expected={...reservation};
 let state='reserved';
 return (receipt,event)=>{
  if(!valid(receipt)||keys.some(k=>receipt[k]!==expected[k])||
     !['accepted','rejected','queued','timeout'].includes(event))return 'BLOCK';
  if(state==='accepted'||state==='rejected')return event===state?'DUPLICATE':'RECONCILE';
  if(event==='timeout')state='uncertain';
  if(event==='queued'||event==='timeout')return state==='uncertain'?'RECONCILE':'WAIT';
  state=event;
  return event==='accepted'?'CONTINUE_ONCE':'STOP';
 };
}
