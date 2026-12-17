import { it, expect, vi } from 'vitest';
import type { ApiClient } from '../api/client.js';
import type { BoxRoutingCatalog, ChannelV1 } from '@jrc/contracts';
import { reviewBox, activateBox } from './inbox-assignment.js';
import { getBoxRouting } from './box-routing-api.js';

vi.mock('./box-routing-api.js',()=>({getBoxRouting:vi.fn()}));
const id=(n:number)=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const target={id:id(3),name:'Atendimento',version:3,organizationId:id(1),departments:true};
const box:ChannelV1={id:id(4),organizationId:id(1),schemaVersion:1,provider:'META',
  providerReference:{connectionId:id(4),providerAccountId:id(7)},identity:{displayName:'Vendas',maskedAddress:null},
  messagingChannelId:id(2),ownerRevision:7,revision:1,transportStatus:'CONNECTED',providerStatus:'READY',
  humanStatus:'READY',destination:{integrationId:id(6),inboxId:100,name:'JRC'},automationStatus:'UNBOUND',
  createdAt:'2026-12-17T11:00:00.000Z',updatedAt:'2026-12-17T11:00:00.000Z'};
function setup(){
  const data={catalog:{scope:{inboxId:100,integrationId:id(6)},inboxPolicy:{greetingEnabled:false,autoAssignmentEnabled:false},
    capabilities:{agentBot:'SUPPORTED'},remoteBot:null,teams:[{id:9,name:'Comercial'}]},
    routes:[{routeKey:'sales',mode:'AGENT',labels:{pt:'Vendas'}}],
    profile:{revision:2,config:{routes:[{routeKey:'sales',teamId:9,mode:'AGENT',membership:'ALL',agentIds:[]}]}},
    teamMembers:[{teamId:9,agents:[{id:1,name:'Sintético'}]}]} as unknown as BoxRoutingCatalog;
  vi.mocked(getBoxRouting).mockResolvedValue(data);
  let saved=false;
  const request=vi.fn(async(path:string,init?:RequestInit)=>{
    if(path.endsWith('/bindings')&&init?.method==='POST'){saved=true;return {};}
    if(path.endsWith('/automation'))return {ownerRevision:saved?8:7,binding:saved?{id:id(90),schemaVersion:1,
      channelId:id(2),organizationId:id(1),automationId:id(3),version:3,humanDestinationId:null,revision:1,status:'ACTIVE',
      createdAt:box.createdAt,updatedAt:box.updatedAt}:null};
    return box;
  });
  return {data,request,client:{request} as unknown as ApiClient};
}
it('mantém caixa canônica, versão do bot, revisão do perfil e titular na ativação por departamentos',async()=>{
  const {client,request}=setup();
  const row=await reviewBox(client,target,box);
  expect(row).toMatchObject({profileRevision:2,teams:'Comercial'});
  expect(await activateBox(client,target,row,new AbortController().signal)).toMatchObject({confirmed:true});
  const changes=request.mock.calls.filter(([_,init])=>init?.method==='POST');
  expect(changes).toHaveLength(1);
  expect(JSON.parse(String(changes[0]![1]?.body))).toEqual({version:3,channelId:id(2),expectedOwnerRevision:7,expectedProfileRevision:2});
});
it.each(['greeting','assignment','agents','scope'])('impede ativação com conflito no atendimento %s antes do POST',async conflict=>{
  const {data,request,client}=setup();
  if(conflict==='greeting')data.catalog.inboxPolicy.greetingEnabled=true;
  if(conflict==='assignment')data.catalog.inboxPolicy.autoAssignmentEnabled=true;
  if(conflict==='agents')data.teamMembers=[];
  if(conflict==='scope')data.catalog.scope.inboxId=99;
  const row=await reviewBox(client,target,box);
  expect(row.issue).toMatch(/saudação|atribuição|atendente|destino/);
  await activateBox(client,target,row,new AbortController().signal);
  expect(request.mock.calls.some(([_,init])=>init?.method==='POST')).toBe(false);
});
