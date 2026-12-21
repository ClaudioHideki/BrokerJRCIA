import {useMemo, useRef, useState} from 'react';
import {DataVariableKeySchema, HttpQueryNodeConfigSchema} from '@jrc/contracts';
import './HttpPayloadEditor.css';

// Validate independently of the credential catalog, including after interpolation.
const bodySchema = HttpQueryNodeConfigSchema.options[1].shape.bodyJson;
const byteLength = (text:string) => new TextEncoder().encode(text).length;
const limit = 32768;
const marker = /\{\{([^{}]*)\}\}/g;

function inspect(body:string) {
  const bytes = byteLength(body);
  const error = (message:string) => ({bytes, error:message, keys:[] as string[]});
  if (bytes > limit) return error('O corpo passa de 32 KiB em UTF-8. Reduza os dados.');
  let parsed:unknown;
  try { parsed = JSON.parse(body); }
  catch { return error('JSON inválido. Confira aspas duplas, vírgulas e chaves.'); }
  if (!bodySchema.safeParse(body).success)
    return error('Use um objeto JSON com chaves fixas, até 16 níveis e sem senhas ou tokens.');
  const keys = new Set<string>();
  const visit = (value:unknown):void => {
    if (typeof value === 'string') {
      for (const match of value.matchAll(marker)) keys.add(match[1]!.trim());
    } else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  visit(parsed);
  if ([...keys].some(key => !DataVariableKeySchema.safeParse(key).success))
    return error('Confira os nomes entre chaves. Use por exemplo {{cliente.nome}}.');
  return {bytes, error:'', keys:[...keys]};
}

type Result = {preview:string} | {error:string};

// Runtime v2 resolves JSON values, never keys or a second pass through sample data.
function simulate(body:string, samples:string, keys:string[]):Result {
  if (!bodySchema.safeParse(samples).success)
    return {error:'Informe os valores fictícios em um objeto JSON válido de até 32 KiB, sem credenciais.'};
  const values:Record<string,unknown> = JSON.parse(samples);
  const missing = keys.filter(key => !Object.hasOwn(values, key));
  if (missing.length)
    return {error:'Faltam valores fictícios para '+missing.slice(0,8).join(', ')+(missing.length>8?'…':'.')};
  // A small template can repeat a large variable many times. Bound expansion before joining strings.
  let remaining = limit;
  const resolve = (key:string, inline:boolean) => {
    const value = values[key.trim()];
    const serialized = inline && typeof value === 'string' ? value : JSON.stringify(value);
    remaining -= byteLength(serialized);
    if (remaining < 0) throw new Error('size');
    return inline ? serialized : value;
  };
  const render = (value:unknown):unknown => {
    if (typeof value === 'string') {
      const exact = /^\{\{([^{}]*)\}\}$/.exec(value);
      if (exact) return resolve(exact[1]!, false);
      return value.replace(marker, (_match,key:string) => String(resolve(key,true)));
    }
    if (Array.isArray(value)) return value.map(render);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,render(item)]));
    return value;
  };
  try {
    const output = render(JSON.parse(body));
    if (!bodySchema.safeParse(JSON.stringify(output)).success)
      return {error:'O resultado excede os limites do corpo. Revise tamanho, campos e profundidade.'};
    return {preview:JSON.stringify(output, null, 2)};
  } catch {
    return {error:'O resultado passa de 32 KiB. Reduza os valores de teste ou as repetições.'};
  }
}

type Props = {body:string; editable:boolean; onChange:(body:string)=>void};

export function HttpPayloadEditor({body,editable,onChange}:Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [name,setName] = useState('');
  const [hint,setHint] = useState('');
  const [samples,setSamples] = useState('{}');
  const [result,setResult] = useState<{body:string; result:Result}>();
  const {bytes,keys,error} = useMemo(() => inspect(body),[body]);
  const visible = result?.body === body ? result.result : undefined;
  const validName = DataVariableKeySchema.safeParse(name).success;
  const change = (next:string) => {
    if (!editable) return;
    setHint('');
    setResult(undefined);
    onChange(next);
  };
  function insert() {
    if (!editable || !validName || !area.current) return;
    const {selectionStart:start,selectionEnd:end} = area.current;
    const token = '{{'+name+'}}';
    const left = body.slice(0,start), right = body.slice(end);
    const empty = !body.trim() || /^\s*\{\s*\}\s*$/.test(body);
    const candidates = empty ? [JSON.stringify({[name]:token},null,2)] :
      [left+token+right, left+JSON.stringify(token)+right];
    const next = candidates.find(candidate => bodySchema.safeParse(candidate).success);
    if (!next) {
      setHint('Posicione o cursor dentro de um texto ou selecione o valor a substituir. As chaves são fixas.');
      return;
    }
    change(next);
    setName('');
    area.current.focus();
  }
  return <div className="jrc-http-payload">
    <label>Corpo JSON<textarea ref={area} rows={7} maxLength={limit} spellCheck={false} disabled={!editable}
      aria-invalid={!!error} value={body} onChange={e=>change(e.target.value)}/></label>
    <small>{bytes} de 32768 bytes</small>
    {error && <p role="alert">{error}</p>}
    <label>Variável do corpo<input value={name} maxLength={100} autoComplete="off" spellCheck={false}
      placeholder="cliente.nome" disabled={!editable} aria-invalid={!!name&&!validName}
      onChange={e=>{setName(e.target.value);setHint('')}}/></label>
    <button type="button" disabled={!editable||!validName} onClick={insert}>Inserir variável</button>
    {name&&!validName && <small>Use um nome como cliente.nome, sem espaços nem chaves.</small>}
    <small>Selecione um valor ou posicione o cursor dentro do texto. Em um objeto vazio, o nome também vira a chave.</small>
    {hint && <p role="status">{hint}</p>}
    {editable && <details>
      <summary>Testar corpo JSON</summary>
      <p>Prévia local do motor v2. Nenhuma chamada é enviada. Use apenas dados fictícios. Eles ficam fora do mapa.</p>
      <p>Uma variável sozinha mantém o tipo do valor. Dentro de uma frase, vira texto. Use o nome exato, inclusive os pontos.</p>
      {keys.length>0 && <p>Variáveis usadas · {keys.slice(0,12).join(', ')}{keys.length>12?' e mais '+(keys.length-12):''}</p>}
      <label>Valores fictícios em JSON<textarea rows={4} maxLength={limit} spellCheck={false} autoComplete="off"
        value={samples} onChange={e=>{setSamples(e.target.value);setResult(undefined)}}/></label>
      {keys.length>0 && <button type="button" disabled={samples.trim()!=='{}'&&!!samples.trim()}
        onClick={()=>{
          const fields = Object.fromEntries(keys.map(key=>[key,'']));
          const formatted = JSON.stringify(fields,null,2);
          setSamples(byteLength(formatted)<=limit ? formatted : JSON.stringify(fields));
          setResult(undefined);
        }}>
        Preencher nomes das variáveis</button>}
      <button type="button" disabled={!!error} onClick={()=>setResult({body,result:simulate(body,samples,keys)})}>
        Visualizar payload</button>
      {visible && ('error' in visible ? <p role="alert">{visible.error}</p> : <>
        <pre aria-label="Prévia do corpo JSON">{visible.preview}</pre>
        <small>Confira também o perfil da requisição, o destino e a credencial. Esta prévia só verifica o corpo.</small>
      </>)}
    </details>}
  </div>;
}
