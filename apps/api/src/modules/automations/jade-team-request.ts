export const normalizeJadeText=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/[!?,.]+$/gu,'');
const asksHuman=/(?:\b(?:falar|conversar|passar|passa|chamar|chama|transferir|transfere|quero|preciso|atendido|atendida|tem como|acionar)\b.{0,60}\b(?:pessoa|atendente|humano|humana|alguem|analista)\b|^(?:pessoa|atendente|humano|humana|atendimento humano)$)/u;
const teamRequest=/\b(?:(?:falar|conversar) com|(?:passar?|passe|transfere|transfira|transferir|encaminhar?|encaminhe)(?: me)? (?:para|pra|pro)) (?:[oa] |uma? )?(?:(?:equipe|time|setor|pessoal|atendente|alguem|analista) (?:d[aeo] )?)?(comercial|financeiro|suporte|vendas)\b/u;
const declinesTransfer=/^(?:nao|nao obrigado|nao obrigada)$|\b(?:nao (?:me|quero|preciso|precisa|desejo|gostaria|vou|tenho interesse|falar|conversar|transfira)|sem (?:me|falar|conversar|atendente|atendimento humano)|antes de falar)\b/u;
const informational=/\b(?:horario|funcionamento|como funciona|o que faz|qual (?:e )?o (?:telefone|contato)|saber se|voces oferecem)\b/u;
export function handoffRequest(text:string):{human:boolean;intent?:'SUPORTE'|'COMERCIAL'|'FINANCEIRO'}{
  // A refusal can precede a request for a different department in the same turn.
  const clauses=text.split(/[,.!?;\n]|\bmas\b/u).reverse();
  for(const raw of clauses){
    const clause=raw.trim().replace(/\s+/gu,' ');
    if(declinesOrAsksForInformation(clause))continue;
    const target=teamRequest.exec(clause)?.[1];
    if(target){
      const intent=target==='suporte'?'SUPORTE':target==='financeiro'?'FINANCEIRO':'COMERCIAL';
      return {human:true,intent};
    }
    if(asksHuman.test(clause))return {human:true};
  }
  return {human:false};
}

export function declinesOrAsksForInformation(text:string){
  return declinesTransfer.test(text)||informational.test(text);
}
