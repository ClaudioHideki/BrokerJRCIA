import {expect,it} from 'vitest';
import {assign,startSession,trialFor,type Session,type Voice} from './voice-trial.js';

type Fields=Voice['values'];
const voice=(code:number,values:Fields):Voice=>({id:'JRC-'+String(code).padStart(3,'0'),values,keys:[]});
function simulate(code:number,values:Fields,action='ok',input='',session=startSession()) {
 const trial=trialFor(voice(code,values),session);
 if(typeof trial==='string')throw new Error(trial);
 expect(trial.actions,voice(code,values).id).toHaveProperty(action);
 return trial.run(action,input);
}
const read=(s:Session)=>s.variables.get('saida');
const output={variable:'saida'};

it('JRC-085 isolates a copied list, scalar types and a null assignment between two runs',()=>{
 const previous=startSession();
 const next=simulate(85,{...output,value:'[0,true,null,"02"]'},'ok','',previous);
 expect(read(next.session)).toEqual([0,true,null,'02']);
 expect(read(previous)).toBeUndefined();
 expect(read(startSession())).toBeUndefined();
 expect(read(simulate(85,{...output,value:'null'}).session)).toBeNull();
 expect(simulate(85,{...output,value:'{{missing}}'}).port).toBe('issue');
});
it.each([
 ['Igual','1',1,'no'],['Diferente',null,'1','no'],['Maior',10,2,'yes'],['Menor','1','2','no'],
 ['Contém','fila azul','azul','yes'],['Igual',true,true,'yes'],
] as const)('JRC-087 compares %s with typed operands %s and %s',(compare,a,b,port)=>{
 const session=assign(assign(startSession(),'a',a),'b',b);
 expect(simulate(87,{field:'{{a}}',other:'b',compare},'ok','',session).port).toBe(port);
});
it('JRC-086 does not route a missing fixed comparison as a positive match',()=>{
 expect(simulate(86,{field:'ausente',compare:'Diferente',value:'x'}).port).toBe('no');
});
it.each([
 ['2026-12-29T00:59','closed'],['2026-12-29T01:00','open'],['2026-12-29T04:59','open'],
 ['2026-12-29T05:00','closed'],['2026-12-30T01:00','closed'],['2026-02-30T02:00','issue']
])('JRC-088 respects overnight shift boundaries at %s UTC',(clock,port)=>{
 const hours={timezone:'America/Sao_Paulo',days:'Segunda-feira',start:'22:00',end:'02:00'};
 expect(simulate(88,hours,'ok',clock).port).toBe(port);
});
it('JRC-095 reads one-based positions, removes exactly one item and guards bad positions',()=>{
 const first=assign(startSession(),'lista',['a','b','c']);
 const fields={source:'lista',...output,value:'2'};
 expect(read(simulate(95,{...fields,operation:'Buscar'},'ok','',first).session)).toBe('b');
 const next=simulate(95,{...fields,operation:'Remover'},'ok','',first);
 expect(next.session.variables.get('lista')).toEqual(['a','c']);
 expect(first.variables.get('lista')).toEqual(['a','b','c']);
 expect(simulate(95,{...fields,operation:'Remover',value:'0'},'ok','',next.session).port).toBe('error');
});
it('JRC-091 consumes only mapped inputs and returns one synthetic result to the parent',()=>{
 const before=assign(assign(startSession(),'cor','azul'),'privado',12);
 const fields={group:'sub',inputs:'cor',...output};
 const after=simulate(91,fields,'ok','retorno',before);
 expect(after.port).toBe('success');
 expect([...after.session.variables]).toEqual([['cor','azul'],['privado',12],['saida','retorno']]);
 expect(simulate(91,{...fields,inputs:'outra'},'ok','retorno',before).port).toBe('error');
});
it('JRC-092 emits no log contents and JRC-093 stays outside the sequence',()=>{
 const log=simulate(92,{description:'Privado',value:'{{fala}}'});
 expect(log.port).toBe('next');
 expect(log.event).not.toMatch(/Privado|fala/);
 const note=simulate(93,{description:'Privado'});
 expect(note.port).toBe('stop');
 expect(note.event).not.toContain('Privado');
});
it('JRC-094 arbitrates AI and human requests for one authorized return per destination',()=>{
 const fields={line:'teste',destination:'destino',...output};
 expect(simulate(94,fields,'denied').port).toBe('error');
 const first=simulate(94,fields,'ok');
 expect(first.port).toBe('success');
 expect(simulate(94,fields,'human','',first.session).port).toBe('stop');
 expect(simulate(94,{...fields,destination:'outro'},'human','',first.session).port).toBe('success');
});
it('JRC-096 applies only the selected allowed cost center',()=>{
 const fields={center:'centro'};
 const approved=simulate(96,fields);
 expect(approved.port).toBe('next');
 expect(approved.session.center).toBe('centro');
 const refused=simulate(96,{center:'outro'},'denied','',approved.session);
 expect(refused.port).toBe('error');
 expect(refused.session.center).toBe('centro');
});
it.each([
 ['ok','agendada',0],['answered','concluída',7],['revoked','cancelada',0],['exhausted','esgotada',21],
] as const)('JRC-098 and JRC-099 preserve the %s schedule without another attempt',(action,status,seconds)=>{
 const fields={queue:'teste',reference:'agenda'};
 const result=simulate(98,{...fields,attempts:'3',seconds:'7'},action);
 expect(result.seconds).toBe(seconds);
 const lookup=simulate(99,{...fields,...output},'ok','',result.session);
 expect(read(lookup.session)).toBe(status);
 expect(lookup.session.redials).toEqual(result.session.redials);
 expect(simulate(99,{...fields,reference:'outra'},'ok','',result.session).port).toBe('error');
});
it('JRC-135 limits a transferred context to explicitly allowed variables and breaks loops',()=>{
 const before=assign(assign(startSession(),'cor','azul'),'privado',12);
 const fields={group:'outra',inputs:'{{cor}}'};
 const next=simulate(135,fields,'ok','',before);
 expect([...next.session.variables]).toEqual([['cor','azul']]);
 expect(simulate(135,fields,'ok','',next.session).port).toBe('stop');
});

