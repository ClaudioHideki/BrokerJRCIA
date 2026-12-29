import type {RuntimeState} from './types.js';
import {renderRuntimeText} from './runtime-state.js';

const redacted='[dado protegido]';
const spokenDigit='(?:zero|um|uma|dois|duas|três|tres|quatro|cinco|seis|meia|sete|oito|nove|\\d)';
const spokenSequence=new RegExp('\\b(?:'+spokenDigit+'[\\s,./-]+){3,}'+spokenDigit+'\\b','giu');

/** Input only. Never rewrite a server-generated verification URL sent privately to the contact. */
export function redactJadeText(value:string):string{
  return value.normalize('NFKC').replace(/\p{Cf}/gu,'')
    .replace(/(?:https?:\/\/|www\.|\/v1\/jade\/identity|\b[\w.-]{1,253}\.[a-z]{2,24}\/)[^\s]*/giu,redacted)
    .replace(/[^\s<>{}]{1,128}@[^\s<>{}]{1,255}/gu,redacted)
    .replace(/\b(?:cpf|cnpj|c\.p\.f\.?|c\.n\.p\.j\.?|senha|token|chave de acesso)\b[^\n]*/giu,redacted)
    .replace(/\b[a-z\d]{2}\.[a-z\d]{3}\.[a-z\d]{3}\/[a-z\d]{4}-\d{2}\b/giu,redacted)
    .replace(/\p{N}(?:[\s.,()/_-]*\p{N}){7,}/gu,redacted)
    .replace(spokenSequence,redacted)
    .replace(/[a-z0-9_-]{32,}/giu,redacted);
}

const permitted=new Set(['message','pedido','intencao','resposta','contexto','historico','resumo',
  'opcao','novaMensagem','assunto','detalhe','detalheSuporte','setor']);

/** Flatten only public conversational scalars. This excludes linkSeguro, contact,
 * receipt, ERP references and nested state even if the draft asks for them. */
export function jadeModelInput(data:Record<string,unknown>,variables:RuntimeState['variables']){
  const selected:RuntimeState['variables']=Object.create(null);
  for(const [key,value] of Object.entries(variables)){
    if(permitted.has(key)&&typeof value==='string')selected[key]=redactJadeText(value);
  }
  const content=redactJadeText(renderRuntimeText(data.content,selected))
    .replaceAll('{{','{ {').replaceAll('}}','} }');
  return {...data,content,variables:{}};
}
