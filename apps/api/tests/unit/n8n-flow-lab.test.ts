import {expect,it,vi} from 'vitest';
import {createN8nFlowLab} from '../../src/modules/automations/n8n-flow-lab.js';
import type {AutomationHttpRequest} from '../../src/modules/automation-integrations/safe-http.js';

const origin='https://lab.example.invalid';
const url=origin+'/webhook-test/broker-flow-hml-11111111-1111-4111-8111-111111111111';
const draft=(operation:string,id:string)=>({
  organizationId:'private-org',id:'private-'+id,lifecycleStatus:'DRAFT',activeVersion:null,
  draftGraph:{nodes:[{id,type:'unsupported',data:{sourceType:'APIV2',text:'private-text',
    trial:{op:'blocked'},n8nReview:{enabled:false,alias:'private-alias',operation}}}]}
});
const input=[draft('AGENT','a'),draft('CONFIRM','b'),draft('CANCEL','c')];
const echo=async (req:AutomationHttpRequest)=>{
  const {suite,run,events}=JSON.parse(req.body!);
  const results=events.map(({tenant_id,conversation_id,message_id}:Record<string,string>,i:number)=>({
    tenant_id,conversation_id,message_id,...(i===0?{ok_ligo:'SIM',acao:'RESPONDER',ignorar_ligo:'NAO',
      transferir_ligo:'NAO',encerrar_ligo:'NAO',mensagem:'OK HML'}:{status:i===1?'CONFIRMED':'CANCELLED',handoff_request_id:'request-'+i})
  }));
  const body=JSON.stringify({ok:true,suite,run,results});
  return {body,bytes:body.length,status:200,headers:{},outcome:'success' as const};
};
it('tests every isolated node once using synthetic values only',async()=>{
  const send=vi.fn(echo);
  const runner=createN8nFlowLab({url,origin,send});
  const result=await Promise.all([runner(input),runner(input)]);
  expect(result).toEqual([{kind:'VERIFIED',responses:['REPLY','HUMAN_ACTIVE','BOT_ACTIVE']},{kind:'DUPLICATE'}]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0]).toMatchObject({url,method:'POST',retryAttempts:0,redirectLimit:0,allowedOrigins:[origin]});
  expect(send.mock.calls[0]![0].body).not.toContain('private');
});
it('rejects live endpoints, other origins, repeat nodes and published definitions before any request',async()=>{
  const send=vi.fn(echo);
  for(const end of [url.replace('-test',''),url+'?test',url.replace('lab.','other.'),url.replace('https:','http:')])
    expect(await createN8nFlowLab({url:end,origin,send})(input)).toEqual({kind:'BLOCKED'});
  for(const rows of [[],[...input,...input],[{...input[0]!,activeVersion:1}],[draft('UNKNOWN','x')]]){
    expect(await createN8nFlowLab({url,origin,send})(rows)).toEqual({kind:'BLOCKED'});
  }
  expect(send).not.toHaveBeenCalled();
});
it('rejects swapped identities, stale runs, missing replies and callbacks for another request',async()=>{
  for(const key of ['run','tenant_id','message_id','conversation_id','handoff_request_id','results','status','mensagem']){
    const send=async(req:AutomationHttpRequest)=>{const r=await echo(req);return {...r,body:r.body.replace('"'+key+'"','"absent"')}};
    expect(await createN8nFlowLab({url,origin,send})(input)).toEqual({kind:'REJECTED'});
  }
});
it('does not retry or disclose a transport error',async()=>{
  const send=vi.fn(async()=>{throw new Error('private')});
  const run=createN8nFlowLab({url,origin,send});
  expect(await run(input)).toEqual({kind:'UNKNOWN'});
  expect(await run(input)).toEqual({kind:'DUPLICATE'});
  expect(send).toHaveBeenCalledTimes(1);
});
