import {DataVariableKeySchema} from '@jrc/contracts';
import {draftIssue} from './block-draft.js';

// The observed palette identifies the voice functions. These checks belong to
// the existing Broker draft format and do not specify any telephony vendor.
export const weekdays=['Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado','Domingo'];

export function selectedDays(text:string) {
 const values=text.split(',').map(day=>day.trim()).filter(Boolean);
 if(!values.every(day=>weekdays.includes(day))||new Set(values).size!==values.length)return null;
 return values;
}

export const longField=(key:string)=>['speech','payload','description','prompt'].includes(key);
export const countField=(key:string)=>['seconds','digits','attempts'].includes(key);
export const timeField=(key:string)=>['start','end'].includes(key);
export const nameField=(key:string)=>['field','other','variable'].includes(key);
export const reusableFields=['audio','voice','language','queue','model','service','template','assistant','center','group'];
export const keyDigits='0123456789*#'.split('');

export function hasSensitiveValue(value:string){
 return Boolean(draftIssue({key:'voice',label:'',kind:'long'},value)) ||
  /(?:senha|password|secret|authorization|api[_-]?key|token|credencial)\s*["']?\s*[:=]/i.test(value);
}

export function validName(name:string) {
 return name.length<=64 && DataVariableKeySchema.safeParse(name).success &&
   !/senha|password|secret|authorization|api[_-]?key|token|credencial|private.?key/i.test(name);
}

export function fieldIssue(key:string,value:string,choices?:readonly string[]):string {
 if(!value)return '';
 if(hasSensitiveValue(value))return 'Guarde credenciais fora do fluxo. Informe somente o nome da integração.';
 if(value.length>(longField(key)?2000:160))return 'Reduza o tamanho do campo.';
 if(choices&&!choices.includes(value))return 'Confira a opção anterior e selecione uma das alternativas.';
 if(countField(key)&&(!/^[1-9]\d*$/.test(value)||!Number.isSafeInteger(Number(value))))
  return 'Informe um número inteiro maior que zero.';
 if(nameField(key)){
  const name=key!=='variable'?value.match(/^\{\{([^{}]+)\}\}$/)?.[1]??value:value;
  if(!validName(name))return 'Use um nome de variável válido, sem espaços nem credenciais.';
 }
 if(key==='path'&&(/^(?:[a-z][\w+.-]*:|\/\/)|\\|\s|(?:^|\/)\.\.(?:\/|$|[?#])/i.test(value)))
  return 'Informe somente o caminho relativo da integração.';
 for(const match of value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)){
  if(!validName(match[1]!))return 'Revise as variáveis entre chaves.';
 }
 return '';
}

// Preserve partially entered values and older free-form schedules. Flag only
// problems the editor can identify, leaving timezone/clock policy to the user.
export function scheduleIssue(key:string,values:Record<string,string>) {
 const text=values[key];
 if(!text)return '';
 if(key==='timezone'){
  try {new Intl.DateTimeFormat('pt-BR',{timeZone:text})}
  catch{return 'Escolha um fuso horário reconhecido, como America/Sao_Paulo.'}
 }
 if(timeField(key)&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(text))return 'Confira a hora no formato HH:mm.';
 if(key==='end'&&values.start===text)return 'A hora final coincide com a hora inicial. Confira o período.';
 return '';
}
