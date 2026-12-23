import {expect,it} from 'vitest';
import {runFlowScript} from '@jrc/contracts';
import {translateReviewedScript} from '../../src/modules/automations/flow-script-import.js';

const assignment=(key:string,text:string)=>'const response = {updateVariables: [{"'+key+'": '+text+'},]}; done(response);';
it('converts single assignments, last answer and genuine empty completions',()=>{
  expect(translateReviewedScript(assignment('team','"finance"'))).toEqual({op:'set',variable:'team',value:'finance'});
  expect(translateReviewedScript(assignment('reply','"$$global.lastAnswer$$"'))).toEqual({op:'template',variable:'reply',template:'{{message}}',transform:'none'});
  expect(translateReviewedScript('// only complete\ndone();')).toEqual({op:'next'});
});
it('does not guess a missing choice or renumber sparse switches',()=>{
  const source='const lastAnswer="$$global.lastAnswer$$"\nvar last_message=""\nswitch(lastAnswer){case "2":last_message="B"; break; default:last_message=lastAnswer}\nconst response={messages:[],updateVariables:[{"reply":last_message},]};done(response);';
  const rule=translateReviewedScript(source);
  expect(rule?.op).toBe('translate');
  if(rule?.op==='translate'){
    for(const [from,to] of [['1','1'],['2','B'],['3','3'],['02','02']] as const)
      expect(runFlowScript(rule,from,'','')).toBe(to);
  }
});
it('accepts a contact envelope only when both fields and the output agree',()=>{
  const s='let ctx=new Object(); ctx.destination="$$destino$$"; ctx.contact="$$global.contactnumber$$"; ctx=JSON.stringify(ctx); const response={updateVariables:[{"context":ctx}]};done(response);';
  expect(translateReviewedScript(s)).toEqual({op:'context',variable:'context'});
  for(const other of [s.replace('ctx.contact','other.contact'),s.replace('ctx.contact','ctx.data'),s.replace('ctx=JSON','ctx.more=1;ctx=JSON')])expect(translateReviewedScript(other)).toBeUndefined();
});
it('refuses extra instructions, credentials and malformed input',()=>{
  for(const code of [assignment('value','"x"')+' send();',assignment('password','"x"'),assignment('name','"$$other$$"'),
    assignment('name','"https://example.invalid"'),assignment('constructor','"X"'),'done({});','done(); doMore();','*'.repeat(40001)])
    expect(translateReviewedScript(code)).toBeUndefined();
});
