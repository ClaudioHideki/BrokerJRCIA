import {randomBytes, randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import {describe, expect, it, vi} from 'vitest';
import type {RedisEvalClient} from '../../src/modules/auth/rate-limit/redis-store.js';
import {createJadeDocuments, JADE_DOCUMENT_PATH, registerJadeDocumentRoutes} from '../../src/modules/jade-identity/documents.js';

const draws=vi.hoisted(()=>[] as Buffer[]);
vi.mock('node:crypto',async importOriginal=>{
  const original=await importOriginal<typeof import('node:crypto')>();
  return {...original,randomBytes:(size:number)=>size===32&&draws.length?draws.shift()!:original.randomBytes(size)};
});

const publicOrigin='https://broker.example.test';
const allowedOrigin='https://financeiro.example.test';
const url=allowedOrigin+'/invoice/copy?signature=synthetic-value';

function fixture(){
  const rows=new Map<string,string>();
  const state={remainingMs:600_000, unavailable:false};
  const evaluate:RedisEvalClient['eval']=async(script,{keys,arguments:args})=>{
    if(state.unavailable)throw Error('service diagnostics '+url);
    const key=keys[0]!;
    if(script.includes("'SET'")){
      if(rows.has(key))return null;
      rows.set(key,args[0]!);
      return 'OK';
    }
    const value=rows.get(key);
    rows.delete(key);
    return state.remainingMs>0&&state.remainingMs<=Number(args[0])?value??null:null;
  };
  const redis={eval:vi.fn(evaluate)};
  const organizationId=randomUUID();
  const options={redis,organizationId,encryptionKey:randomBytes(32).toString('base64'),publicOrigin,allowedOrigin};
  const documents=createJadeDocuments(options);
  const input={organizationId,documentRef:randomUUID(),url};
  return {documents,options,rows,state,redis,input};
}

describe('Jade single-use billing document',()=>{
  it('redraws a leading hyphen or underscore to satisfy the operation receipt contract',async()=>{
    const {documents,input}=fixture();
    const allowed=randomBytes(32);
    allowed[0]=1;
    draws.push(Buffer.alloc(32,0xf8),Buffer.alloc(32,0xfc),allowed);
    try{
      const issued=await documents.issue(input);
      expect(issued).toBe(allowed.toString('base64url'));
      expect(issued).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{42}$/);
    }finally{draws.length=0}
  });

  it('stores only ciphertext and opaque identifiers, with a mandatory atomic ten-minute TTL',async()=>{
    const {documents,redis,input}=fixture();
    const reference=await documents.issue(input);
    expect(reference).toMatch(/^[\w-]{43}$/);
    expect(Buffer.from(reference,'base64url')).toHaveLength(32);
    const [script,write]=redis.eval.mock.calls[0]!;
    expect(script).toContain("'PX'");
    expect(script).toContain("'NX'");
    expect(write.arguments[1]).toBe('600000');
    for(const sensitive of [reference,url,input.documentRef,input.organizationId,'synthetic-value']){
      expect(JSON.stringify(write)).not.toContain(sensitive);
    }
    const results=await Promise.all([documents.consume(reference),documents.consume(reference)]);
    expect(results).toEqual([url,null]);
    const [take,read]=redis.eval.mock.calls[1]!;
    expect(take).toContain("'PTTL'");
    expect(take).toContain("'DEL'");
    expect(read.keys).toEqual(write.keys);
    expect(read.arguments).toEqual(['600000']);
  });

  it('does not allow another tenant or another document to claim a link',async()=>{
    const {documents,options,rows,input}=fixture();
    const other=createJadeDocuments({...options,organizationId:randomUUID()});
    const a=await documents.issue(input);
    expect(await other.consume(a)).toBeNull();
    const b=await documents.issue({...input,documentRef:randomUUID(),url:allowedOrigin+'/other'});
    const [one,two]=Array.from(rows.keys());
    rows.set(one!,rows.get(two!)!);
    expect(await documents.consume(a)).toBeNull();
    expect(await documents.consume(b)).toBe(allowedOrigin+'/other');
  });

  it('rejects modified, stale or unbounded values even if Redis returns data',async()=>{
    const {documents,rows,state,input}=fixture();
    let token=await documents.issue(input);
    const [key,value]=Array.from(rows.entries())[0]!;
    rows.set(key,value+'.');
    expect(await documents.consume(token)).toBeNull();
    token=await documents.issue(input);
    const [second,encoded]=Array.from(rows.entries())[0]!;
    rows.set(second,encoded.slice(0,-4)+'!'+encoded.slice(-3));
    expect(await documents.consume(token)).toBeNull();
    for(const ttl of [-1,0,600001]){
      state.remainingMs=ttl;
      expect(await documents.consume(await documents.issue(input))).toBeNull();
    }
    state.remainingMs=600_000;
    const clock=vi.spyOn(Date,'now').mockReturnValue(1700000000000);
    try{
      token=await documents.issue(input);
      clock.mockReturnValue(1700000600000);
      expect(await documents.consume(token)).toBeNull();
    }finally{clock.mockRestore()}
  });

  it('fails closed on invalid scope, URL, encryption key, origin or storage failure',async()=>{
    const {documents,redis,state,input,options}=fixture();
    for(const invalid of ['http://financeiro.example.test/',allowedOrigin+'.invalid/a',allowedOrigin+'@elsewhere.example.test/',
      'https://person@financeiro.example.test/a',allowedOrigin+'/a#data',allowedOrigin+'/a\nb','/relative']){
      await expect(documents.issue({...input,url:invalid})).rejects.toThrow('JADE_DOCUMENT_UNAVAILABLE');
    }
    await expect(documents.issue({...input,organizationId:randomUUID()})).rejects.toThrow('JADE_DOCUMENT_UNAVAILABLE');
    await expect(documents.issue({...input,documentRef:'invalid'})).rejects.toThrow('JADE_DOCUMENT_UNAVAILABLE');
    expect(redis.eval).not.toHaveBeenCalled();
    expect(()=>createJadeDocuments({...options,encryptionKey:'bad'})).toThrow();
    expect(()=>createJadeDocuments({...options,allowedOrigin:'https://localhost'})).toThrow();
    state.unavailable=true;
    await expect(documents.issue(input)).rejects.toThrow(/^JADE_DOCUMENT_UNAVAILABLE$/);
    expect(await documents.consume(randomBytes(32).toString('base64url'))).toBeNull();
  });

  it('does not consume on a preview, cross-site request, query, or malformed submission',async()=>{
    const {documents,input,redis}=fixture();
    const logs:string[]=[];
    const app=Fastify({logger:{stream:{write:(msg:string)=>{logs.push(msg)}}}});
    try{
      await registerJadeDocumentRoutes(app,documents);
      const reference=await documents.issue(input);
      const page=await app.inject({method:'GET',url:JADE_DOCUMENT_PATH});
      expect(page.statusCode).toBe(200);
      expect(page.headers['cache-control']).toContain('no-store');
      expect(page.headers['referrer-policy']).toBe('no-referrer');
      const policy=String(page.headers['content-security-policy']);
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).toContain("connect-src 'self'");
      expect(page.body).toContain('nonce="'+policy.match(/script-src 'nonce-([^']+)'/)![1]+'"');
      expect(page.body).toContain('location.hash');
      expect(page.body).toContain('history.replaceState');
      expect(page.body).toContain('event.isTrusted');
      expect(page.body.indexOf("addEventListener('click'")).toBeGreaterThan(0);
      expect(page.body.indexOf('fetch(')).toBeGreaterThan(page.body.indexOf("addEventListener('click'"));
      expect(page.body).not.toContain(url);
      expect(page.body).not.toContain(reference);
      const post={method:'POST' as const,url:JADE_DOCUMENT_PATH,headers:{origin:publicOrigin},payload:{reference}};
      expect((await app.inject({...post,headers:{origin:allowedOrigin}})).statusCode).toBe(403);
      expect((await app.inject({...post,headers:{}})).statusCode).toBe(403);
      expect((await app.inject({...post,url:JADE_DOCUMENT_PATH+'?reference='+reference})).statusCode).toBe(400);
      expect((await app.inject({...post,payload:{reference,extra:'test'}})).statusCode).toBe(400);
      expect((await app.inject({...post,payload:JSON.stringify(post.payload),headers:{origin:publicOrigin,'content-type':'text/plain'}})).statusCode).toBe(400);
      expect(redis.eval).toHaveBeenCalledTimes(1);
      const response=await app.inject(post);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({url});
      expect(response.headers['cache-control']).toContain('no-store');
      const replay=await app.inject(post);
      expect(replay.statusCode).toBe(410);
      expect(replay.body).not.toContain(url);
      expect(logs.join('')).not.toContain(reference);
      expect(logs.join('')).not.toContain('synthetic-value');
    }finally{await app.close()}
  });
});
