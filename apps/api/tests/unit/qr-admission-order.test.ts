import { createHmac, randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { createQrMessagingService } from '../../src/modules/messaging/qr-service.js';

it('limits receipt contention per channel and drains after a failed transaction without authorizing another tenant', async () => {
  const org = randomUUID(), other = randomUUID(), first = randomUUID(), second = randomUUID();
  const signingKey = randomUUID(), pending = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let count = 0, reads = 0;
  const service = createQrMessagingService({
    baseUrl:'https://engine.test', apiKey:'synthetic', signingKey, webhookOrigin:'https://broker.test',
    resolveChannel: async id => { reads++; return {organizationId:id===first ? org : other,instanceId:id}; },
    async transact() {
      if (++count === 1) { started.resolve(); await pending.promise; }
      throw new Error('transaction cancelled');
    },
  });
  const send = (id:string, tenant:string) => service.ingest(id,
    'Bearer '+createHmac('sha256',signingKey).update('qr-webhook\0'+tenant+'\0'+id).digest('base64url'),
    {},{sourceEventId:randomUUID(),contentSha256:'a'.repeat(64)}).catch((e:Error)=>e.message);
  const head = send(first,org);
  await started.promise;
  const tail = Array.from({length:63},()=>send(first,org));
  expect(await send(first,org)).toBe('QR_ADMISSION_BUSY');
  expect(await send(first,other)).toBe('QR_WEBHOOK_UNAUTHORIZED');
  expect(await send(second,other)).toBe('transaction cancelled');
  expect(count).toBe(2);
  pending.resolve();
  expect(new Set(await Promise.all([head,...tail]))).toEqual(new Set(['transaction cancelled']));
  expect(await send(first,org)).toBe('transaction cancelled');
  expect(count).toBe(66);
  expect(reads).toBe(5);
});
