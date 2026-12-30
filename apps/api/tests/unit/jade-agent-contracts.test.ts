import {describe,expect,it} from 'vitest';
import {
  jadeAgentPrompt,jadeAgentResponseFormat,parseJadeAgentReply,type JadeAgent,
} from '../../src/modules/automations/jade-agent-contracts.js';

const facts={cnpj:'',codcliente:null,company_name:'',contact_name:''};
const shared={summary:'Precisa de orientação.',confidence:0.8,missing_critical:[],next_question:'',proposed_action:'ASK'};
const jade={...shared,facts,intent:'JRC_CONVERSAS',product:'JRC Conversas',subintent:'informações'};
const help={...shared,facts:{...facts,tests:[]},symptom:'RAMAL_NAO_RECEBE',product:'PABX',impact:'MEDIO',
  company_confirmation:'UNKNOWN',customer_wants_human:false,customer_wants_ticket:false,diagnosis_status:'NEEDS_INFO'};
const financeiro={...shared,facts:{...facts,selected_charge_id:null},subintent:'OPEN_CHARGES',
  company_confirmation:'UNKNOWN',user_confirmation:'UNKNOWN',customer_wants_human:false};
const fixtures={jade,help,financeiro};
const agents: JadeAgent[]=['jade','help','financeiro'];
const checkSchema=(schema:any)=>{
  expect(schema).not.toHaveProperty('$schema');
  expect(schema).not.toHaveProperty('$ref');
  if(schema.type==='object'){
    expect(schema.additionalProperties).toBe(false);
    expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort());
    for(const property of Object.values(schema.properties))checkSchema(property);
  }
  if(schema.type==='array')checkSchema(schema.items);
  if(schema.anyOf)schema.anyOf.forEach(checkSchema);
};

describe('Contratos de interpretação do atendimento JRC',()=>{
  it.each(agents)('exige todos os campos e restringe a saída estruturada de %s',agent=>{
    const format=jadeAgentResponseFormat(agent);
    expect(format).toMatchObject({type:'json_schema',json_schema:{strict:true,schema:{type:'object'}}});
    const schema=format.json_schema.schema;
    checkSchema(schema);
    expect(Object.keys(schema.properties!).sort()).toEqual(Object.keys(fixtures[agent]).sort());
    expect(parseJadeAgentReply(agent,fixtures[agent])).toMatchObject(shared);
    for(const changed of [
      {confidence:-0.1},{confidence:1.01},{confidence:'0.9'},{confidence:NaN},{confidence:undefined},
      {next_question:'Qual empresa? Qual produto?'},{proposed_action:'EXECUTE_API'},
      {facts:{...fixtures[agent].facts,identity_verified:true}},{private_data:'never-echo-this'},
    ])expect(()=>parseJadeAgentReply(agent,{...fixtures[agent],...changed})).toThrow(/^JADE_AGENT_INVALID_REPLY$/);
    expect(jadeAgentPrompt(agent)).toMatch(/não repita perguntas/i);
    expect(jadeAgentPrompt(agent)).toMatch(/nunca solicite senha/i);
    expect(jadeAgentPrompt(agent)).toMatch(/não executa APIs/i);
    expect(jadeAgentPrompt(agent)).not.toContain('$json');
  });

  it('mantém a distinção entre conhecer o produto, interessar-se por compra e precisar de suporte',()=>{
    for(const [intent,proposed_action] of [
      ['JRC_CONVERSAS','ASK'],['SUPORTE','ROUTE_HELP'],['FINANCEIRO','ROUTE_FINANCEIRO'],
      ['COMERCIAL','ROUTE_MOCCHI'],['PRIVACIDADE','ASK'],['TRABALHE_CONOSCO','ASK'],['OUTRO','ASK'],
    ]){
      const result={...jade,intent,proposed_action};
      expect(parseJadeAgentReply('jade',result)).toEqual(result);
    }
    expect(()=>parseJadeAgentReply('jade',{...jade,proposed_action:'ROUTE_MOCCHI'})).toThrow();
    expect(()=>parseJadeAgentReply('jade',{...jade,intent:'OTHER'})).toThrow();
    expect(jadeAgentPrompt('jade')).toMatch(/sem intenção explícita de compra/i);
  });

  it('conserva o relato do cliente e as evidências literais do Help em um dicionário de testes',()=>{
    const evidence='Liguei de outro ramal e deu ocupado';
    const test={name:'ligacao_interna',result:'ocupado',evidence};
    const withTests=(...tests:unknown[])=>({...help,facts:{...facts,tests}});
    const result=parseJadeAgentReply('help',withTests(test),'Oi! '+evidence+'.');
    expect(result.facts.tests).toEqual({ligacao_interna:{result:'ocupado',evidence}});
    expect(parseJadeAgentReply('help',help).facts.tests).toEqual({});
    expect(()=>parseJadeAgentReply('help',withTests(test))).toThrow();
    for(const tests of [
      [test,test],[{...test,name:'constructor'}],[{...test,name:'__proto__'}],
      [{...test,evidence:'Tudo certo'}],[{...test,evidence:''}],[{...test,evidence:'todos'}],[{...test,admin:true}],
    ])expect(()=>parseJadeAgentReply('help',withTests(...tests),evidence+' todos')).toThrow();
    expect(jadeAgentPrompt('help')).toMatch(/três rodadas técnicas/i);
    expect(jadeAgentPrompt('help')).toContain('suporte.triage_history');
    expect(jadeAgentPrompt('help')).toContain('suporte.tests');
    expect(jadeAgentPrompt('help')).toMatch(/mudanças físicas/i);
    expect(jadeAgentPrompt('help')).toMatch(/não.*resolvido.*sim/i);
  });

  it('não aceita proposta de segunda via para negociação, contestação ou cancelamento',()=>{
    for(const subintent of ['NEGOTIATION','CONTESTATION','CANCELLATION']){
      expect(parseJadeAgentReply('financeiro',{...financeiro,subintent,proposed_action:'HANDOFF'}).subintent).toBe(subintent);
      expect(()=>parseJadeAgentReply('financeiro',{...financeiro,subintent,proposed_action:'SECOND_COPY'})).toThrow();
    }
    const approved={...financeiro,subintent:'SECOND_COPY',proposed_action:'SECOND_COPY',company_confirmation:'YES',
      user_confirmation:'YES',facts:{...facts,codcliente:42,selected_charge_id:7}};
    expect(parseJadeAgentReply('financeiro',approved)).toEqual(approved);
    expect(()=>parseJadeAgentReply('financeiro',{...approved,proposed_action:'CREATE_TICKET'})).toThrow();
    expect(jadeAgentPrompt('financeiro')).toMatch(/não exponha cobrança/i);
    expect(jadeAgentPrompt('financeiro')).toMatch(/não confirma entrega/i);
  });

  it('prioriza o pedido de humano durante o relato do ramal e conserva o setor',()=>{
    expect(jadeAgentPrompt('jade')).toContain('preserve o setor');
    expect(jadeAgentPrompt('help')).toMatch(/atendente.*HANDOFF.*sem pedir/i);
    expect(parseJadeAgentReply('help',{...help,customer_wants_human:true,proposed_action:'ASK',
      next_question:'Você pode fazer outro teste?'})).toMatchObject({
      symptom:'RAMAL_NAO_RECEBE',customer_wants_human:true,proposed_action:'HANDOFF',next_question:'',
    });
  });
});
