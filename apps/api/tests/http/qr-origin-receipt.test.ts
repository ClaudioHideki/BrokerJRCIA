import {createHash,randomUUID} from 'node:crypto';
import {createServer, type Socket} from 'node:net';
import {DatabaseError,Pool} from 'pg';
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
  ['QR_ADMISSION_BUSY',503,'QR_ADMISSION_BUSY'],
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

it.each([
  ['57014', 'DB_QUERY_CANCELLED'],
  ['55P03', 'DB_LOCK_UNAVAILABLE'],
  ['40P01', 'DB_TRANSACTION_CONFLICT'],
  ['08006', 'DB_CONNECTION_FAILURE'],
  ['53300', 'DB_CONNECTION_LIMIT'],
  ['57P03', 'DB_CONNECTION_FAILURE'],
  ['57P01', 'DB_ADMIN_SHUTDOWN'],
  ['57P02', 'DB_CRASH_SHUTDOWN'],
  ['08007', 'DB_TRANSACTION_OUTCOME_UNKNOWN'],
  ['25P03', 'DB_IDLE_TRANSACTION_TIMEOUT'],
  ['23514', 'UNCLASSIFIED'],
])('logs a bounded diagnosis for PostgreSQL SQLSTATE %s', async (sqlState, failureCode) => {
  const h = fixture();
  const failure = new DatabaseError('private-database-detail', 0, 'error');
  failure.code = sqlState;
  h.ingest.mockRejectedValueOnce(failure);
  const result = await h.app.inject({method:'POST',url:h.url,payload:h.body,headers:h.headers});
  expect(result.statusCode).toBe(503);
  expect(result.json().code).toBe('INTEGRATION_UNAVAILABLE');
  const log = h.logs.map(line => JSON.parse(line)).find(entry => entry.msg === 'QR webhook refused');
  expect(log).toMatchObject({failureCode, ...(failureCode === 'UNCLASSIFIED' ? {} : {sqlState})});
  expect(h.logs.join('') + result.body).not.toContain('private-database-detail');
});

it('distinguishes a PostgreSQL handshake deadline from waiting for an available pool client', async () => {
  const h = fixture();
  const sockets = new Set<Socket>();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected the test PostgreSQL TCP address');
  const pool = new Pool({host: '127.0.0.1', port: address.port, ssl: false, connectionTimeoutMillis: 50});
  try {
    h.ingest.mockImplementationOnce(() => pool.connect());
    const result = await h.app.inject({method:'POST',url:h.url,payload:h.body,headers:h.headers});
    expect(result.statusCode).toBe(503);
    expect(result.json().code).toBe('INTEGRATION_UNAVAILABLE');
    const log = h.logs.map(line => JSON.parse(line)).find(entry => entry.msg === 'QR webhook refused');
    expect(log).toMatchObject({failureCode:'DB_CONNECT_TIMEOUT'});
  } finally {
    await pool.end();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

it('reports a pg-pool acquisition deadline without inviting a success receipt', async () => {
  const h = fixture();
  // A full idle-free pool queues acquisitions without attempting any network connection.
  class NonConnectingPool extends Pool {
    _isFull() { return true; }
  }
  const pool = new NonConnectingPool({max:1,connectionTimeoutMillis:5,min:0});
  try {
    h.ingest.mockImplementationOnce(() => pool.connect());
    const result = await h.app.inject({method:'POST',url:h.url,payload:h.body,headers:h.headers});
    expect(result.statusCode).toBe(503);
    expect(result.json().code).toBe('INTEGRATION_UNAVAILABLE');
    const log = h.logs.map(line => JSON.parse(line)).find(entry => entry.msg === 'QR webhook refused');
    expect(log).toMatchObject({failureCode:'DB_POOL_ACQUIRE_TIMEOUT'});
  } finally {
    await pool.end();
  }
});

it.each([true,false])('shares only identical in-flight requests until commit (success=%s)',async success=>{
  const h=fixture();
  const held=Promise.withResolvers<void>();
  const started=Promise.withResolvers<void>();
  const post=(body=h.body,headers=h.headers)=>h.app.inject({method:'POST',url:h.url,payload:body,headers}).then(r=>r);
  h.ingest.mockImplementationOnce(async()=>{
    started.resolve();
    await held.promise;
    if(!success)throw new Error('rollback');
    return {status:'accepted',sourceEventId:h.sourceEventId,durablyAccepted:true};
  });
  const first=post();
  await started.promise;
  let replied=false;
  const twin=post().then(r=>{replied=true;return r});
  // The fixture accepts distinct raw bytes and auth separately. Neither
  // can wait on or borrow a result from the original request.
  await post(h.body,{...h.headers,authorization:'Bearer different'});
  const other=h.body+' ';
  await post(other,{...h.headers,'x-jrc-origin-content-sha256':createHash('sha256').update(other).digest('hex')});
  held.resolve();
  expect(replied).toBe(false);
  const results=await Promise.all([first,twin]);
  expect(h.ingest).toHaveBeenCalledTimes(3);
  expect(results.map(r=>r.statusCode)).toEqual(success?[200,200]:[503,503]);
  if(success)expect(results.map(r=>r.json().status)).toEqual(['accepted','duplicate']);
  await post();
  expect(h.ingest).toHaveBeenCalledTimes(4);
});
