import { describe, expect, it } from 'vitest';
import { createMetaIngestor } from '../../src/modules/messaging/ingest.js';
import type { MessagingRepository } from '../../src/modules/messaging/repository.js';
import type { TenantTransaction } from '../../src/db/tenant-transaction.js';
const payload = { object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'phone' }, messages: [{ id: 'wamid.incoming', from: '15550000000', type: 'text', timestamp: '1700000000', text: { body: 'Oi' } }] } }] }] };
describe('ingestão Meta', () => {
  it('preserva nota de voz e mantém o recibo de reprodução no nível de leitura',async()=>{
    const writes:unknown[]=[];
    const repository={
      async findChannel(){return {id:'channel',phoneNumberId:'phone',wabaId:'waba'};},
      async upsertContact(){return {id:'contact'};},
      async getOrCreateConversation(){return {id:'conversation'};},
      async recordIncoming(_tx:unknown,input:unknown){writes.push(input);},
      async recordStatusEvent(_tx:unknown,input:unknown){writes.push(input);},
    } as unknown as MessagingRepository;
    const tx={query:async()=>({rows:[{id:'media'}]})} as unknown as TenantTransaction;
    const ingest=createMetaIngestor({repository,bindings:{phone:{organizationId:'tenant',channelId:'channel'}},
      async transact(_org,work){return work(tx);}});
    const original=payload.entry[0]!.changes[0]!.value.messages[0]!;
    const voice={...original,type:'audio',audio:{id:'12345678',voice:true}};
    await ingest({object:payload.object,entry:[{id:'waba',changes:[{field:'messages',value:{
      metadata:{phone_number_id:'phone'},messages:[voice],statuses:[{id:'wamid.synthetic',status:'played',timestamp:original.timestamp}],
    }}]}]});
    expect(writes).toEqual([
      expect.objectContaining({content:expect.objectContaining({type:'MEDIA',kind:'audio',voice:true,mediaId:'media'})}),
      expect.objectContaining({state:'READ',upstreamMessageId:'wamid.synthetic'}),
    ]);
  });
  it('resolve tenant no servidor e preserva timestamp original da mensagem', async () => {
    const writes: unknown[] = [];
    const repository = {
      async findChannel() { return { phoneNumberId: 'phone', wabaId: 'waba' }; },
      async upsertContact(_tx: unknown, input: unknown) { writes.push(input); return { id: 'contact' }; },
      async getOrCreateConversation() { return { id: 'conversation' }; },
      async recordIncoming(_tx: unknown, input: unknown) { writes.push(input); },
    } as unknown as MessagingRepository;
    const tenants: string[] = [];
    const ingest = createMetaIngestor({ repository, bindings: { phone: { organizationId: 'tenant', channelId: 'channel' } },
      async transact(org, operation) { tenants.push(org); return operation({} as TenantTransaction); } });
    await ingest(payload);
    expect(tenants).toEqual(['tenant']);
    expect(writes[0]).toMatchObject({ organizationId: 'tenant', consentStatus: 'UNKNOWN' });
    expect(writes[1]).toMatchObject({ organizationId: 'tenant', channelId: 'channel', occurredAt: new Date('2023-11-14T22:13:20.000Z'), content: { type: 'TEXT', text: 'Oi' } });
  });
  it('não persiste eventos para ativos sem associação de servidor', async () => {
    let calls = 0;
    const ingest = createMetaIngestor({ repository: {} as MessagingRepository, bindings: {}, async transact() { calls++; throw new Error(); } });
    await expect(ingest(payload)).rejects.toThrow('META_ASSET_NOT_BOUND');
    expect(calls).toBe(0);
  });
  it('normaliza respostas interativas, botões, contatos e localização da Meta', async () => {
    const contents: unknown[] = [];
    const repository = {
      async findChannel() { return { id: 'channel', phoneNumberId: 'phone', wabaId: 'waba' }; },
      async upsertContact() { return { id: 'contact' }; },
      async getOrCreateConversation() { return { id: 'conversation' }; },
      async recordIncoming(_tx: unknown, input: { content: unknown }) { contents.push(input.content); },
    } as unknown as MessagingRepository;
    const messages = [
      { id: 'button', from: '15550000000', timestamp: '1700000000', type: 'button', button: { text: 'Sim', payload: 'yes' } },
      { id: 'interactive', from: '15550000000', timestamp: '1700000000', type: 'interactive',
        interactive: { type: 'list_reply', list_reply: { id: 'sales', title: 'Comercial', description: 'Falar com vendas' } } },
      { id: 'contacts', from: '15550000000', timestamp: '1700000000', type: 'contacts',
        contacts: [{ name: { formatted_name: 'Maria' }, phones: [{ phone: '+5511999999999' }] }] },
      { id: 'location', from: '15550000000', timestamp: '1700000000', type: 'location',
        location: { latitude: -23.55, longitude: -46.63, name: 'JRC', address: 'São Paulo' } },
    ];
    const ingest = createMetaIngestor({ repository, bindings: { phone: { organizationId: 'tenant', channelId: 'channel' } },
      async transact(_org, operation) { return operation({} as TenantTransaction); } });
    await ingest({ object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: 'phone' }, messages,
    } }] }] });
    expect(contents).toEqual([
      { type: 'TEXT', text: 'Sim' }, { type: 'TEXT', text: 'Comercial' },
      { type: 'TEXT', text: 'Maria: +5511999999999' }, { type: 'TEXT', text: 'JRC — São Paulo\n-23.55, -46.63' },
    ]);
  });
});

