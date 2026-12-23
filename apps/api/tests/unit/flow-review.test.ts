import {it,expect} from 'vitest';
import {walkGroupedDraft,readRule as readGroupedRule} from '../../../../packages/contracts/src/grouped-flow.js';
import {runReview} from '../../../../packages/contracts/src/flow-review.js';

const turn={hours:true,stamp:'20260302183010',event:'e1',contact:'LAB'};
const run=(steps:unknown[],vars:Record<string,string>={})=>runReview({steps},vars,turn);
it('routes ordered conditions only on known values, with one edge per port',()=>{
  const cases=[['answer','==','A','ok'],['answer','contains','A','later']];
  const runRoute=(answer:string,branches:unknown=cases)=>{
    const nodes=[
      {id:'root',label:'input',data:{trial:{op:'capture',variable:'answer'}}},
      {id:'check',label:'test',data:{sourceType:'Conditional',trial:{op:'blocked'},reviewBranches:{cases:branches,otherwise:'other'}}},
      ...['ok','later','other'].map(id=>({id,label:id,data:{trial:{op:'end'}}}))
    ];
    const edges=[{source:'root',target:'check',port:'next'},...['ok','later','other'].map(port=>({source:'check',target:port,port}))];
    const result=walkGroupedDraft([{root:'root',nodes,edges}],[answer]).next();
    return result.done?result.value.trace.at(-1)?.id:'';
  };
  expect(runRoute('A')).toBe('ok');
  expect(runRoute('BA')).toBe('later');
  expect(runRoute('B')).toBe('other');
  expect(runRoute('B',[['absent','!=','X','ok']])).toBe('check');
  expect(runRoute('2',[['answer','>','0','ok']])).toBe('ok');
  expect(runRoute('2a',[['answer','>','0','ok']])).toBe('check');
});
it('renders a single pass and refuses incomplete or unresolved messages',()=>{
  const steps=[['render','Hello {user}, {topic}']];
  expect(run(steps,{user:'A',topic:'B'})?.text).toBe('Hello A, B');
  expect(run(steps,{user:'A'})).toBeUndefined();
  expect(run(steps,{user:'A',topic:'$$unresolved$$'})).toBeUndefined();
  expect(run(steps,{user:'{topic}',topic:'B'})?.text).toBe('Hello {topic}, B');
  expect(run([['render','{constructor}']],{})).toBeUndefined();
});
it('checks money labels without accepting arbitrary interpolations',async()=>{
  const {translateReviewedScript:f}=await import('../../src/modules/automations/flow-script-import.js');
  const s='const response={updateVariables:[{"v":"Até R$ 100.000"}]};done(response);';
  expect(f(s)).toEqual({op:'set',variable:'v',value:'Até R$ 100.000'});
  expect(f(s.replace('R$ 100.000','R$$raw$$'))).toBeUndefined();
});
it('uses original inputs for a complete turn, never partial writes or inherited names',()=>{
  const input={q:' hi ',a:'prev'};
  const steps=[['event','type','q'],['copy','old','a'],['set','a',''],['protocol','key','P']];
  expect(run(steps,input)?.vars).toEqual({type:'MESSAGE',old:'prev',a:'',key:'P20260302183010'});
  expect(run([...steps,['encode','bad','absent']],input)).toBeUndefined();
  expect(input.a).toBe('prev');
  for(const s of [[['set','constructor','X']],[['set','token','X']],[['copy','r','toString']],[['set','a',''],['set','a','1']],[['url','x','y']],Array(101).fill(['set','a','1'])])
    expect(run(s)).toBeUndefined();
});
it('reuses open sessions, isolates closed sessions, and keeps replay identities stable',()=>{
  const steps=[['resume','id','state','trial'],['id','msg','turn']];
  expect(run(steps,{id:'open'})?.vars.id).toBe('open');
  const closed=run(steps,{id:'open',state:' closed '});
  expect(closed?.vars.id).toBe('trial-e1');
  expect(closed?.vars.msg).toBe('turn-e1');
  expect(runReview({steps},{},{...turn,event:'e2'})?.vars.msg).not.toBe(closed?.vars.msg);
  expect(run(steps)).toEqual(closed);
});
it('normalizes text, restricts routing, suppresses ignored replies and strips DDI',()=>{
  const steps=[['summary','s','text'],['queue','q','area',[['A','one'],['B','two']]],['emit','uri','act','IGNORE'],['phone','national','valid']];
  const vars={text:' abc <br/>x\\n\\n\\nz ',area:' b ',q:'unexpected',uri:'ok%20a',act:'IGNORE'};
  const result=runReview({steps},vars,{...turn,contact:'55'+'1'.repeat(11)});
  expect(result).toEqual({vars:{s:'abc\nx\n\nz',q:'two',national:'1'.repeat(11),valid:'SIM'},text:''});
  expect(run(steps,{...vars,act:'OK'})?.text).toBe('ok a');
  expect(run([['split','q','uri','again']],{uri:'bad%xx'})?.vars.q).toBe('again');
});
it('runs only as a provisional review on a blocked script, without HTTP or fallback',()=>{
  const data={sourceType:'Script',reviewProgram:{steps:[['set','x','OK']]},trial:{op:'blocked'}};
  const walk=(d:Record<string,unknown>)=>walkGroupedDraft([{root:'a',nodes:[{id:'a',label:'',data:d},{id:'b',label:'',data:{trial:{op:'end'}}}],edges:[{source:'a',target:'b',port:'next'}]}],[]).next().value;
  expect(walk(data)).toMatchObject({status:'end',provisional:true,vars:{x:'OK'}});
  for(const d of [{...data,scriptV1:{}},{...data,forwardService:'A'},{...data,sourceType:'APIV2'},{...data,reviewProgram:{steps:[]}}])
    expect(walk(d)).toMatchObject({status:'blocked',vars:{}});
  expect(readGroupedRule({trial:{op:'review',program:data.reviewProgram}})).toBeUndefined();
});