const integration={service:'Teste',...output};
const api={...integration,method:'GET',path:'/estado',responsePath:'pedido.pago',seconds:'6'};
it('JRC-100 maps only the selected scalar, including false, and separates a read timeout from an uncertain write',()=>{
 const reply=simulate(100,api,'ok','{"pedido":{"pago":false},"interno":42}');
 expect(reply.port).toBe('success');
 expect([...reply.session.variables]).toEqual([['saida',false]]);
 expect(simulate(100,api,'ok','{"pedido":{"pago":[]}}').port).toBe('error');
 expect(simulate(100,api,'ok','{}').port).toBe('error');
 expect(simulate(100,api,'timeout')).toMatchObject({port:'timeout',seconds:6});
 expect(simulate(100,{...api,method:'POST'},'timeout').port).toBe('stop');
 expect(simulate(100,api,'late','{"pedido":{"pago":true}}').port).toBe('stop');
});
it('JRC-100 rejects inherited field paths, credentials, stale outputs and an invalid method',()=>{
 for(const change of [{responsePath:'constructor.name'},{method:'CUSTOM'},{path:'/../chamado'}])
  expect(typeof trialFor(voice(100,{...api,...change}),startSession())).toBe('string');
 const before=assign(startSession(),'saida','anterior');
 const rejected=simulate(100,api,'ok','{"password":"ignorar"}',before);
 expect(rejected.port).toBe('issue');
 expect(rejected.event).not.toContain('ignorar');
 expect(read(simulate(100,api,'error','',before).session)).toBeUndefined();
});
it('JRC-101 requires the simulated signature and deduplicates the final event regardless of the next reason',()=>{
 const fields={service:'webhook',path:'/fim'};
 expect(simulate(101,fields,'unsigned').port).toBe('error');
 const first=simulate(101,fields,'ok');
 expect(first.port).toBe('success');
 expect(simulate(101,fields,'abandoned','',first.session).port).toBe('stop');
});
const sms={...integration,destination:'alvo',speech:'Texto sintético'};
it('JRC-102 simulates consent, authorized delivery and refusal without terminating the call',()=>{
 expect(read(simulate(102,sms).session)).toBe(true);
 for(const action of ['denied','error'])expect(simulate(102,sms,action).port).toBe('error');
 expect(simulate(102,sms,'timeout').port).toBe('stop');
});
const template={...integration,language:'pt-BR',template:'aviso',destination:'teste'};
it('JRC-103 blocks paused templates and unresolved bindings even when approval was selected',()=>{
 const fields={...template,payload:'{{nome}}'};
 expect(simulate(103,fields,'paused').port).toBe('error');
 expect(simulate(103,fields,'language').port).toBe('error');
 expect(simulate(103,fields).port).toBe('error');
 expect(read(simulate(103,fields,'ok','',assign(startSession(),'nome','Teste')).session)).toBe(true);
});
it('JRC-104 takes one eligible abandonment but blocks a completed call or another event',()=>{
 const done=simulate(104,template,'completed');
 expect(done.port).toBe('error');
 const abandoned=simulate(104,template);
 expect(abandoned.port).toBe('success');
 expect(simulate(104,template,'ok','',abandoned.session).port).toBe('stop');
});
it.each([106,107])('JRC-%i requires both the digital queue and a correlation before confirming a handoff',code=>{
 const fields={...(code===106?template:sms),queue:'suporte'};
 expect(simulate(code,fields).port).toBe('issue');
 expect(simulate(code,fields,'denied').port).toBe('error');
 expect(simulate(code,fields,'unlinked').port).toBe('error');
 const receipt=simulate(code,fields,'ok','conversa-local');
 expect(read(receipt.session)).toBe('conversa-local');
 expect(receipt.event).not.toContain('conversa-local');
});
const model={...integration,model:'Fictício',prompt:'Classificar',source:'Quero suporte',seconds:'3'};
it('JRC-105 uses the submitted answer, discards it on timeout and never sends the prompt',()=>{
 const next=simulate(105,model,'ok','suporte');
 expect(read(next.session)).toBe('suporte');
 expect(next.event).not.toMatch(/suporte|Classificar/);
 const timed=simulate(105,model,'timeout','resposta',next.session);
 expect(timed).toMatchObject({port:'timeout',seconds:3});
 expect(read(timed.session)).toBeUndefined();
});
it('JRC-108 validates the selected response format before using the result',()=>{
 expect(read(simulate(108,model,'ok','{"resposta":"resolvido"}').session)).toBe('resolvido');
 for(const text of ['{"resposta":false}','texto','{}'])expect(simulate(108,model,'ok',text).port).toBe('error');
 expect(simulate(108,model,'error').port).toBe('error');
});

