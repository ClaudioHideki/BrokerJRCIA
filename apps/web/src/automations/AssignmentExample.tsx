import { useEffect, useRef, useState } from 'react';

import { Link } from 'react-router';

// Only display information and the link to the built-in simulator. The component has
// no session, API client, channel identifiers, persistence or activation action.
const examples = [
  {name:'Comercial',provider:'Meta oficial',number:'****0101',current:'Recepção · v1'},
  {name:'Plantão',provider:'QR Code',number:'****0102',current:''},
  {name:'Suporte',provider:'Meta oficial',number:'****0103',current:'',pending:true}
];

type ExampleProps = {
  close:()=>void;
  draft?:{name:string;revision:number;testPath:string};
};
export function AssignmentExample({close,draft}:ExampleProps){
  const ref=useRef<HTMLDialogElement>(null);
  const [step,setStep]=useState<'select'|'review'|'done'>('select');
  const [sample,setBot]=useState('Recepção · v2');
  const bot=draft?draft.name+' · rascunho '+draft.revision:sample;
  const [selection,setSelection]=useState<string[]>([]);
  const [checked,setChecked]=useState(false);
  const chosen=examples.filter(item=>selection.includes(item.name));
  const replacing=chosen.some(item=>!!item.current);

  useEffect(()=>{
    const node=ref.current!;
    if(node.showModal)node.showModal();else node.open=true;
    return ()=>node.close?.();
  },[]);
  useEffect(()=>{ref.current?.scrollTo?.(0,0);},[step]);

  return <dialog className="jrc-assign" ref={ref} aria-labelledby="example-title"
    onCancel={event=>{event.preventDefault();close();}}>
    <div className="assign-top">
      <h2 id="example-title">{step==='select'?'Exemplo de vínculo':step==='review'?'Revisar exemplo':'Resultado da simulação'}</h2>
      <button type="button" aria-label="Fechar exemplo" onClick={close}>×</button>
    </div>
    <div className="assign-banner">
      <strong>{draft?'Simulação com caixas fictícias':'Demonstração com dados fictícios'}</strong>
      {draft&&<><p className="assign-draft">{bot}</p>
        <p>Confira a distribuição do rascunho. Para atender números reais, publique uma versão e vincule caixas conectadas.</p></>}
      <p>Não salva vínculos nem envia mensagens. Ao fechar, o exemplo é reiniciado.</p>
    </div>
    {step==='select'?<>
      {!draft&&<label className="assign-field">Bot de exemplo
        <select value={sample} onChange={event=>setBot(event.target.value)}>
          <option>Recepção · v2</option><option>Vendas · v1</option>
        </select>
      </label>}
      <p>Escolha uma ou mais caixas. O número pendente precisa de conexão para receber o bot.</p>
      {examples.map(item=><label className="assign-choice" key={item.name}>
        <input type="checkbox" checked={selection.includes(item.name)} disabled={!!item.pending}
          onChange={event=>setSelection(event.target.checked?[...selection,item.name]:selection.filter(name=>name!==item.name))}/>
        <span><strong>{item.name}</strong><small>{item.provider} · {item.number}</small><small>{item.current||'Sem bot'}</small></span>
        <span className="assign-tag">{item.pending?'Conexão pendente':item.current?'Com vínculo':'Disponível'}</span>
      </label>)}
    </>:<>
      {step==='done'&&<p role="status">{chosen.length} {chosen.length===1?'caixa':'caixas'} na simulação. Nenhuma caixa real foi modificada.</p>}
      {chosen.map(item=><div className="assign-row" key={item.name}>
        <strong>{item.name}</strong><small>{item.provider} · {item.number}</small>
        <p>{item.current||'Sem bot'} → {bot}</p>
      </div>)}
      {step==='review'&&replacing&&<div className="assign-warning">
        <p>Uma troca real pode cancelar execuções, esperas e envios pendentes nesta caixa.</p>
        <label><input type="checkbox" checked={checked} onChange={event=>setChecked(event.target.checked)}/> Revisei o impacto da troca.</label>
      </div>}
    </>}
    <div className="assign-actions">
      {step==='select'&&<button type="button" className="button button--primary" disabled={!chosen.length} onClick={()=>setStep('review')}>Revisar exemplo</button>}
      {step==='review'&&<>
        <button type="button" className="button button--secondary" onClick={()=>{setChecked(false);setStep('select');}}>Voltar</button>
        <button type="button" className="button button--primary" disabled={replacing&&!checked} onClick={()=>setStep('done')}>Simular vínculo</button>
      </>}
      {step==='done'&&draft&&<Link className="button button--secondary" to={draft.testPath}>Testar conversa</Link>}
      {step==='done'&&<button type="button" className="button button--primary" onClick={close}>Concluir</button>}
    </div>
  </dialog>;
}
