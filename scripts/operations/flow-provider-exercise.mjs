import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {dispatchConnectorWrite} from '../../apps/api/src/modules/automations/connector-write-receipt.ts';

// The laboratory only receives a transport for one synthetic batch. No API
// client, live credential resolver, message delivery or worker is provisioned.
export async function exercise({reads,writes,expected,result},{executeAutomation,createAutomationHttpEffectDispatcher,store,post}){
 const now=new Date('2030-01-01T00:00:00Z');
 const noSubflows=async()=>{throw Error('unexpected subflow')};
 const organizationId=writes[0].item.organizationId;
 const events=[],pending=[];
 let duplicateCalls=0;
 const never=async()=>{duplicateCalls++;throw Error('unexpected repeat')};
 // Keep the first transaction short. Each call signals when its request has
 // been rendered or reserved. Only the network promises wait for the batch.
 const replies=[];
 async function park(start,record){
  const entered=Promise.withResolvers();
  const response=Promise.withResolvers();
  replies.push(response);
  const done=start(payload=>{
   try{events.push(record(payload));entered.resolve()}catch(e){entered.reject(e);throw e}
   return response.promise;
  });
  done.then(()=>entered.reject(Error('did not dispatch '+events.length)),entered.reject);
  await entered.promise;
  return {done};
 }
 for(const {graph,body} of reads){
  const root={automationId:'simulation',version:1,runtimeStateVersion:2,graph};
  const first=await executeAutomation(root,{eventType:'MESSAGE',text:'HML-'+body.blockId,now},noSubflows);
  assert.equal(first.status,'WAITING');
  assert.equal(first.effects.length,1);
  const effect=first.effects[0];
  assert.equal(effect.kind,'IO_HTTP');
  const auth=async(org,id)=>{
   assert.equal(org,organizationId);
   assert.equal(id,graph.nodes.find(n=>n.id==='query').data.credentialId);
   return {type:'BEARER',secret:{token:'synthetic'},revision:1,metadata:{allowedOrigins:['https://example.invalid']}};
  };
  const {done}=await park(request=>createAutomationHttpEffectDispatcher({request,resolveCredential:auth,audit:async()=>{}})
   .dispatch({organizationId,id:randomUUID(),payload:effect.payload}),http=>{
    assert.equal(http.method,'POST');
    assert.equal(http.url,'https://example.invalid/query');
    assert.equal(http.redirectLimit,0);
    assert.equal(http.retryAttempts,0);
    return {body:JSON.parse(http.body)};
   });
  const resume=payload=>executeAutomation(root,{eventType:'RESUME',text:'',now,payload},noSubflows,structuredClone(first.state));
  pending.push({resume,done});
 }
 const actions=[];
 for(const input of writes){
  const {done}=await park(invoke=>dispatchConnectorWrite(store,input,invoke),r=>({
    body:r.body,key:r.headers['Idempotency-Key'],requestHash:r.requestHash
  }));
  assert.equal((await dispatchConnectorWrite(store,input,never)).kind,'PENDING');
  actions.push(done);
 }
 const batch={suite:expected.suite,run:expected.run,events};
 assert.deepEqual(batch,expected);
 assert(Buffer.byteLength(JSON.stringify(batch))<32768);
 let received;
 try{
  received=await post(batch);
  assert.deepEqual(received,result);
 }catch(e){
  for(const r of replies)r.reject(Error('batch rejected'));
  await Promise.allSettled([...pending.map(x=>x.done),...actions]);
  throw e;
 }
 for(const [i,r] of replies.entries()){
  const {response,receipt}=received.results[i];
  if(receipt)r.resolve(receipt);
  else{
   const body=JSON.stringify(response);
   r.resolve({body,bytes:Buffer.byteLength(body),status:200,outcome:'success',headers:{}});
  }
 }
 for(const [i,{done,resume}] of pending.entries()){
  const sent=await done;
  assert.equal(sent.kind,'SENT');
  const resumed=await resume(sent.resumePayload);
  const {response}=received.results[i];
  assert.equal(resumed.status,'COMPLETED');
  assert.deepEqual(resumed.effects,[]);
  assert.equal(resumed.state.variables.fim,'OK');
  assert.equal(resumed.state.variables.estado,response.data.status);
  assert.equal(resumed.state.variables.quantidade,response.count);
  for(const outcome of ['timeout','server_error','client_error','unknown','success']){
   const bad=await resume({outcome,output:{body:'{"count":0}'}});
   assert.equal(bad.status,'COMPLETED');
   assert(!Object.hasOwn(bad.state.variables,'fim')&&!Object.hasOwn(bad.state.variables,'resultado'));
   assert.deepEqual(bad.effects,[]);
  }
 }
 for(const [i,input] of writes.entries()){
  const saved=await actions[i];
  assert.equal(saved.kind,'CONFIRMED');
  const replay=await dispatchConnectorWrite(store,input,never);
  assert.equal(replay.kind,'REPLAY');
  assert.deepEqual(replay.receipt,saved.receipt);
  const wrong={...input,authority:{...input.authority,organizationId:randomUUID()}};
  assert.equal((await dispatchConnectorWrite(store,wrong,never)).kind,'BLOCKED');
  const uncertain={...input,item:{...input.item,id:randomUUID()}};
  assert.equal((await dispatchConnectorWrite(store,uncertain,async()=>saved.receipt)).kind,'UNKNOWN');
  assert.equal((await dispatchConnectorWrite(store,uncertain,never)).kind,'UNKNOWN');
 }
 assert.equal(duplicateCalls,0);
 return {run:received.run,reads:pending.length,errors:pending.length*5,confirmed:actions.length,replays:actions.length,
  pending:actions.length,blocked:actions.length,unknown:actions.length,duplicateCalls};
}