it("routes a scoped nfm_reply once without writing its body to the conversation",async()=>{
 const {createMetaFlowReceiver}=await import("../../src/modules/messaging/flow-replies.js")
 const tx={} as TenantTransaction
 const scope={organizationId:"tenant",channelId:"channel",sender:payload.entry[0]!.changes[0]!.value.messages[0]!.from}
 const wait={...scope,waitId:"11111111-1111-4111-8111-111111111111",nodeId:"form",field:"setor",token:"synthetic_nonce",deadlineAt:2000}
 let record:typeof wait|null=wait
 const events:unknown[]=[]
 const accepted=createMetaFlowReceiver({
   lockCurrent:async(_,s)=>{expect(s).toEqual(scope);return record},
   consumeOnce:async(_,result)=>{events.push(result);record=null},
   now:()=>1000
 })
 const repository={async findChannel(){return {id:"channel",phoneNumberId:"phone",wabaId:"waba"}}} as unknown as MessagingRepository
 const options={repository,bindings:{phone:{organizationId:"tenant",channelId:"channel"}},transact:async<T>(org:string,fn:(tx:TenantTransaction)=>Promise<T>)=>fn(tx)}
 const ingest=createMetaIngestor({...options,flowReceiver:accepted})
 const original=payload.entry[0]!.changes[0]!.value.messages[0]!
 const envelope=(response_json:string)=>({object:payload.object,entry:[{id:"waba",changes:[{field:"messages",value:{metadata:{phone_number_id:"phone"},messages:[{...original,type:"interactive",interactive:{type:"nfm_reply",nfm_reply:{name:"flow",response_json}}}]}}]}]})
 const valid=envelope(JSON.stringify({flow_token:wait.token,setor:"Vendas",other:"ignored"}))
 await expect(createMetaIngestor(options)(valid)).rejects.toThrow("META_EVENT_UNSUPPORTED")
 for(const wrong of ["{",JSON.stringify({flow_token:"other",setor:"Outro"})])await ingest(envelope(wrong))
 for(const invalid of [{organizationId:"other"},{channelId:"other"},{sender:"other"},{deadlineAt:1000}]){
  record={...wait,...invalid}
  await ingest(valid)
 }
 expect(events).toEqual([])
 record=wait
 await ingest(valid)
 await ingest(valid)
 expect(events).toHaveLength(1)
 expect(events[0]).toMatchObject({messageId:original.id,event:{type:"FLOW_REPLY",nodeId:"form",waitId:wait.waitId,fields:{setor:"Vendas"}}})
 expect(JSON.stringify(events)).not.toContain(wait.token)
 expect(JSON.stringify(events)).not.toContain("ignored")
})
