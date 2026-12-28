import {moveOptionFields} from '../StudioOptions.js';
import { useId, useLayoutEffect, useRef } from 'react';
import type { FlowGraph, FlowNode } from '@jrc/contracts';

type Props = {
  node: FlowNode;
  edges: FlowGraph['edges'];
  editable: boolean;
  allowAttemptLimit?: boolean;
  managedExits?: boolean;
  onChange: (data: FlowNode['data'], edges: FlowGraph['edges']) => void;
};
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
const validNumber = (value: string) => /^[1-9][0-9]?$/.test(value);

/** Choice values are port identities. Moving a row must not renumber its branch. */
export function MenuEditor({ node, edges, editable, onChange, allowAttemptLimit = true, managedExits = false }: Props) {
  const helpId = useId();
  const container = useRef<HTMLFieldSetElement>(null);
  const restoreNumberFocus = useRef<{ nodeId: string; value: string } | null>(null);
  useLayoutEffect(() => {
    const target = restoreNumberFocus.current;
    restoreNumberFocus.current = null;
    if (editable && target?.nodeId === node.id) {
      container.current?.querySelector<HTMLSelectElement>(`select[data-option-number="${target.value}"]`)?.focus();
    }
  }, [node.id, node.data.options, editable]);
  const options: unknown[] = Array.isArray(node.data.options) ? node.data.options : [];
  const values = options.map(option => text(record(option).value).trim());
  const bounded = node.data.menuConfigVersion !== undefined;
  const extended = node.data.menuConfigVersion === 2;
  const linkedTimer = managedExits && extended && edges.some(edge => edge.source === node.id && edge.port === 'timeout');
  const retryMessage = 'Opção inválida. Tente novamente.';
  const limitInvalid = ![1,2].includes(Number(node.data.menuConfigVersion)) || !Number.isInteger(node.data.maxAttempts) || Number(node.data.maxAttempts) < 1 || Number(node.data.maxAttempts) > 100;
  function toggleLimit(enabled: boolean) {
    if (!editable || !allowAttemptLimit || linkedTimer) return;
    if (enabled) onChange({
      ...node.data, maxAttempts: 3,
      ...(managedExits ? { menuConfigVersion: 2, errorMessage: retryMessage } : { menuConfigVersion: 1 }),
    }, edges);
    else {
      const data = { ...node.data }; delete data.menuConfigVersion; delete data.maxAttempts; delete data.errorMessage;delete data.choiceStorage; delete data.timeoutSeconds;
      onChange(data, edges.filter(edge => edge.source !== node.id || !['exhausted','timeout'].includes(edge.port)));
    }
  }
  const invalid = options.some((raw, index) => !validNumber(values[index]!) ||
    values.filter(value => value === values[index]).length > 1 ||
    !text(record(raw).label).trim() || text(record(raw).label).trim().length > 120);
  function save(next: unknown[], nextEdges = edges, data = node.data) {
    if (editable) onChange({ ...data, options: next }, nextEdges);
  }
  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= options.length) return;
    const next = [...options];
    [next[index], next[target]] = [next[target], next[index]];
    save(next);
  }
  function renumber(index: number, value: string, retainFocus: boolean) {
    if (!editable || !validNumber(value) || values.some((used, at) => at !== index && used === value)) return;
    if (retainFocus) restoreNumberFocus.current = { nodeId: node.id, value };
    const oldValue = values[index]!;
    const uniqueOldValue = values.filter(used => used === oldValue).length === 1;
    const nextEdges = uniqueOldValue
      ? edges.map(edge => edge.source === node.id && edge.port === 'option-' + oldValue ? { ...edge, port: 'option-' + value } : edge)
      : edges;
    save(options.map((option, at) => at === index ? { ...record(option), value } : option), nextEdges, uniqueOldValue ? moveOptionFields(node.data,oldValue,value) : node.data);
  }
  function remove(index: number) {
    if (options.length <= 2) return;
    const value = values[index]!;
    const stillUsed = values.some((other, at) => at !== index && other === value);
    save(options.filter((_, at) => at !== index),
      stillUsed ? edges : edges.filter(edge => edge.source !== node.id || edge.port !== 'option-' + value), stillUsed ? node.data : moveOptionFields(node.data,value));
  }
  const limit=allowAttemptLimit?30:10;
  function add(at=options.length) {
    if (options.length >= limit) return;
    const unused = Array.from({ length: 99 }, (_, index) => String(index + 1)).find(value => !values.includes(value));
    if (unused) save([...options.slice(0,at), { value: unused, label: 'Nova opção' },...options.slice(at)]);
  }
  return <fieldset ref={container} className="automation-menu-editor" disabled={!editable} aria-describedby={helpId}>
    <legend>Opções do menu</legend>
    <p id={helpId}>Adicione de 2 a {limit} opções. Ao mover uma opção, seu número e destino são mantidos. Remover uma opção também remove sua conexão, preservando o bloco de destino.</p>
    {allowAttemptLimit && <>
      <label><input type="checkbox" checked={bounded} disabled={linkedTimer} onChange={event => toggleLimit(event.target.checked)}/>Limitar respostas inválidas</label>
      {bounded && <>
        <label>Tentativas de resposta inválida<input type="number" min={1} max={100} step={1} required
          value={text(node.data.maxAttempts)} aria-invalid={limitInvalid}
          onChange={event => { if (editable) onChange({ ...node.data, maxAttempts: event.target.value === '' ? '' : Number(event.target.value) }, edges); }}/></label>
        <label><input type="checkbox" checked={extended} disabled={linkedTimer} onChange={event=>{
          if(!editable||linkedTimer)return;
          if(event.target.checked)onChange({...node.data,menuConfigVersion:2,errorMessage:retryMessage,...(managedExits?{}:{timeoutSeconds:300})},edges);
          else{const data:FlowNode['data']={...node.data,menuConfigVersion:1};delete data.errorMessage;delete data.choiceStorage;delete data.timeoutSeconds;
            onChange(data,edges.filter(edge=>edge.source!==node.id||edge.port!=='timeout'));}
        }}/>Mensagem de erro e prazo do menu</label>
        {linkedTimer&&<small>Desconecte o destino do tempo limite antes de remover o temporizador ou o limite de tentativas.</small>}
        {extended&&<>
          <label>Armazenar opção escolhida<select disabled={!editable} value={String(node.data.choiceStorage??'NUMBER')} onChange={event=>{if(editable)onChange({...node.data,choiceStorage:event.target.value},edges);}}>
            <option value="NUMBER">Número da opção</option><option value="LABEL">Texto da opção</option><option value="NONE">Não gravar na variável</option>
          </select></label>
          <small>A escolha define a saída pelo número. O histórico e os valores anteriores são preservados.</small>
          <label>Mensagem de opção inválida<textarea required maxLength={4096} value={text(node.data.errorMessage)} onChange={event=>{if(editable)onChange({...node.data,errorMessage:event.target.value},edges);}}/></label>
          {!managedExits&&<><label>Prazo em segundos<input type="number" min={1} max={604800} step={1} value={text(node.data.timeoutSeconds)} onChange={event=>{
            if(!editable)return;const data={...node.data};
            if(event.target.value==='')delete data.timeoutSeconds;else data.timeoutSeconds=Number(event.target.value);
            onChange(data,event.target.value===''?edges.filter(edge=>edge.source!==node.id||edge.port!=='timeout'):edges);
          }}/></label><p>O prazo começa ao entrar no menu e continua após uma resposta inválida. Conecte a saída Prazo esgotado. Deixe vazio para não usar prazo.</p></>}
        </>}
        <p>Ao atingir o limite, o fluxo segue por Sem tentativas. Conecte essa saída a um bloco de destino.</p>
        {limitInvalid && <p role="alert">Configure uma versão suportada e um número inteiro de 1 a 100 tentativas.</p>}
      </>}
    </>}
    {invalid && <p role="alert">Há opções importadas que precisam de correção. Use números únicos de 1 a 99 e preencha os textos.</p>}
    {options.map((raw, index) => {
      const option = record(raw), value = values[index]!, label = text(option.label);
      const identity = validNumber(value) ? value : 'importada ' + (index + 1);
      const numberInvalid = !validNumber(value) || values.filter(used => used === value).length > 1;
      const labelInvalid = !label.trim() || label.trim().length > 120;
      const errorId = helpId + '-label-' + index;
      const stableKey = values.filter(used => used === value).length === 1 ? value : 'imported-' + index;
      return <fieldset className="automation-menu-option" key={stableKey} aria-label={'Opção ' + identity}>
        <legend>Opção {identity}</legend>
        <label>Número<select data-option-number={value} aria-label={'Número da opção ' + identity} value={validNumber(value) ? value : ''} aria-invalid={numberInvalid}
          onChange={event => renumber(index, event.target.value, event.currentTarget === event.currentTarget.ownerDocument.activeElement)}>
          {!validNumber(value) && <option value="">Escolha um número</option>}
          {Array.from({ length: 99 }, (_, at) => String(at + 1)).map(number =>
            <option key={number} value={number} disabled={values.some((used, at) => at !== index && used === number)}>{number}</option>)}
        </select></label>
        <label>Texto da opção<input aria-label={'Texto da opção ' + identity} value={label} maxLength={120} required
          aria-invalid={labelInvalid} aria-describedby={labelInvalid ? errorId : undefined}
          onChange={event => save(options.map((current, at) => at === index ? { ...record(current), label: event.target.value } : current))}/></label>
        {labelInvalid && <p id={errorId}>Informe um texto de até 120 caracteres.</p>}
        <div className="automation-menu-actions">
          <button type="button" disabled={!editable||options.length>=limit} aria-label={'Inserir abaixo da opção '+identity} onClick={()=>add(index+1)}>Inserir abaixo</button>
          <button type="button" disabled={!editable || index === 0} aria-label={'Mover opção ' + identity + ' para cima'} onClick={() => move(index, -1)}>Subir</button>
          <button type="button" disabled={!editable || index === options.length - 1} aria-label={'Mover opção ' + identity + ' para baixo'} onClick={() => move(index, 1)}>Descer</button>
          <button type="button" disabled={!editable || options.length <= 2} aria-label={'Remover opção ' + identity} onClick={() => remove(index)}>Remover</button>
        </div>
      </fieldset>;
    })}
    <button type="button" disabled={!editable || options.length >= limit} onClick={()=>add()}>Adicionar opção</button>
  </fieldset>;
}
