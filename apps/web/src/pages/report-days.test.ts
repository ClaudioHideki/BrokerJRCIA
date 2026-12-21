import { expect, it } from 'vitest';
import { reportDays } from './report-days.js';

it('keeps UTC endpoints inclusive and narrows the exported totals to the visible days',()=>{
  const days=['2026-12-01','2026-12-02','2026-12-03'].map((date,i)=>({
    date,incoming:10+i,outgoing:4,delivered:2,failed:i===1?1:0,unknown:i===2?1:0
  }));
  const result=reportDays(days,{from:'2026-12-02',to:'2026-12-03',state:'issues'});
  expect(result.daily).toEqual([days[1],days[2]]);
  expect(result.messages).toMatchObject({incoming:23,outgoing:8,delivered:4,failed:1,unknown:1});
  expect(reportDays(days,{from:'',to:'',state:'failed'}).daily).toEqual([days[1]]);
  expect(reportDays(days,{from:'',to:'',state:'uncertain'}).daily).toEqual([days[2]]);
  expect(reportDays(days,{from:'2026-12-03',to:'2026-12-01',state:'all'}).daily).toEqual([]);
});
