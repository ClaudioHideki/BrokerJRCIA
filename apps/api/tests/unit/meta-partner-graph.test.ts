import { describe, expect, it, vi } from 'vitest';
import { verifyPartnerTransport, inspectPartnerTransport } from '../../src/modules/messaging/meta-partner-graph.js';
import { PartnerCheckUnavailable } from '../../src/modules/messaging/meta-partner-transport.js';

const parameters = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  channelId: '22222222-2222-4222-8222-222222222222',
  integrationId: '33333333-3333-4333-8333-333333333333',
  inboxId: '17', accountId: '5', destinationRevision: '3',
  phoneNumberId: '22334', appId: '33221', wabaId: '33445',
  accessToken: 'synthetic-access-token', graphVersion: 'v27.0',
};
const roles = ['customer_service','ctwa','marketing','utility','escalation'];
const granted = {permission: 'whatsapp_business_messaging', status: 'granted'};
const valid = [
  {id: parameters.appId},
  {data: [granted, { ...granted, permission: 'whatsapp_business_management' }]},
  {data: [{id: parameters.phoneNumberId, status: 'CONNECTED'}]},
  {roles, is_standby: false},
];
const batch = (data: unknown[]) => Response.json(data.map(body => ({code: 200, body: JSON.stringify(body)})));
const failed = 'META_PARTNER_TRANSPORT_UNVERIFIED';
const partial = (codes:number[],data:unknown[]=valid) => Response.json(codes.map((code,i) => ({
  code, body: code===200 ? JSON.stringify(data[i]) : parameters.accessToken,
})));

