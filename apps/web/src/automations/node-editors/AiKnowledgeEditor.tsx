import {
  AiKnowledgeSchema, AiNodeConfigSchema, maximumAiCost,
  type AiKnowledge, type AiModelPolicy,
} from '@jrc/contracts';
import {BotMaterials,type BotMaterialSource} from './BotMaterials.js';
import type {ApiClient} from '../../api/client.js';

type Props = {
  data: Record<string, unknown>;
  organizationId: string;
  automationId: string;
  editable: boolean;
  sources?: readonly BotMaterialSource[];
  client?: ApiClient;
  model: AiModelPolicy | undefined;
  onChange: (value: AiKnowledge | undefined) => void;
};

// A draft may still have blank questions. Check the shape and ownership before
// rendering any private value, then show the contract validation separately.
function editableShape(value: unknown, organizationId: string, automationId: string): value is AiKnowledge {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string,unknown>;
  return data.version === 1 && data.organizationId === organizationId && data.automationId === automationId &&
    ['personality','restrictions','text','fallback'].every(key => typeof data[key] === 'string') &&
    Array.isArray(data.faq) && data.faq.length <= 20 &&
    data.faq.every(item => item && typeof item.question === 'string' && typeof item.answer === 'string');
}

export function AiKnowledgeEditor({ data, organizationId, automationId, editable, model, onChange, sources=[],client }: Props) {
  const raw = data.knowledge;
  const profile = editableShape(raw, organizationId, automationId) ? raw : null;
  const checked = AiKnowledgeSchema.safeParse(profile);
  const config = AiNodeConfigSchema.safeParse(data);
  let estimate: number | undefined;
  if (profile && config.success && model) {
    try { estimate = maximumAiCost(config.data, model); }
    catch { /* Validation on publication also rejects arithmetic overflow. */ }
  }
  const update = (changes: Partial<AiKnowledge>) => {
    if (profile) onChange({ ...profile, ...changes });
  };
  return <fieldset disabled={!editable}>
    <legend>Conhecimento e tom da resposta</legend>
    <label><input type="checkbox" checked={raw !== undefined} onChange={event => onChange(event.target.checked ? {
      version: 1, organizationId, automationId, personality: '', restrictions: '', text: '', faq: [],
      fallback: 'Não tenho essa informação. Quer falar com a equipe?',
    } : undefined)} />Usar conhecimento deste bot</label>
    {raw !== undefined && !profile && <p role="alert">Base incompatível com este bot. Desmarque a opção para removê-la deste bloco.</p>}
    {profile && <>
      <p>A base acompanha a versão deste bloco. Ela é enviada ao modelo selecionado e fica fora do pacote de exportação.
        Inclua apenas informações públicas, sem credenciais ou dados pessoais.</p>
      <label>Personalidade<textarea rows={2} maxLength={600} value={profile.personality}
        placeholder="Responda com gentileza e faça uma pergunta por vez."
        onChange={event => update({ personality: event.target.value })} /></label>
      <label>Restrições<textarea rows={2} maxLength={1000} value={profile.restrictions}
        placeholder="Evite prometer datas de entrega."
        onChange={event => update({ restrictions: event.target.value })} /></label>
      <label>Base de conhecimento<textarea rows={6} maxLength={16384} value={profile.text}
        placeholder="Descreva produtos, horários ou regras de atendimento."
        onChange={event => update({ text: event.target.value })} /></label>
      <p>O conjunto aceita até 16 KiB e 20 perguntas. As variáveis do Flow são preenchidas somente no conteúdo de IA.</p>
      {editable&&<BotMaterials key={organizationId+':'+automationId} profile={profile} sources={sources} onChange={onChange} client={client}/>}
      {profile.faq.map((item, index) => <fieldset key={index}>
        <legend>Pergunta frequente {index + 1}</legend>
        <label>Pergunta {index + 1}<input maxLength={300} value={item.question}
          onChange={event => update({faq:profile.faq.map((row,i) => i === index ? {...row,question:event.target.value} : row)})} /></label>
        <label>Resposta {index + 1}<textarea rows={3} maxLength={1500} value={item.answer}
          onChange={event => update({faq:profile.faq.map((row,i) => i === index ? {...row,answer:event.target.value} : row)})} /></label>
        <button type="button" onClick={() => update({faq:profile.faq.filter((_,i) => i !== index)})}>Remover pergunta {index + 1}</button>
      </fieldset>)}
      <button type="button" disabled={profile.faq.length >= 20}
        onClick={() => update({faq:[...profile.faq,{question:'',answer:''}]})}>Adicionar pergunta</button>
      <label>Resposta sem informação<textarea rows={2} maxLength={400} value={profile.fallback}
        onChange={event => update({ fallback: event.target.value })} /></label>
      <p>O bloco devolve texto para a variável. Configure o próximo bloco para enviar a resposta ou transferir o atendimento.
        Use um modelo compatível com saída estruturada.</p>
      {!checked.success && <p role="alert">{checked.error.issues[0]?.message}</p>}
      {estimate !== undefined && config.success && <>
        <p>Reserva estimada com o conteúdo atual de {estimate.toLocaleString('pt-BR')} micros. O cálculo é atualizado com a mensagem real.</p>
        {estimate > config.data.maxCostMicros && <p role="alert">A reserva excede o teto por execução. Reduza o conteúdo ou revise o teto.</p>}
      </>}
    </>}
  </fieldset>;
}
