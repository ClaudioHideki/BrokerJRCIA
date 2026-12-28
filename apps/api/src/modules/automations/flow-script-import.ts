import {FlowScriptSchema} from '@jrc/contracts';
import type {z} from 'zod';

type Translation=z.infer<typeof FlowScriptSchema>|{op:'next'};
const sensitive=/authorization|token|password|senha|secret|api.?key|private.?key|credential|https?:|@|\d{8}|[{}$]/iu;
const safe=(value:string)=>value.trim().length>0&&!sensitive.test(value.replace(/R\$(?=\s*\d)/g,''));

// Match the entire sequence. Double-quoted strings remain JSON tokens. No
// expressions, JS execution, network, dynamic property reads or permissive fallback.
function lex(source:string){
  if(source.length>40000)throw Error();
  const pattern=/\s+|\/\/[^\r\n]*|"(?:[^"\\\r\n]|\\.)*"|[a-zA-Z_][a-zA-Z_0-9]*|[=.:,;()[\]{}]/y;
  let index=0;
  const tokens:string[]=[];
  while(index<source.length){
    pattern.lastIndex=index;
    const token=pattern.exec(source)?.[0];
    if(!token)throw Error();
    index=pattern.lastIndex;
    if(token.trim()&&!token.startsWith('//'))tokens.push(token);
  }
  let i=0;
  const take=(v:string)=>{if(tokens[i]===v){i++;return true}return false};
  const requireTokens=(s:string)=>{for(const v of s.split(' '))if(!take(v))throw Error()};
  const string=()=>{const token=tokens[i++];if(!token?.startsWith('"'))throw Error();return JSON.parse(token) as string};
  const done=()=>{take(';');if(tokens.length!==i)throw Error()};
  const identifier=()=>{const token=tokens[i++];if(!token||!/^[a-zA-Z_]\w*$/.test(token))throw Error();return token};
  return {take,requireTokens,string,done,identifier};
}

export function translateReviewedScript(source:string):Translation|undefined{
  try{
    const {take,requireTokens:req,string,done,identifier}=lex(source);
    if(take('done')){req('( )');done();return {op:'next'}}
    let context:string|undefined;
    let values:string[]|undefined;
    if(take('let')){
      context=identifier();
      req('= new Object ( ) ; '+context+' . destination = "$$destino$$" ;');
      req(context+' . contact = "$$global.contactnumber$$" ;');
      req(context+' = JSON . stringify ( '+context+' ) ;');
    }else{
      req('const');
      if(take('lastAnswer')){
        req('= "$$global.lastAnswer$$"');take(';');
        req('var last_message = ""');take(';');
        req('switch ( lastAnswer ) {');
        const choices=new Map<number,string>();
        while(take('case')){
          const key=string();
          if(!/^[1-9]\d?$/.test(key)||Number(key)>50||choices.has(Number(key)))return;
          req(': last_message =');const label=string();if(!safe(label))return;
          choices.set(Number(key),label);take(';');req('break');take(';');
        }
        req('default : last_message = lastAnswer');take(';');req('}');take(';');
        values=Array.from({length:Math.max(0,...choices.keys())},(_,i)=>choices.get(i+1)??String(i+1));
        req('const');
      }
    }
    if(context)req('const');
    req('response = {');
    if(take('messages'))req(': [ ] ,');
    if(take('clientMessage'))req(': "" ,');
    if(take('insertTags'))req(': [ ] ,');
    req('updateVariables : [ {');
    const variable=string();
    if(!safe(variable))return;
    req(':');
    let result:unknown;
    if(context){
      req(context);result={op:'context',variable};
    }else if(values){
      req('last_message');result={op:'translate',variable,values};
    }else{
      const value=string();
      if(value==='$$global.lastAnswer$$')result={op:'template',variable,template:'{{message}}',transform:'none'};
      else if(safe(value))result={op:'set',variable,value};
    }
    take(',');req('}');take(',');req(']');take(',');req('}');take(';');req('done ( response )');done();
    return FlowScriptSchema.safeParse(result).data;
  }catch{return undefined}
}