describe('partner service token ownership verification', () => {
  it('reports only credentials when staging and distinguishes missing roles from bad access', async()=>{
    const noRole = valid.map((row,i)=>i===3 ? {roles:[],is_standby:false} : row);
    const send = vi.fn(async()=>batch(noRole));
    const scope = ['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333','17','3','33445','22334','5'].join('/');
    const env = {META_PARTNER_MODE:'VERIFY',META_PARTNER_SCOPE:scope,META_GRAPH_VERSION:'v27.0',
      META_PARTNER_TRANSPORT_SCOPE:scope,META_PARTNER_TRANSPORT_APP_ID:'33221',
      META_PARTNER_TRANSPORT_TOKEN:parameters.accessToken};
    expect(await inspectPartnerTransport({...env,META_PARTNER_TRANSPORT_TOKEN:''},parameters,send)).toBe('NEEDS_ACCESS');
    expect(await inspectPartnerTransport(env,{...parameters,organizationId:'elsewhere'},send)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
    expect(await inspectPartnerTransport(env,parameters,send)).toBe('NEEDS_ROUTING');
    expect(await inspectPartnerTransport(env,parameters,async()=>batch(valid))).toBe('VERIFY');
    expect(await inspectPartnerTransport({...env,META_PARTNER_MODE:'LIVE'},parameters,async()=>batch(valid))).toBe('LIVE');
    expect(await inspectPartnerTransport(env,parameters,async()=>{throw Error('secret')})).toBe('UNVERIFIED');
  });
  it('makes one read-only Graph batch for the actual token and one WABA without including secrets in paths', async () => {
    const send = vi.fn(async (_url: string, _init: RequestInit) => batch(valid));
    const now = Date.now();
    const proof = await verifyPartnerTransport(parameters, send);
    expect(proof).toMatchObject({appId:'33221', wabaId:'33445', phoneNumberId:'22334', messaging:true, responsible:true});
    expect(proof.expiresAtMs).toBeGreaterThan(now);
    expect(proof.expiresAtMs).toBeLessThanOrEqual(Date.now() + 60000);
    expect(send).toHaveBeenCalledOnce();
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe('https://graph.facebook.com/v27.0/');
    expect(init).toMatchObject({method: 'POST', redirect: 'error'});
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + parameters.accessToken);
    const form = new URLSearchParams(String(init.body));
    expect(form.toString()).not.toContain(parameters.accessToken);
    expect(JSON.parse(form.get('batch')!)).toEqual([
      'app?fields=id', 'me/permissions', '33445/phone_numbers?fields=id,status&limit=100', '22334/routing_roles',
    ].map(relative_url => ({method:'GET',relative_url})));
  });

  it.each([
    [0,{id:'99999'}], [1,{data:[granted]}], [1,{data:[{...granted,status:'declined'}]}],
    [2,{data:[{id:'77777',status:'CONNECTED'}]}], [2,{data:[{id:'22334',status:'PENDING'}]}],
    [3,{roles:[],is_standby:false}], [3,{roles,is_standby:true}],
    [3,{roles:roles.slice(1),is_standby:false}], [3,{roles:[...roles,'calls'],is_standby:false}],
  ] as const)('blocks a mismatched proof (%#)', async (index, value) => {
    const result = valid.map((row,i)=>i===index ? value : row);
    await expect(verifyPartnerTransport(parameters, async()=>batch(result))).rejects.toThrow(failed);
  });

  it.each(['HTTP','partial','malformed','oversize','network'])('fails closed on %s without leaking errors', async problem => {
    const fetcher = async () => {
      if (problem === 'HTTP') return new Response(parameters.accessToken,{status:403});
      if (problem === 'partial') return Response.json([{code:400,body:parameters.accessToken}]);
      if (problem === 'malformed') return new Response(parameters.accessToken);
      if (problem === 'oversize') return new Response(' '.repeat(65537));
      throw Error(parameters.accessToken);
    };
    await expect(verifyPartnerTransport(parameters,fetcher)).rejects.toThrow(/^META_PARTNER_TRANSPORT_UNVERIFIED$/);
  });
  it.each([
    ['HTTP 429',()=>new Response(parameters.accessToken,{status:429})],
    ['HTTP 503',()=>new Response(null,{status:503})],
    ['batch 429',()=>partial([200,429,200,200])],
    ['batch 5xx',()=>partial([500,200,200,503])],
    ['timeout',()=>{throw new DOMException(parameters.accessToken,'TimeoutError');}],
    ['fetch reset',()=>{throw new TypeError(parameters.accessToken,{cause:Object.assign(new Error(),{code:'ECONNRESET'})});}],
    ['stream timeout',()=>new Response(new ReadableStream({start(c){
      c.error(Object.assign(new Error(parameters.accessToken),{code:'UND_ERR_BODY_TIMEOUT'}));
    }}))],
  ] as const)('marks only an unavailable pre-send Graph check as retryable (%s)',async(_,reply)=>{
    const send=vi.fn(async()=>reply());
    const error=await verifyPartnerTransport(parameters,send).catch((e:unknown)=>e);
    expect(error).toBeInstanceOf(PartnerCheckUnavailable);
    expect(JSON.stringify(Object.getOwnPropertyDescriptors(error))).not.toContain(parameters.accessToken);
    expect(send).toHaveBeenCalledOnce();
  });
  it.each([
    ['HTTP 401',()=>new Response(null,{status:401})],
    ['denied with outage',()=>partial([200,403,200,500])],
    ['app mismatch with outage',()=>partial([200,200,429,200],[{id:'99999'},...valid.slice(1)])],
    ['missing permission with outage',()=>partial([503,200,200,200],[valid[0],{data:[]},...valid.slice(2)])],
    ['missing roles with outage',()=>partial([503,200,200,200],[...valid.slice(0,3),{roles:[],is_standby:false}])],
    ['incomplete',()=>partial([503])],
    ['unknown fetch error',()=>{throw new TypeError('fetch failed');}],
    ['invalid certificate',()=>{throw Object.assign(new Error(),{code:'CERT_HAS_EXPIRED'});}],
  ] as const)('keeps permanent or ambiguous failures closed (%s)',async(_,reply)=>{
    await expect(verifyPartnerTransport(parameters,async()=>reply())).rejects.toThrow(/^META_PARTNER_TRANSPORT_UNVERIFIED$/);
  });
  it('does not send credentials to a malformed URL', async()=>{
    const send = vi.fn(async()=>batch(valid));
    await expect(verifyPartnerTransport({...parameters, graphVersion:'//bad.invalid'},send)).rejects.toThrow(failed);
    expect(send).not.toHaveBeenCalled();
  });
});
