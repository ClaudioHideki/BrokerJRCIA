import {afterEach,expect,it,vi} from 'vitest';
import type {TenantTransaction} from '../../src/db/tenant-transaction.js';
import {assertHandoffBinding} from '../../src/modules/attendance/handoff-binding.js';
import {AttendanceError} from '../../src/modules/attendance/types.js';

const root='11111111-1111-4111-8111-111111111111',child='22222222-2222-4222-8222-222222222222';
const node=(id:string,type:string,data:Record<string,unknown>={})=>({id,type,label:id,position:{x:0,y:0},data});
function binding(nested:boolean,jade:boolean){
  const query=vi.fn(async(sql:string,args:unknown[])=>{
    if(!sql.includes('SELECT graph FROM automation_versions'))throw new Error('unexpected query');
    const step=nested&&args[1]===root
      ?node('child','subflow',{automationId:child,version:2})
      :jade?node('issue_identity','http',{jadeConfigVersion:1,operation:'ISSUE'}):node('lookup','http');
    const graph={nodes:[node('start','start'),step,node('end','end')],edges:[
      {id:'a',source:'start',target:step.id,port:'next'},
      {id:'b',source:step.id,target:'end',port:step.type==='http'?'success':'next'},
    ]};
    return {rows:[{graph}]};
  });
  return {query,activate:()=>assertHandoffBinding({query} as unknown as TenantTransaction,'org','channel',root,1)};
}

afterEach(()=>vi.unstubAllEnvs());
it.each([false,true])('refuses unconfigured Jade at common admission (nested=%s)',async nested=>{
  vi.stubEnv('JADE_NATIVE_CONFIG_JSON',undefined);
  const test=binding(nested,true);
  const result=test.activate();
  await expect(result).rejects.toBeInstanceOf(AttendanceError);
  await expect(result).rejects.toMatchObject({code:'JADE_NATIVE_SCOPE_REQUIRED',statusCode:409});
  expect(test.query).toHaveBeenCalledTimes(nested?2:1);
});
it('admits ordinary HTTP subflows without a Jade scope or extra reads',async()=>{
  vi.stubEnv('JADE_NATIVE_CONFIG_JSON',undefined);
  const test=binding(true,false);
  await expect(test.activate()).resolves.toBeUndefined();
  expect(test.query.mock.calls.map(([,args])=>args)).toEqual([['org',root,1],['org',child,2]]);
});
