export const normalizeJadeText=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/[!?,.]+$/gu,'');
const asksHuman=/(?:\b(?:falar|conversar|passar|passa|chamar|chama|transferir|transfere|quero|preciso|atendido|atendida|tem como|acionar)\b.{0,60}\b(?:pessoa|atendente|humano|humana|alguem|analista)\b|^(?:pessoa|atendente|humano|humana|atendimento humano)$)/u;
const teamRequest=/\b(?:(?:falar|conversar) com|(?:passar?|passe|transfere|transfira|transferir|encaminhar?|encaminhe)(?: me)? (?:para|pra|pro)) (?:[oa] |uma? )?(?:(?:equipe|time|setor|pessoal|atendente|alguem|analista) (?:d[aeo] )?)?(comercial|financeiro|suporte|vendas)\b/u;
const declinesTransfer=/^nao(?:,? obrigad[oa])?$|\b(?:nao (?:me|posso|poderei|quero|preciso|precisa|desejo|gostaria|vou|tenho interesse|falar|conversar|transfira)|sem (?:me|falar|conversar|atendente|atendimento humano)|antes de falar)\b/u;
const informational=/\b(?:horario|funcionamento|como funciona|o que faz|qual (?:e )?o (?:telefone|contato)|saber se|voces oferecem)\b/u;
function teamIntent(target:string){
  return target==='suporte'?'SUPORTE':target==='financeiro'?'FINANCEIRO':'COMERCIAL';
}
export function handoffRequest(text:string):{human:boolean;intent?:'SUPORTE'|'COMERCIAL'|'FINANCEIRO'}{
  // Match a short polite answer as a whole, never the prefix of an information request.
  const short=text.replace(/^(?:por favor|por gentileza|pfv),?\s+|,?\s+(?:por favor|por gentileza|pfv)$/gu,'');
  if(short!==text&&/^(?:suporte|financeiro|comercial|vendas)$/u.test(short))return {human:true,intent:teamIntent(short)};
  // A refusal can precede a request for a different department in the same turn.
  const clauses=text.split(/[,.!?;\n]|\bmas\b/u).reverse();
  for(const raw of clauses){
    const clause=raw.trim().replace(/\s+/gu,' ');
    if(declinesOrAsksForInformation(clause))continue;
    const target=teamRequest.exec(clause)?.[1];
    if(target)return {human:true,intent:teamIntent(target)};
    if(asksHuman.test(clause))return {human:true};
  }
  return {human:false};
}

export function declinesHandoff(text:string){
  return declinesTransfer.test(text);
}
export function declinesOrAsksForInformation(text:string){
  return declinesHandoff(text)||informational.test(text);
}

export function hasSalesDetail(text:string,product=''){
  const message=normalizeJadeText(text);
  const name=normalizeJadeText(product);
  if(declinesOrAsksForInformation(message))return false;
  return (name.length>1&&name!=='outro'&&message.includes(name))||/\b(?:ramal|ramais|pabx)\b/u.test(message);
}
