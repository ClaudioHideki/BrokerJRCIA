import {expect,it} from 'vitest';
import {blankBlockDraft,readBlockDraft} from './block-draft.js';
import {runChatbotTrial as play,trialFields} from './chatbot-trial.js';

type Values=Record<string,string>;
function draft(id:string,values:Values,options?:Values){
 const data=blankBlockDraft(id);
 readBlockDraft(data)!.values={...values,variable:'resultado'};
 if(options)data.draftOptionsV1={id,values:options,groups:{}};
 return data;
}
it('matches example phrases once and asks for clarification for competing or low-confidence intentions',()=>{
 const menu=draft('JRC-003',{question:'O que precisa?',policy:'Assunto'},{confidence:'0,75'});
 readBlockDraft(menu)!.groups.intents=[
  {id:'bill',values:{name:'Financeiro',examples:'boleto\ncobrança'}},
  {id:'help',values:{name:'Suporte',examples:'suporte\nconexão'}},
 ];
 const check=(answer:string,confidence='0.75')=>play(menu,{answer,confidence});
 expect(check('Problema na CONEXAO!')).toMatchObject({port:'draft-help',details:{resultado:'Suporte'}});
 expect(check('Segunda via do boleto')).toMatchObject({port:'draft-bill'});
 for(const result of [check('boleto e suporte'),check('boletos'),check('boleto','0.74'),check('boleto','1.1')]){
  expect(result.port).toBeNull();
  expect(result.details).toEqual({});
 }
});
it('resolves only an approved media reference with the requested type and never includes Base64 content',()=>{
 const media=draft('JRC-009',{mediaType:'Imagem',file:'{{foto}}',caption:'Olá {{nome}}'});
 const input={'var:foto':'amostra.jpg','var:nome':'Ana',mime:'image/jpeg'};
 expect(play(media,input)).toMatchObject({port:'success',details:{Legenda:'Olá Ana'}});
 expect(play(media,{...input,mime:'application/pdf'}).port).toBe('error');
 expect(play(media,{...input,'var:foto':'../info'}).port).toBe('error');
 const url=draft('JRC-009',{mediaType:'Documento'},{source:'URL direta',url:'{{pagina}}'});
 const simulate=(page:string)=>play(url,{'var:pagina':page,mime:'application/pdf'});
 expect(simulate('https://midia.example.invalid/doc.pdf').port).toBe('success');
 for(const value of ['https://midia.example.invalid.example/doc','http://midia.example.invalid/a','https://midia.example.invalid/a?x=y']){
  expect(simulate(value).port).not.toBe('success');
 }
 const inline=draft('JRC-009',{mediaType:'Vídeo'},{source:'Variável Base64',base64Variable:'videoTeste'});
 expect(play(inline,{mime:'video/mp4',mediaVariable:'videoTeste'}).port).toBe('success');
 expect(play(inline,{mime:'video/mp4',mediaVariable:'outra'}).port).toBe('error');
});
it('requires the configured model and the permitted intent without publishing a synthetic AI decision',()=>{
 const data=draft('JRC-015',{model:'lab',prompt:'Resuma',body:'{{message}}'},{enabled:'Sim'});
 const input={'var:message':'Comercial',answer:'Resposta',intent:'Venda',allowedIntent:'Venda'};
 expect(play(data,input)).toMatchObject({port:'success',details:{resultado:'Resposta'}});
 expect(play(data,{...input,intent:'Outra'}).port).toBeNull();
 expect(play(data,{...input,answer:''}).port).toBeNull();
 readBlockDraft(data)!.values.model='{{modelo}}';
 expect(play(data,{...input,'var:modelo':'lab'}).port).not.toBe('success');
});
it('rechecks file collection access on every query or index operation',()=>{
 const search=draft('JRC-017',{operation:'Consultar',collection:'Guias',question:'Prazo?'});
 const index=draft('JRC-017',{operation:'Indexar',collection:'Guias',file:'Guia.pdf'});
 for(const data of [search,index]){
  const input={collection:'Guias',answer:'Dez dias'};
  expect(play(data,input).port).toBe('success');
  expect(play(data,{...input,collection:'Outra'}).port).toBe('error');
  expect(play(data,{...input,access:'Revogado'})).toMatchObject({port:'error',details:{}});
 }
});
it('requires an isolated assistant session and refuses suggested tool use',()=>{
 const data=draft('JRC-018',{assistant:'Atendimento',session:'sessaoA',body:'Olá'});
 const input={session:'sessaoA',answer:'Bem-vindo'};
 expect(play(data,input)).toMatchObject({port:'success',details:{resultado:'Bem-vindo'}});
 expect(play(data,{...input,session:'sessaoB'})).toMatchObject({port:'error',details:{}});
 expect(play(data,{...input,action:'Executar ferramenta'}).port).toBe('error');
});
it('checks SMS sender and destination and stops without a route on an uncertain receipt',()=>{
 const data=draft('JRC-019',{from:'Central',destination:'{{numero}}',body:'Aviso'});
 const input={'var:numero':'+'+'1'.repeat(9)};
 expect(play(data,input)).toMatchObject({port:'success',details:{Mensagem:'Aviso'}});
 expect(play(data,{...input,receipt:'Sem confirmação'})).toMatchObject({port:null,details:{}});
 expect(play(data,{...input,receipt:'Recusado'}).port).toBe('error');
 expect(play(data,{'var:numero':'sem número'}).port).toBe('error');
 readBlockDraft(data)!.values.from='?';
 expect(play(data,input).port).toBe('error');
});
it('rejects invalid email fields and disallows injected recipient headers and file paths',()=>{
 const data=draft('JRC-020',{destination:'teste@example.invalid',subject:'Assunto',body:'Mensagem',file:'guia.pdf'},
  {from:'envio@example.invalid',format:'Texto simples'});
 expect(play(data,{})).toMatchObject({port:'success',details:{Anexo:'guia.pdf'}});
 for(const patch of [{cc:'inválido'},{subject:'x\r\nBcc: outra@example.invalid'},{file:'../test'}]){
  const copy=structuredClone(data);
  Object.assign(readBlockDraft(copy)!.values,patch);
  expect(play(copy,{}).port).toBe('error');
 }
});
it.each(['JRC-022','JRC-026'])('checks company, opaque identifier and existing contact separately in %s',id=>{
 const data=draft(id,{source:'id_empresarial',contact:'contatoA'},id==='JRC-022'?{resume:'Sim',beforeTransfer:'Continuando'}:undefined);
 const input={source:'id_empresarial',contact:'contatoA'};
 expect(play(data,input)).toMatchObject({port:'success',details:{resultado:'contatoA'}});
 for(const patch of [{scope:'Outra empresa'},{source:'outro_id'},{contact:'contatoB'}]){
  expect(play(data,{...input,...patch})).toMatchObject({port:'error',details:{}});
 }
});
it('checks the WebView origin and navigation without opening a page',()=>{
 const web=draft('JRC-023',{title:'Portal',action:'Abrir',page:'{{portal}}'},{showClose:'Não',linkMessage:'Veja o portal'});
 const input={'var:portal':'https://portal.example.invalid/area'};
 expect(play(web,input)).toMatchObject({port:'success',details:{resultado:'Voltar'}});
 expect(play(web,{...input,navigation:'Fechar'}).port).toBe('error');
 expect(play(web,{'var:portal':'https://portal.example.invalid.evil/'}).port).toBe('error');
});
it('never accepts an external return for another session or a malformed variable timeout',()=>{
 const data=draft('JRC-025',{service:'Teste',queue:'Fila',session:'sessaoA',timeout:'{{limite}}'});
 const input={'var:limite':'30',session:'sessaoA',receipt:'Retorno recebido'};
 expect(play(data,input).port).toBe('success');
 expect(play(data,{...input,session:'sessaoB'}).port).toBeNull();
 expect(play(data,{...input,'var:limite':'0'}).port).toBe('error');
});
it('substitutes message variables only for a matching channel and approved template',()=>{
 const data=draft('JRC-030',{channel:'WhatsApp',template:'aviso',body:'Pedido {{pedido}}'});
 const input={'var:pedido':'LAB',channel:'WhatsApp',template:'aviso'};
 expect(play(data,input)).toMatchObject({port:'success',details:{Mensagem:'Pedido LAB'}});
 expect(play(data,{...input,channel:'Webchat'}).port).toBe('error');
 expect(play(data,{...input,template:'desconhecido'}).port).toBe('error');
 expect(play(data,{...input,'var:pedido':''}).port).toBeNull();
});
it('exports only named and permitted variables to the approved bot, keeping a single owner',()=>{
 const data=draft('JRC-032',{bot:'Destino',entry:'principal'},{exportVariables:'Sim'});
 readBlockDraft(data)!.groups.inputs=[{id:'x',values:{key:'pedido',value:'{{codigo}}'}}];
 const input={bot:'Destino',entry:'principal',allowed:'codigo','var:codigo':'VALOR-A','var:outro':'VALOR-B'};
 const result=play(data,input);
 expect(result).toMatchObject({port:'success',details:{Responsável:'Destino',pedido:'VALOR-A'}});
 expect(JSON.stringify(result)).not.toContain('VALOR-B');
 for(const patch of [{bot:'Outro'},{entry:'outra'},{scope:'Outra empresa'},{allowed:'outra'}]){
  expect(play(data,{...input,...patch})).toMatchObject({port:'error',details:{}});
 }
 expect(play(data,{...input,owner:'Bot de destino'})).toMatchObject({port:null,details:{}});
 expect(play(data,{...input,receipt:'Sem confirmação'})).toMatchObject({port:null,details:{}});
});
it('rejects malformed samples, extra capabilities and other catalog ranges without reflecting sensitive text',()=>{
 const data=draft('JRC-020',{destination:'teste@example.invalid',subject:'Aviso',body:'{{mensagem}}'});
 const sample={'var:mensagem':'Bearer exemplo'};
 expect(play(data,sample)).toMatchObject({port:null,details:{}});
 expect(JSON.stringify(play(data,sample))).not.toContain('Bearer');
 expect(play({...data,studioOptionsV1:{}},{'var:mensagem':'Hi'}).port).toBeNull();
 expect(trialFields(draft('JRC-036',{}))).toBeNull();
});
it('simulates rating boundaries, attempts and free answers without accepting shifted scores',()=>{
 const survey=draft('JRC-006',{survey:'Pesquisa',question:'Nota?',scale:'0 a 10'},{attempts:'2'});
 for(const answer of ['0','10'])expect(play(survey,{answer,attempt:'1'})).toMatchObject({port:'success',details:{resultado:answer}});
 expect(play(survey,{answer:'11',attempt:'1'}).port).toBeNull();
 expect(play(survey,{answer:'01',attempt:'2'}).port).toBe('error');
 for(const [scale,answer,value] of [['Sim ou não','2','Não'],['1 a 5','3','3'],['Texto livre','Ótimo','Ótimo']] as const){
  readBlockDraft(survey)!.values.scale=scale;
  expect(play(survey,{answer,attempt:'2'})).toMatchObject({port:'success',details:{resultado:value}});
 }
});
it('routes by the reordered carousel row and rejects an incompatible channel or a missing button destination',()=>{
 const g=draft('JRC-005',{header:'Catálogo'});
 const rows=[{id:'a',values:{title:'Plano A',action:'Ver',media:'A.jpg'}},{id:'b',values:{title:'Plano B',action:'Abrir'}}];
 readBlockDraft(g)!.groups.cards=rows;
 g.draftOptionsV1={id:'JRC-005',values:{},groups:{a:[{type:'Bloco',block:'ok'}]}};
 const sample={choice:'2',button:'1'};
 expect(play(g,sample)).toMatchObject({port:'draft-b',details:{resultado:'2'}});
 rows.reverse();
 expect(play(g,sample)).toMatchObject({port:'draft-a',target:'ok',details:{resultado:'2',Imagem:'A.jpg'}});
 expect(play(g,{...sample,compatibility:'Incompatível'}).port).toBe('error');
 g.draftOptionsV1={id:'JRC-005',values:{},groups:{a:[{type:'Bloco'}]}};
 expect(play(g,sample).port).toBe('error');
});
it('checks card values without following links or copying content',()=>{
 const g=draft('JRC-008',{title:'Detalhes'});
 readBlockDraft(g)!.groups.buttons=[{id:'a',values:{name:'Ver',value:'registro'}},{id:'b',values:{name:'Voltar',value:'voltar'}}];
 expect(play(g,{choice:'1'})).toMatchObject({port:'draft-a',details:{resultado:'registro'}});
 g.draftOptionsV1={id:'JRC-008',values:{},groups:{a:[{type:'URL',url:'https://portal.example.invalid/lab'}]}};
 expect(play(g,{choice:'1'})).toMatchObject({port:null,details:{Botão:'Ver'}});
});
it('does not export summary variables without permission or ignore missing variable grants',()=>{
 const t=draft('JRC-032',{bot:'Destino',entry:'principal',summary:'Ticket {{interno}}'});
 expect(play(t,{bot:'Destino',entry:'principal','var:interno':'Teste'})).toMatchObject({port:'error',details:{}});
});
it('previews one URL button only in the URL layout and never follows an incomplete destination',()=>{
 const g=draft('JRC-008',{title:'Detalhes'});
 readBlockDraft(g)!.groups.buttons=[{id:'a',values:{name:'Ver'}}];
 const sample={choice:'1'};
 expect(play(g,sample)).toMatchObject({port:null,details:{}});
 const single=(groups:Record<string,Values[]>)=>{
  g.draftOptionsV1={id:'JRC-008',values:{layout:'Um botão de URL'},groups};
  return play(g,sample);
 };
 expect(single({a:[{type:'URL',url:'https://portal.example.invalid/lab'}]})).toMatchObject({port:null,details:{Botão:'Ver'}});
 expect(single({a:[{type:'URL',url:'https://outro.example.invalid/lab'}]}).port).toBe('error');
 expect(single({}).port).toBe('error');
 readBlockDraft(g)!.groups.buttons![0]!.values.name='';
 expect(single({a:[{type:'URL',url:'https://portal.example.invalid/lab'}]})).toMatchObject({port:null,details:{}});
});
it('matches a variable in intent examples using the resolved sample only',()=>{
 const g=draft('JRC-003',{question:'O que precisa?',policy:'Assunto'});
 readBlockDraft(g)!.groups.intents=[
  {id:'bill',values:{name:'Financeiro',examples:'{{assunto}}'}},
  {id:'help',values:{name:'Suporte',examples:'Falha'}}
 ];
 const match=(answer:string)=>play(g,{answer,'var:assunto':'boleto'});
 expect(match('Preciso de boleto')).toMatchObject({port:'draft-bill'});
 expect(match('assunto').port).toBeNull();
 expect(match('Falha no boleto').port).toBeNull();
});
