import {it,expect} from 'vitest';
import {checkPaths, verifyOptions, minuteCoverage, createQueueReview} from '../scripts/operations/flow-route-review.mjs';

it('follows group entries and explicit jumps once, keeping unrelated and disconnected nodes out',()=>{
 const map=[
  {id:'root',nodes:['start','sub','skip'],edges:[['start','sub']],jumps:[]},
  {id:'sub',nodes:['start','jump','unused'],edges:[['start','jump']],jumps:[['jump','root','start'],['unused','root','skip']]},
 ];
 expect(checkPaths(map)).toEqual([[true,true,false],[true,true,false]]);
 expect(()=>checkPaths([...map,map[0]])).toThrow();
 expect(()=>checkPaths([{...map[0],jumps:[['sub','wrong','start']]}])).toThrow();
});
it('requires exactly one destination per option and never falls back to array position',()=>{
 expect(verifyOptions(['a','b'],[['b','two'],['a','one']])).toEqual(['one','two']);
 for(const bad of [[['a','two']],[['a','one'],['a','two']],[['a','one'],['b','two'],['c','extra']],[['a',''],['b','two']]]){
  expect(verifyOptions(['a','b'],bad)).toBeNull();
 }
 expect(verifyOptions(['a','a'],[['a','one'],['a','one']])).toBeNull();
});
it('measures each minute with strict boundaries and separates independent conditions from conjunction',()=>{
 expect(minuteCoverage([['>',540],['<',1080]],'any')).toEqual({matched:1440,overlap:539,atStart:true,atEnd:true});
 expect(minuteCoverage([['>',540],['<',1080]],'all')).toEqual({matched:539,overlap:539,atStart:false,atEnd:false});
 expect(minuteCoverage([['<',540],['>',1080]],'any').matched).toBe(899);
 expect(()=>minuteCoverage([['=',0]],'any')).toThrow();
});
const scope={organization:'org',channel:'box',session:'session',queue:'queue',request:'ref',operation:'context'};
it('requires a matching reservation and a confirmed receipt before releasing one simulated route',()=>{
 const review=createQueueReview(scope);
 for(const key of Object.keys(scope))expect(review({...scope,[key]:'other'},'accepted')).toBe('BLOCK');
 expect(review(scope,'queued')).toBe('WAIT');
 expect(review(scope,'timeout')).toBe('RECONCILE');
 expect(review(scope,'queued')).toBe('RECONCILE');
 expect(review(scope,'accepted')).toBe('CONTINUE_ONCE');
 expect(review(scope,'accepted')).toBe('DUPLICATE');
 expect(review(scope,'rejected')).toBe('RECONCILE');
 expect(review(scope,'accepted')).toBe('DUPLICATE');
});
it('keeps refused, incomplete and malformed receipts out of the active route',()=>{
 expect(()=>createQueueReview({...scope,session:''})).toThrow();
 const review=createQueueReview(scope);
 expect(review({...scope,url:'untrusted'},'accepted')).toBe('BLOCK');
 expect(review(scope,'ok')).toBe('BLOCK');
 expect(review(scope,'rejected')).toBe('STOP');
 expect(review(scope,'accepted')).toBe('RECONCILE');
});
