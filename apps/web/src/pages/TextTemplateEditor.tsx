import { templateBodyPositions, type TextTemplateButton } from '@jrc/contracts';
import './TextTemplateEditor.css';

export type TemplateDraft = {
  body: string;
  header: string;
  headerExample: string;
  bodyExamples: string[];
  footer: string;
  buttons: TextTemplateButton[];
};

export function emptyTemplateDraft(): TemplateDraft {
  return { body: '', header: '', headerExample: '', bodyExamples: [], footer: '', buttons: [] };
}

export function templateDraftFields(draft: TemplateDraft) {
  return {
    body: draft.body,
    ...(draft.header.trim() && { header: draft.header }),
    ...(draft.header.includes('{{1}}') && { headerExample: draft.headerExample }),
    ...(draft.bodyExamples.length > 0 && { bodyExamples: draft.bodyExamples }),
    ...(draft.footer.trim() && { footer: draft.footer }),
    ...(draft.buttons.length > 0 && { buttons: draft.buttons }),
  };
}

function preview(text: string, examples: string[]) {
  return text.replace(/\{\{([1-9]\d*)\}\}/gu, (marker, index: string) => examples[Number(index) - 1]?.trim() || marker);
}

export function TextTemplateEditor({ value, onChange }: {
  value: TemplateDraft;
  onChange: (draft: TemplateDraft) => void;
}) {
  const { header, headerExample, body, bodyExamples, footer, buttons } = value;
  const change = (update: Partial<TemplateDraft>) => onChange({ ...value, ...update });
  const updateButton = (index: number, next: TextTemplateButton) =>
    change({ buttons: buttons.map((current, i) => i === index ? next : current) });
  function move(index: number, direction: 1 | -1) {
    const next = buttons.slice();
    const [selected] = next.splice(index, 1);
    if (selected) {
      next.splice(index + direction, 0, selected);
      change({ buttons: next });
    }
  }
  const linkCount = buttons.filter(button => button.type === 'URL').length;
  const hasDynamicLink = buttons.some(button => button.type === 'URL' && button.url.endsWith('{{1}}'));
  return <div className="text-template-editor">
    <p>Use exemplos fictícios. Cada parte começa em <code>{'{{1}}'}</code>. A Meta recebe os exemplos durante a análise.</p>
    <label htmlFor="template-header">Cabeçalho de texto</label>
    <input id="template-header" maxLength={60} value={header} placeholder="Opcional, até 60 caracteres"
      onChange={event => change({ header: event.target.value, ...(!event.target.value.includes('{{1}}') && { headerExample: '' }) })} />
    {header.includes('{{1}}') && <label>Exemplo do cabeçalho {'{{1}}'}
      <input required maxLength={60} value={headerExample} onChange={event => change({ headerExample: event.target.value })} />
    </label>}
    <label htmlFor="new-template-body">Texto do novo template</label>
    <textarea id="new-template-body" rows={5} required maxLength={1024} value={body}
      placeholder="Olá, {{1}}! Seu pedido {{2}} está pronto."
      onChange={event => {
        const next = event.target.value;
        const count = Math.min(templateBodyPositions(next).length, 100);
        change({ body: next, bodyExamples: Array.from({ length: count }, (_, i) => bodyExamples[i] ?? '') });
      }} />
    <small>{body.length} de 1.024 caracteres. Numere as variáveis em ordem e separe-as com texto.</small>
    {bodyExamples.map((example, i) => <label key={i}>Exemplo do corpo {'{{' + (i + 1) + '}}'}
      <input required maxLength={1024} value={example} onChange={event =>
        change({ bodyExamples: bodyExamples.map((current, index) => i === index ? event.target.value : current) })} />
    </label>)}
    <label htmlFor="template-footer">Rodapé</label>
    <input id="template-footer" maxLength={60} value={footer} placeholder="Opcional, sem variáveis"
      onChange={event => change({ footer: event.target.value })} />
    <strong>Botões</strong>
    {buttons.map((item, index) => {
      const number = index + 1;
      return <fieldset key={index}>
        <legend>{number} · {item.type === 'URL' ? 'Link' : 'Resposta rápida'}</legend>
        <label>Texto do botão {number}
          <input required maxLength={25} value={item.text} onChange={event => updateButton(index, { ...item, text: event.target.value })} />
        </label>
        {item.type === 'URL' && <>
          <label>URL do botão {number}
            <input required maxLength={2000} type="text" inputMode="url" value={item.url} spellCheck={false}
              placeholder="https://example.org/compra/{{1}}" onChange={event => {
                const url = event.target.value;
                updateButton(index, { type: 'URL', text: item.text, url,
                  ...(url.endsWith('{{1}}') && { example: item.example ?? '' }) });
              }} />
          </label>
          <small>Use HTTPS. Para personalizar o destino, termine o link com <code>{'{{1}}'}</code>.</small>
          {item.url.endsWith('{{1}}') && <label>Exemplo de sufixo do botão {number}
            <input required maxLength={2000} placeholder="pedido-001" value={item.example ?? ''}
              onChange={event => updateButton(index, { ...item, example: event.target.value })} />
          </label>}
        </>}
        <div className="template-controls">
          <button type="button" className="button button--ghost" disabled={index === 0} aria-label={'Mover botão ' + number + ' para cima'}
            onClick={() => move(index, -1)}>Subir</button>
          <button type="button" className="button button--ghost" disabled={number === buttons.length} aria-label={'Mover botão ' + number + ' para baixo'}
            onClick={() => move(index, 1)}>Descer</button>
          <button type="button" className="button button--ghost" aria-label={'Remover botão ' + number}
            onClick={() => change({ buttons: buttons.filter((_, i) => i !== index) })}>Remover</button>
        </div>
      </fieldset>;
    })}
    <div className="template-controls">
      <button type="button" className="button button--secondary" disabled={buttons.length >= 10}
        onClick={() => change({ buttons: [...buttons, { type: 'QUICK_REPLY', text: '' }] })}>Adicionar resposta rápida</button>
      <button type="button" className="button button--secondary" disabled={buttons.length >= 10 || linkCount >= 2}
        onClick={() => change({ buttons: [...buttons, { type: 'URL', text: '', url: '' }] })}>Adicionar link</button>
    </div>
    {(buttons.length > 3 || (linkCount > 0 && linkCount < buttons.length)) &&
      <small>Confira os botões no celular. Esta combinação pode não aparecer no WhatsApp para computador.</small>}
    {(hasDynamicLink || header.includes('{{1}}')) &&
      <small>O envio individual desta tela só preenche variáveis do corpo. É possível solicitar a aprovação deste modelo.</small>}
    {body && <section className="template-preview" aria-label="Prévia com exemplos">
      <strong>Prévia com exemplos</strong>
      {header && <h4>{preview(header, [headerExample])}</h4>}
      <p>{preview(body, bodyExamples)}</p>
      {footer && <small>{footer}</small>}
      {buttons.map((button, index) => <div key={index}>
        {button.text}
        {button.type === 'URL' && <small>{preview(button.url, [button.example ?? ''])}</small>}
      </div>)}
    </section>}
  </div>;
}
