import {expect,it} from 'vitest';
import {resolvedHandoffProof} from '../../src/modules/attendance/resolved-handoff.js';
const expected={accountId:7,inboxId:9,remoteId:51,contactId:41,remoteUpdatedAt:200};
const canonical={id:51,account_id:7,inbox_id:9,status:'resolved',updated_at:200,meta:{sender:{id:41}}};
it('accepts only an exactly correlated canonical resolved observation',()=>{
 expect(resolvedHandoffProof(expected,canonical)).toBe(true);
});
it.each([{...canonical,id:52},{...canonical,account_id:8},{...canonical,inbox_id:10},
 {...canonical,status:'open'},{...canonical,status:'pending'},{...canonical,updated_at:201},
 {...canonical,updated_at:199},{...canonical,meta:{sender:{id:42}}}, {...canonical,updated_at:undefined}])(
 'does not retire an unresolved, newer or unrelated operation',value=>expect(resolvedHandoffProof(expected,value)).toBe(false));
