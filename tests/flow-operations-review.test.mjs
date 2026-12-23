import {it,expect} from 'vitest';
import {evaluateSupport,checkAudience,exerciseOperations} from '../scripts/operations/flow-operations-review.mjs';

it('keeps service desk and billing decisions isolated and blocks unknowns',()=>{
 const scope={organization:'LAB',account:'HML',contact:'TEST',verified:true};
 const answer={...scope,found:true,duplicate:false,authorized:true};
 expect(evaluateSupport(scope,'support',answer)).toBe('PREPARE_TICKET');
 expect(evaluateSupport(scope,'support',{...answer,duplicate:true})).toBe('EXISTING_TICKET');
 expect(evaluateSupport(scope,'support',{...answer,duplicate:undefined})).toBe('RECONCILE');
 expect(evaluateSupport(scope,'billing',answer)).toBe('PREVIEW_COPY');
 for(const key of ['organization','account','contact','verified']){
  expect(evaluateSupport(scope,'billing',{...answer,[key]:'other'})).toBe('BLOCKED');
 }
 expect(evaluateSupport(scope,'billing',{...answer,authorized:false})).toBe('BLOCKED');
 expect(evaluateSupport(scope,'billing',null)).toBe('RECONCILE');
 expect(evaluateSupport(scope,'billing',{...answer,found:false})).toBe('NO_MATCH');
});
it('distinguishes an explicit negative response from an unavailable eligibility provider',()=>{
 expect(checkAudience({caseId:'LAB',eligible:false},'LAB')).toBe('INELIGIBLE');
 expect(checkAudience({caseId:'LAB',eligible:true},'LAB')).toBe('ELIGIBLE');
 for(const r of [null,{},'SIM',{caseId:'OTHER',eligible:true},{caseId:'LAB',eligible:'false'},
  {caseId:'LAB',eligible:true,error:true}])expect(checkAudience(r,'LAB')).toBe('RECONCILE');
});
it('checks the seven synthetic agent and receipt contracts and holds duplicate or cross-company turns',()=>{
 expect(exerciseOperations()).toEqual({agents:5,callbacks:2,duplicate:7,wrongScope:7,support:4,billing:4,eligibility:3,network:0});
});
