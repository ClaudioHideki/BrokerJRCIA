import {expect,it} from 'vitest';
import {projectFlowLab} from '../../../../packages/contracts/src/flow-lab.js';
import {walkGroupedDraft,type Sheet} from '../../../../packages/contracts/src/grouped-flow.js';

const mock=(sourceType:string,reviewFixture:unknown,extra:object={})=>({
  sourceType,trial:{op:'blocked'},reviewFixture,...extra
});
const diagram=(data:Record<string,unknown>,target='end'):Sheet=>({
  root:'node',nodes:[{id:'node',label:'',data},{id:'end',label:'',data:{trial:{op:'end'}}}],
  edges:[{source:'node',target,port:'review-1'}]
});
const simulate=(s:Sheet[],answers:string[]=[])=>walkGroupedDraft(s,answers).next().value;
it('waits for a billing choice and stops on an invalid or repeated issue request',()=>{
 const program=(sourceType:string,steps:string[][])=>({sourceType,trial:{op:'blocked'},reviewProgram:{steps}});
 const rows=[
   program('Script',[['set','cobrancas_planos','1 para a cobranca #7 - LAB'],['set','opcoes_cobrancas','["1 para a cobranca #7 - LAB"]']]),
   program('Text',[['render','Escolha {cobrancas_planos}']]),
   program('Script',[['billing','choose']]),
   mock('APIV2',{kind:'lookup',set:[['api_segunda_via_raw','{}']]})
 ];
 const sheets=projectFlowLab([{root:'n0',nodes:rows.map((data,i)=>({data,id:'n'+i,label:''})),
   edges:rows.map((_,i)=>({source:'n'+i,target:'n'+(i===3?1:i+1),port:'next'}))}]);
 expect(simulate(sheets)).toMatchObject({status:'waiting'});
 expect(simulate(sheets,['3'])).toMatchObject({status:'invalid',vars:{cobranca_escolha_valida:'false'}});
 expect(simulate(sheets,['1'])).toMatchObject({status:'waiting',vars:{id_cobranca:'7'}});
 expect(simulate(sheets,['1','1'])).toMatchObject({status:'blocked'});
});
it('normalizes the single review output of a rendered text only in the lab',()=>{
 const s=diagram({sourceType:'Text',trial:{op:'blocked'},reviewProgram:{steps:[['render','{name}']]}});
 expect(projectFlowLab([s])[0]?.edges[0]?.port).toBe('next');
 expect(s.edges[0]?.port).toBe('review-1');
});
it('projects a form only in a copy, blocks missing slots and validates input',()=>{
 const question={kind:'fields',fields:[{prompt:'Email',format:'email',variable:'mail'}]};
 const before=diagram(mock('RdStationInput',question));
 const s=projectFlowLab([before]);
 expect(simulate(s,['no'])).toMatchObject({status:'waiting',diagnostic:'email'});
 expect(simulate(s,['a@example.invalid'])).toMatchObject({status:'end',vars:{mail:'a@example.invalid'}});
 expect(simulate([before])).toMatchObject({status:'blocked'});
 const dynamic=diagram(mock('Form',{kind:'fields',fields:[{prompt:'{reply}',format:'text',variable:'answer'}]}));
 expect(simulate(projectFlowLab([dynamic]),['one'])).toMatchObject({status:'blocked',vars:{}});
});
it('gates an agent on a correlated lab receipt and captures the next reply once',()=>{
 const ref={n8nReview:{enabled:false,alias:'demo',operation:'AGENT'}};
 const data=mock('APIV2',{kind:'agent',prefix:'lab',encoded:false},ref);
 const s=diagram(data);
 s.nodes[1]!.data=mock('Form',{kind:'fields',fields:[{prompt:'{lab_mensagem}',format:'text',variable:'answer'}]});
 const receipt={root:'node',id:'node',alias:'demo',kind:'REPLY' as const};
 expect(simulate(projectFlowLab([s]))).toMatchObject({status:'blocked'});
 expect(()=>projectFlowLab([s],[{...receipt,root:'other'}])).toThrow();
 expect(()=>projectFlowLab([s],[receipt,receipt])).toThrow();
 expect(()=>projectFlowLab([s],[{...receipt,alias:'x'}])).toThrow();
 const projected=projectFlowLab([s],[receipt]);
 expect(simulate(projected)).toMatchObject({status:'waiting',trace:[{}, {text:'OK HML'}]});
 expect(simulate(projected,['again'])).toMatchObject({vars:{answer:'again'}});
 const again=diagram(data);
 again.nodes[1]!.data=s.nodes[1]!.data;
 again.edges.push({source:'end',target:'node',port:'next'});
 const loop=simulate(projectFlowLab([again],[receipt]),['next']);
 expect(loop).toMatchObject({status:'blocked',vars:{answer:'next'}});
 expect('trace' in loop&&loop.trace.length).toBe(3);
 expect(()=>projectFlowLab([diagram({...data,n8nReview:{...ref.n8nReview,enabled:true}})],[receipt])).toThrow();
});
it('accepts only explicit document markers and rejects malformed destinations',()=>{
 const form=diagram(mock('Form',{kind:'fields',fields:[{prompt:'Documento',variable:'doc',format:'cpf'}]}));
 const sheets=projectFlowLab([form]);
 expect(simulate(sheets,['LAB_CPF'])).toMatchObject({status:'end',vars:{doc:'LAB_CPF'}});
 expect(simulate(sheets,['123'])).toMatchObject({status:'blocked',vars:{}});
 const s=diagram(mock('APIV2',{kind:'lookup',set:[['answer','test']]}));
 expect(simulate(projectFlowLab([s]))).toMatchObject({status:'end',vars:{answer:'test'}});
 const wrong=diagram(mock('Text',{kind:'masked',preview:'raw link'}));
 expect(()=>projectFlowLab([wrong])).toThrow();
});
it('limits explicit decisions to the same sheet and leaves integrations inert',()=>{
 const gate={kind:'decision',cases:[['ok','==','SIM','end']],otherwise:'end'};
 expect(()=>projectFlowLab([diagram(mock('Conditional',{...gate,otherwise:'outside'}))])).toThrow();
 expect(simulate(projectFlowLab([diagram(mock('Conditional',gate))]))).toMatchObject({status:'blocked'});
 for(const sourceType of ['EMAIL','Image','Video','RdStationSubmitLead']){
  const s=diagram(mock(sourceType,{kind:'omit'}));
  expect(simulate(projectFlowLab([s]))).toMatchObject({status:'end'});
 }
 for(const sourceType of ['Script','APIV2','BotTransfer'])expect(()=>projectFlowLab([diagram(mock(sourceType,{kind:'omit'}))])).toThrow();
});
it('refuses unexpected fields, ambiguous edges and unsafe names',()=>{
 const fields=[{variable:'constructor',prompt:'!',format:'text'}];
 expect(()=>projectFlowLab([diagram(mock('Form',{kind:'fields',fields}))])).toThrow();
 const unsafe=diagram(mock('APIV2',{kind:'lookup',set:[['ok','yes']]},{url:'https://example.invalid'}));
 expect(()=>projectFlowLab([unsafe])).toThrow();
 const bad=diagram(mock('EMAIL',{kind:'omit'}));
 bad.edges.push({...bad.edges[0]!});
 expect(()=>projectFlowLab([bad])).toThrow();
});
it('does not let a review masquerade as a production receipt',()=>{
 const status=diagram(mock('APIV2',{kind:'receipt'},{n8nReview:{enabled:false,alias:'test',operation:'CANCEL'}}));
 status.edges=[];
 expect(simulate(projectFlowLab([status]))).toMatchObject({status:'blocked'});
 const receipt={root:'node',id:'node',alias:'test',kind:'BOT_ACTIVE' as const};
 expect(simulate(projectFlowLab([status],[receipt]))).toMatchObject({status:'end'});
 expect(()=>projectFlowLab([status],[{...receipt,kind:'HUMAN_ACTIVE'}])).toThrow();
});
