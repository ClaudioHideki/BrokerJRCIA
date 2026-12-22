import {expect,it} from 'vitest';
import {plan0104} from './upgrade-0098.js';

it('permits only the reviewed 0103 to 0104 step on an exact journal',()=>{
  const expected=Array.from({length:105},(_,i)=>({name:String(i),hash:String(i),createdAt:i}));
  expected[103]!.name='0103_meta_flow_waits';
  expected[104]!.name='0104_login_organization_share';
  const previous=expected.slice(0,104);
  expect(plan0104(expected,previous,['104'])).toBe('PENDING');
  expect(plan0104(expected,expected,['104'])).toBe('CURRENT');
  expect(()=>plan0104(expected,previous,['other'])).toThrow();
  expect(()=>plan0104(expected,previous.slice(0,103),['104'])).toThrow();
  expect(()=>plan0104(expected,[...previous,{hash:'other',createdAt:104}],['104'])).toThrow();
  expect(()=>plan0104([...expected,expected[104]!],previous,['104'])).toThrow();
});