const recorded={audio:'Abertura',language:'pt-BR'};
const spoken={speech:'Como ajudar?',voice:'Voz de teste',language:'pt-BR'};
it.each([113,114])('JRC-%i keeps only the caller transcription and allows a retry after noise',code=>{
 const fields={...(code===113?recorded:spoken),...output,seconds:'4',attempts:'2'};
 expect(simulate(code,fields,'noise').port).toBe('retry');
 expect(simulate(code,fields,'silence')).toMatchObject({port:'retry',seconds:4});
 expect(simulate(code,{...fields,attempts:'1'},'silence').port).toBe('timeout');
 expect(simulate(code,{...fields,attempts:'1'},'noise').port).toBe('error');
 const answer=simulate(code,fields,'ok','Fala confidencial');
 expect(read(answer.session)).toBe('Fala confidencial');
 expect(answer.event).not.toContain('Fala confidencial');
 expect(simulate(code,fields,'late').port).toBe('stop');
});
it.each([115,116,117,118,121,122])('JRC-%i checks the model classification, available media and allowed action',code=>{
 const fields={...model,...(code%2?recorded:spoken)};
 const valid='{"intencao":"vendas","acao":"responder","resposta":"Bem-vindo"}';
 expect(read(simulate(code,fields,'ok',valid).session)).toBe('vendas');
 for(const invalid of ['{"intencao":"vendas","acao":"apagar"}','{"intencao":[]}','{}','texto']){
  expect(simulate(code,fields,'ok',invalid).port).toBe('error');
 }
 expect(simulate(code,fields,'media').port).toBe('error');
 expect(simulate(code,fields,'ambiguous').port).toBe('error');
 expect(simulate(code,fields,'late').port).toBe('stop');
 if(!(code%2))expect(simulate(code,fields,'ok','{"intencao":"vendas"}').port).toBe('error');
});
it.each([119,120])('JRC-%i matches the synthetic turn or session and drops unrelated or late replies',code=>{
 const fields={...integration,assistant:'Assistente',source:'teste',reference:'local'};
 expect(read(simulate(code,fields,'ok','{"referencia":"local","intencao":"vendas"}').session)).toBe('vendas');
 expect(simulate(code,fields,'ok','{"referencia":"outra","intencao":"vendas"}').port).toBe('error');
 expect(simulate(code,fields,'ok','{"referencia":"local"}').port).toBe('error');
 expect(simulate(code,fields,'late').port).toBe('stop');
});
const agent={...model,assistant:'Assistente'};
it('JRC-123 isolates the current answer and cancels a turn on a new question',()=>{
 const first=simulate(123,agent,'ok','A');
 const second=simulate(123,agent,'ok','B');
 expect(read(first.session)).toBe('A');
 expect(read(second.session)).toBe('B');
 const interrupted=simulate(123,agent,'interrupted','C',first.session);
 expect(interrupted.port).toBe('retry');
 expect(read(interrupted.session)).toBe('A');
});
it('JRC-126 checks Pro availability and the session budget before accepting a new answer',()=>{
 const fields={...agent,budget:'4'};
 const response='{"resposta":"pronto","custo":3}';
 const first=simulate(126,fields,'ok',response);
 expect(read(first.session)).toBe('pronto');
 expect(simulate(126,fields,'ok',response,first.session).port).toBe('error');
 expect(simulate(126,fields,'ok','{"resposta":"pronto","custo":-1}').port).toBe('error');
 expect(simulate(126,fields,'denied').port).toBe('error');
 expect(simulate(126,fields,'interrupted').port).toBe('retry');
});
it.each([124,127])('JRC-%i routes one exit reason and ignores duplicate or late returns',code=>{
 const fields={...output,reference:'local',source:'retorno'};
 const first=simulate(code,fields,'ok','transferido');
 expect(read(first.session)).toBe('transferido');
 expect(first.port).toBe('success');
 expect(simulate(code,fields,'ok','resolvido',first.session).port).toBe('stop');
 expect(simulate(code,fields,'ok','falha').port).toBe('error');
 expect(simulate(code,fields,'late').port).toBe('stop');
});
it.each([125,128])('JRC-%i accepts one private note per session only for an authorized team',code=>{
 const fields={...output,reference:'local',prompt:'Resumir'};
 const content=code===125?'Nota de teste':'{"confirmado":"feito","pendente":"revisar"}';
 const saved=simulate(code,fields,'ok',content);
 expect(saved.port).toBe('success');
 expect(saved.event).not.toMatch(/Nota de teste|feito|revisar/);
 expect(simulate(code,fields,'denied',content).port).toBe('error');
 expect(simulate(code,fields,'ok',content,saved.session).port).toBe('stop');
 if(code===128)expect(simulate(code,fields,'ok','{"confirmado":"feito"}').port).toBe('error');
});

