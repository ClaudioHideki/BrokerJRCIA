import {createHash,randomUUID} from 'node:crypto';
import {afterEach,expect,it,vi} from 'vitest';
import {buildApp} from '../../src/app.js';
import {normalizeQrEvent} from '../../src/modules/messaging/qr-events.js';
const apps:ReturnType<typeof buildApp>[]=[];
afterEach(async()=>{await Promise.all(apps.splice(0).map(app=>app.close()));});
function fixture(){
  const logs:string[]=[];
  const sourceEventId=randomUUID(),channel=randomUUID(),body=JSON.stringify({event:'messages.upsert',instance:'synthetic',data:{}});
  const ingest=vi.fn().mockResolvedValue({status:'accepted',sourceEventId,durablyAccepted:true});
  const app=buildApp({nodeEnv:'test',loggerDestination:{write(line:string){logs.push(line);}},passwordVerifierInitializer:async()=>({async verifyPasswordOrDummy(){return false;}}),
    integrations:{jwtSecret:'synthetic-test-signing-key-'.repeat(2),authenticateApiKey:async()=>null,resolveCurrentRole:async()=>null,qr:{ingest} as never}});
  apps.push(app);
  return{app,ingest,body,sourceEventId,logs,channel,url:`/v1/webhooks/whatsapp/${channel}`,headers:{'content-type':'application/json',authorization:'Bearer synthetic',
    'x-jrc-origin-event-id':sourceEventId,'x-jrc-origin-content-sha256':createHash('sha256').update(body).digest('hex')}};
}
it('returns the service durable receipt, not a plain HTTP acceptance',async()=>{
  const h=fixture();const r=await h.app.inject({method:'POST',url:h.url,payload:h.body,headers:h.headers});
  expect(r.json()).toEqual({status:'accepted',sourceEventId:h.sourceEventId,durablyAccepted:true});
});
it('refuses a wrong raw-byte digest before dispatching the event',async()=>{
  const h=fixture();const r=await h.app.inject({method:'POST',url:h.url,payload:h.body+' ',headers:h.headers});
  expect(r.statusCode).toBe(400);expect(h.ingest).not.toHaveBeenCalled();
});

it('rejects a malformed connection timestamp without inviting transport retries',async()=>{
  const h=fixture();
  const payload={event:'connection.update',instance:'synthetic',date_time:'invalid',data:{state:'open'}};
  h.ingest.mockImplementation(async()=>normalizeQrEvent(payload,'synthetic'));
  const response=await h.app.inject({method:'POST',url:h.url,payload,headers:{authorization:'Bearer synthetic'}});
  expect(response.statusCode).toBe(422);
  expect(response.json().code).toBe('QR_CONNECTION_TIMESTAMP_INVALID');
});

it.each([
  ['QR_HISTORY_ID_CONFLICT',409,'QR_HISTORY_ID_CONFLICT'],
  ['QR_HISTORY_CONTENT_UNSUPPORTED',503,'QR_HISTORY_CONTENT_UNSUPPORTED'],
  ['QR_IDENTITY_BACKLOG_FULL',503,'QR_IDENTITY_BACKLOG_FULL'],
  ['private-provider-detail',503,'UNCLASSIFIED'],
])('classifies %s without logging payloads or unknown error text',async(reason,status,category)=>{
  const h=fixture();
  h.ingest.mockRejectedValueOnce(new Error(reason as string));
  const payload={event:'messages.set',data:[{content:'private-payload-detail'}]};
  const result=await h.app.inject({method:'POST',url:h.url,payload,headers:{authorization:'Bearer synthetic'}});
  expect(result.statusCode).toBe(status);
  const log=h.logs.map(line=>JSON.parse(line)).find(entry=>entry.msg==='QR webhook refused');
  expect(log).toMatchObject({channelId:h.channel,failureCode:category,statusCode:status,reqId:result.json().requestId});
  expect(log.elapsedMs).toEqual(expect.any(Number));
  expect(h.logs.join('')+result.body).not.toMatch(/private-provider-detail|private-payload-detail/);
});
