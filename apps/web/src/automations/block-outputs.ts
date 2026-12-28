import {readGroupedRule,type FlowNode} from '@jrc/contracts';
import {readBlockDraft} from './block-draft.js';
import {operations,validName} from './ReviewRuleEditorFields.js';

// Billing steps have implicit outputs. Do not infer names from sample data.
const billingOutputs={
 customer:['cod_cliente','nome_cliente','cpf_cnpj_cliente','situacao_cliente','dados_extraidos','mensagem_extracao'],
 bill:['segunda_via_disponivel','mensagem_segunda_via'],
 choose:['id_cobranca_escolhida','id_cobranca','cobranca_escolha_valida','mensagem_cobranca_escolha','opcao_cobranca_escolhida','texto_cobranca_escolhida'],
 list:['cobrancas_planos','cobrancas_planos_detalhado','opcoes_cobrancas','total_cobrancas_planos','total_planos_unicos','mensagem_planos','tratamento_cobrancas_ok']
};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);

// The diagram can display paths. Script templates only accept simple names.
export function blockOutputNames({type,data}:FlowNode):string[]{
 const names=new Set<string>();
 function add(v:unknown) {
  if(typeof v==='string'&&/^[a-zA-Z_][a-zA-Z0-9_.-]{0,119}$/.test(v)&&
    !/password|senha|secret|authorization|token|api_?key/i.test(v)&&
    !v.split('.').some(part=>['__proto__','constructor','prototype'].includes(part)))names.add(v);
 }
 if(type!=='unsupported'){
  add(data.variable);add(data.target);add(data.errorVariable);
 }else if(data.sourceType==='ConfigurableDraft'){
  const draft=readBlockDraft(data);
  add(draft?.values.variable);
  draft?.groups.outputs?.forEach(item=>add(item.values.target));
 }else if(data.sourceType==='VoiceDraft'&&record(data.voiceV1)&&record(data.voiceV1.values)){
  add(data.voiceV1.values.variable);
 }
 const rule=readGroupedRule(data);
 if(rule?.op==='form')rule.fields.forEach(f=>add(f.variable));
 else if(rule?.op==='review'){
  for(const step of rule.program.steps){
   if(step[0]==='billing')billingOutputs[step[1]].forEach(add);
   else operations[step[0]].fields.forEach((field,i)=>{if(field.kind==='write')add(step[i+1])});
  }
 }else if(rule&&'variable' in rule&&rule.op!=='post')add(rule.variable);
 return [...names];
}
export function outputNames(nodes:readonly FlowNode[]){
 return [...new Set(nodes.flatMap(blockOutputNames).filter(validName))].sort();
}