const queue={...integration,queue:'Suporte',seconds:'8'};
it.each([129,130,132])('JRC-%i allows fallback on refusal but never accepts a second queue after confirmation',code=>{
 const first=simulate(code,queue,'ok',code===132?'interacao':'');
 expect(first.port).toBe('success');
 expect(read(first.session)).toBe(code===132?'interacao':'Suporte');
 expect(simulate(129,{queue:'outra'},'ok','',first.session).port).toBe('stop');
 for(const action of ['denied','error'])expect(simulate(code,queue,action).port).toBe('error');
 expect(simulate(code,queue,'timeout')).toMatchObject({port:'timeout',seconds:8});
 if(code===132)expect(simulate(code,queue,'ok','').port).toBe('issue');
});
it('JRC-131 distinguishes an empty queue from an unavailable provider or a malformed count',()=>{
 expect(read(simulate(131,queue,'ok','0').session)).toBe(0);
 expect(read(simulate(131,queue,'ok','2').session)).toBe(2);
 expect(simulate(131,queue,'ok','-1').port).toBe('error');
 expect(simulate(131,queue,'error').port).toBe('error');
});
it('JRC-133 scopes Omni status to an authorized service',()=>{
 const fields={...integration,reference:'servico'};
 expect(read(simulate(133,fields,'ok','ativo').session)).toBe('ativo');
 const other=simulate(133,fields,'denied','ativo');
 expect(other.port).toBe('error');
 expect(read(other.session)).toBeUndefined();
});
it('JRC-134 separates busy, refused and dropped call outcomes from extension transfer',()=>{
 const fields={line:'teste',destination:'ramal',...output};
 expect(simulate(134,fields).port).toBe('success');
 const busy=simulate(134,fields,'busy');
 const refused=simulate(134,fields,'refused');
 expect(busy.port).toBe('error');
 expect(refused.port).toBe('error');
 expect(busy.event).not.toBe(refused.event);
 expect(simulate(134,fields,'dropped').port).toBe('stop');
});
it('JRC-136 keeps SIP REFER pending until a separate completion, with explicit failure and uncertainty',()=>{
 const fields={destination:'ramal',...output};
 const pending=simulate(136,fields);
 expect(pending.port).toBe('retry');
 expect(read(pending.session)).toBeUndefined();
 const rejected=simulate(136,fields,'error','',pending.session);
 expect(rejected.port).toBe('error');
 expect(simulate(136,fields,'ok','',rejected.session).port).toBe('retry');
 expect(simulate(136,{...fields,destination:'outro'},'ok','',pending.session).port).toBe('retry');
 expect(simulate(136,fields,'timeout','',pending.session).port).toBe('stop');
 const confirmed=simulate(136,fields,'ok','',pending.session);
 expect(confirmed.port).toBe('success');
 expect(read(confirmed.session)).toBe(true);
});
it.each([137,141])('JRC-%i returns only the selected status after simulated identity confirmation',code=>{
 const fields={...integration,ticket:'referência'};
 const confirmed=simulate(code,fields,'ok','Em tratamento');
 expect(read(confirmed.session)).toBe('Em tratamento');
 expect(confirmed.event).not.toContain('Em tratamento');
 const denied=simulate(code,fields,'denied','restrito',confirmed.session);
 expect(denied.port).toBe('error');
 expect(read(denied.session)).toBeUndefined();
});
it.each([138,142])('JRC-%i waits for a protocol and guards duplicate writes and drops',code=>{
 const fields={...integration,requester:'teste',subject:'Ajuda',description:'Falha fictícia'};
 expect(simulate(code,fields).port).toBe('issue');
 const first=simulate(code,fields,'ok','ABC');
 expect(read(first.session)).toBe('ABC');
 expect(simulate(code,fields,'ok','outro',first.session).port).toBe('stop');
 for(const action of ['timeout','dropped','pending']){
  const uncertain=simulate(code,fields,action,'sem confirmação');
  expect(uncertain.port).toBe('stop');
  expect(read(uncertain.session)).toBeUndefined();
 }
});
it('JRC-139 only returns an enabled TOPdesk group within the simulated organization',()=>{
 const fields={...integration,group:'Suporte'};
 expect(read(simulate(139,fields).session)).toBe('Suporte');
 expect(simulate(139,fields,'denied').port).toBe('error');
 expect(simulate(139,fields,'disabled').port).toBe('error');
});
it('JRC-140 returns no identity on an ambiguous or missing result',()=>{
 const fields={...integration,requester:'teste'};
 expect(read(simulate(140,fields).session)).toBe(true);
 for(const action of ['ambiguous','absent']){
  const outcome=simulate(140,fields,action);
  expect(outcome.port).toBe('error');
  expect(read(outcome.session)).toBeUndefined();
 }
});

it('JRC-094 uses the virtual deadline, keeps uncertain returns paused and deduplicates resolved targets',()=>{
 const fields={...output,line:'linha',destination:'{{ramal}}',seconds:'7'};
 const before=assign(startSession(),'ramal','destino');
 expect(simulate(94,fields,'timeout','',before)).toMatchObject({port:'timeout',seconds:7});
 expect(simulate(94,fields,'unknown','',before)).toMatchObject({port:'stop',seconds:7});
 expect(simulate(94,fields).port).toBe('error');
 const next=simulate(94,fields,'ok','',before);
 expect(simulate(94,{...fields,destination:'destino'},'human','',next.session).port).toBe('stop');
});
it('JRC-095 allows its timeout branch without mutating the input list',()=>{
 const before=assign(startSession(),'lista',['um']);
 const out=simulate(95,{...output,source:'lista',operation:'Adicionar',value:'dois'},'timeout','',before);
 expect(out.port).toBe('timeout');
 expect(out.session.variables.get('lista')).toEqual(['um']);
});
it('JRC-098/099 resolve the queue and reference before storing or retrieving an existing schedule',()=>{
 const before=assign(assign(startSession(),'chave','001'),'setor','vendas');
 const fields={queue:'{{setor}}',reference:'agenda-{{chave}}',attempts:'3',seconds:'5'};
 expect(simulate(98,fields).port).toBe('error');
 const stored=simulate(98,fields,'ok','',before);
 const matched=simulate(99,{...output,queue:'vendas',reference:'agenda-001'},'ok','',stored.session);
 expect(read(matched.session)).toBe('agendada');
 const another=assign(stored.session,'chave','002');
 expect(simulate(99,fields,'ok','',another).port).toBe('error');
});
it('JRC-101 checks payload bindings for abandonment and completion before accepting the only event',()=>{
 const fields={service:'serviço',path:'/fim',payload:'{{motivo}}'};
 const missing=simulate(101,fields,'abandoned');
 expect(missing.port).toBe('error');
 const known=assign(missing.session,'motivo','teste');
 const sent=simulate(101,fields,'abandoned','',known);
 expect(sent.port).toBe('success');
 expect(simulate(101,fields,'ok','',sent.session).port).toBe('stop');
});
it('JRC-104 retains completion across an error loop and after a confirmed JRC-101 completion',()=>{
 const done=simulate(104,template,'completed');
 expect(simulate(104,template,'ok','',done.session).port).toBe('error');
 const webhook={service:'serviço',path:'/fim'};
 const closed=simulate(101,webhook);
 expect(simulate(104,template,'ok','',closed.session).port).toBe('error');
 const abandoned=simulate(101,webhook,'abandoned');
 expect(simulate(104,template,'ok','',abandoned.session).port).toBe('success');
});
it.each([119,120])('JRC-%i correlates a response to the resolved value, never its placeholder',code=>{
 const fields={...integration,assistant:'Teste',source:'exemplo',reference:'{{turno}}'};
 const before=assign(startSession(),'turno','001');
 const accepted=simulate(code,fields,'ok','{"referencia":"001","intencao":"fila"}',before);
 expect(read(accepted.session)).toBe('fila');
 expect(simulate(code,fields,'ok','{"referencia":"{{turno}}","intencao":"fila"}',before).port).toBe('error');
 expect(simulate(code,fields,'ok','{"referencia":"001","intencao":"fila"}',assign(before,'turno',['001'])).port).toBe('error');
});
it.each([
 [100,{...api,method:'POST'}],[101,{service:'teste',path:'/fim'}],[102,sms],[103,template],[104,template],
 [106,{...template,queue:'fila'}],[107,{...sms,queue:'fila'}],[125,{reference:'local',prompt:'Resumo'}],
 [128,{reference:'local',prompt:'Resumo'}],[138,{...integration,requester:'teste',subject:'A',description:'B'}],
 [142,{...integration,requester:'teste',subject:'A',description:'B'}],
] as const)('JRC-%i separates expiration before a write from an unconfirmed attempt',(code,fields)=>{
 expect(simulate(code,fields,'expired').port).toBe('timeout');
 expect(simulate(code,fields,'timeout').port).toBe('stop');
});

it.each([124,125,127,128])('JRC-%i keeps receipts by resolved reference across assignments and aliases',code=>{
 const fields={...output,source:'retorno',prompt:'Resumo',reference:'{{ref}}'};
 const text=code===128?'{"confirmado":"feito","pendente":"revisar"}':code===125?'Nota':'resolvido';
 const assignRef=(value:string,session=startSession())=>simulate(85,{variable:'ref',value},'ok','',session).session;
 const first=simulate(code,fields,'ok',text,assignRef('A'));
 expect(first.port).toBe('success');
 const second=simulate(code,fields,'ok',text,assignRef('B',first.session));
 expect(second.port).toBe('success');
 expect(simulate(code,fields,'ok',text,assignRef('A',second.session)).port).toBe('stop');
 expect(simulate(code,{...fields,reference:'B'},'ok',text,second.session).port).toBe('stop');
 expect(simulate(code,fields,'ok',text,assignRef('["outra"]')).port).toBe('error');
});
it.each([138,142])('JRC-%i identifies a ticket using resolved service, requester and subject',code=>{
 const fields={...output,service:'{{canal}}',requester:'{{pessoa}}',subject:'Tema {{tema}}',description:'Exemplo'};
 let session=assign(assign(assign(startSession(),'canal','teste'),'pessoa','A'),'tema','1');
 const first=simulate(code,fields,'ok','ABC',session);
 expect(first.port).toBe('success');
 session=first.session;
 for(const [name,value] of [['pessoa','B'],['canal','outro'],['tema','2']] as const){
  const next=simulate(code,fields,'ok','novo',assign(session,name,value));
  expect(next.port).toBe('success');
  session=next.session;
 }
 const equivalent={...fields,service:'teste',requester:'A',subject:'Tema 1'};
 expect(simulate(code,equivalent,'ok','ABC',session).port).toBe('stop');
 expect(simulate(code,fields,'ok','novo',assign(session,'tema',[])).port).toBe('error');
});
