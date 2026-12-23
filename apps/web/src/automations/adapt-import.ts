import {
  appendFlowQuestion, AutomationGraphV1Schema, DataVariableKeySchema, FlowScriptSchema,
  InputCaptureTypeSchema, readGroupedRule, SwitchNodeConfigSchema, type FlowGraph, type FlowNode,
} from '@jrc/contracts';

type Data = FlowNode['data'];
type Draft = {data: Data; warnings: string[]};
const object = (v: unknown): Data => v && typeof v === 'object' && !Array.isArray(v) ? v as Data : {};
const origin = (n: FlowNode) => n.type === 'unsupported' ? n.data.sourceType : undefined;
const secret = /(?:password|senha|token|authorization|secret|credential|api.?key|private.?key|connection.?string|bearer\s)/i;

function key(value: unknown) {
  const name = DataVariableKeySchema.safeParse(value).data;
  return name && !secret.test(name) ? name : undefined;
}

function safeText(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 4096 &&
    !secret.test(value) && !/https?:|@|\d{8}|[\u0000-\u0008]/i.test(value);
}

// Translate only named slots. A broken slot must never silently become a literal.
function template(value: unknown) {
  if (!safeText(value)) return '';
  const replaced = value.replace(/\{\{([\w.-]+)\}\}|\{([\w.-]+)\}|\$\$([\w.-]+)\$\$/g,
    (_, a, b, c) => '{{' + (a || b || c) + '}}');
  const rest = replaced.replace(/\{\{([\w.-]+)\}\}/g, (_, name) => key(name) ? '' : '{}');
  return replaced.length > 4096 || /[{}]|\$\$/.test(rest) ? '' : replaced;
}

export function suggestDraftId(node: FlowNode): string | undefined {
  switch (origin(node)) {
    case 'BotTransfer': return 'JRC-032';
    case 'EMAIL': return 'JRC-020';
    case 'RdStationInput': return 'JRC-062';
    case 'RdStationSubmitLead': return 'JRC-063';
    default: return undefined;
  }
}

const operators = new Map([['==','equals'], ['!=','not_equals'], ['>','gt'], ['contains','contains']]);

/** Preserve ordered comparisons, even if several rows used to share one target.
 * Each row now needs an explicit connection in the current diagram. */
export function adaptOrderedDecision(node: FlowNode): Data | undefined {
  if (origin(node) !== 'Conditional' || readGroupedRule(node.data)?.op !== 'blocked'
      || node.data.n8nReview !== undefined || node.data.blockDraftV1 !== undefined) return;
  const fixture = object(node.data.reviewFixture);
  if (fixture.kind !== 'decision' || !Array.isArray(fixture.cases)
      || !fixture.cases.length || fixture.cases.length > 25
      || typeof fixture.otherwise !== 'string' || !fixture.otherwise.trim()) return;
  const cases = [];
  for (const row of fixture.cases) {
    if (!Array.isArray(row) || row.length !== 4 || !key(row[0]) || !operators.has(row[1])
        || !safeText(row[2]) || typeof row[3] !== 'string' || !row[3].trim()) return;
    cases.push([row[0],row[1],row[2],'regra-' + (cases.length+1)]);
  }
  const data = {sourceType:'Conditional',trial:{op:'blocked'},reviewBranches:{cases,otherwise:'senao'}};
  return readGroupedRule(data)?.op === 'branches' ? data : undefined;
}

function predicates(node: FlowNode) {
  if (origin(node) !== 'Conditional') return [];
  const rule = readGroupedRule(node.data);
  const fixture = object(node.data.reviewFixture);
  const source = rule?.op === 'condition' && rule.field === 'reply'
    ? rule.cases.map(([value]) => ['message', '==', value])
    : rule?.op === 'branches' ? rule.cases
    : rule?.op === 'blocked' && fixture.kind === 'decision' ? fixture.cases : undefined;
  if (!Array.isArray(source) || source.length > 20) return [];
  const result = [];
  for (const tuple of source) {
    if (!Array.isArray(tuple)) return [];
    const field = key(tuple[0]), operator = operators.get(tuple[1]), value: unknown = tuple[2];
    if (!field || !operator || !safeText(value)) return [];
    result.push({field, operator, value});
  }
  return result;
}

function asSwitch(node: FlowNode) {
  const terms = predicates(node);
  const variable = terms[0]?.field;
  if (!variable || !terms.every(t => t.field === variable && t.operator === 'equals')) return;
  return SwitchNodeConfigSchema.safeParse({
    switchVersion: 1, variable,
    cases: terms.map(({value}, i) => ({
      id: 'route' + (i+1), value, label: value.length <= 80 ? value : 'Opção ' + (i+1),
    })),
  }).data;
}

/** Only suggests an editable role. Never infer a destination from an imported label. */
export function suggestNativeType(node: FlowNode): string | undefined {
  switch (origin(node)) {
    case 'Text': return 'message';
    case 'Form':
    case 'RdStationInput': return 'input';
    case 'APIV2': return 'http';
    case 'Script': return 'variable';
    case 'Image':
    case 'Video': return 'media';
    case 'Human': return 'handoff';
    case 'Group': return 'subflow';
    case 'Redirect': return 'redirect';
    case 'Conditional': {
      const rule = readGroupedRule(node.data);
      if (rule?.op === 'condition' && rule.field === 'hours') return 'schedule';
      return (asSwitch(node)?.cases.length ?? 0) > 1 ? 'switch' : 'condition';
    }
    default: return undefined;
  }
}

/** Only the question itself, validation and output name belong in the native input. */
export function adaptFormQuestions(node: FlowNode): Data[] {
  if (origin(node) !== 'Form' && origin(node) !== 'RdStationInput') return [];
  const rule = readGroupedRule(node.data);
  const fixture = object(node.data.reviewFixture);
  const fields = fixture.kind === 'fields' ? fixture.fields
    : rule?.op === 'form' ? rule.fields
    : rule?.op === 'capture' ? [{variable: rule.variable, prompt: node.data.text, format: rule.format ?? 'text'}]
    : undefined;
  if (!Array.isArray(fields) || fields.length > 15) return [];
  const names = new Set<string>();
  const inputs: Data[] = [];
  for (const item of fields) {
    const field = object(item), variable = key(field.variable), text = template(field.prompt);
    const inputType = InputCaptureTypeSchema.safeParse(field.format).data;
    if (!variable || !text || !inputType || names.has(variable)) return [];
    names.add(variable);
    inputs.push(inputType === 'text'
      ? {inputConfigVersion:1, variable, text}
      : {inputConfigVersion:2, variable, text, inputType, maxAttempts:3});
  }
  return inputs;
}

/** Called once, after the operator replaces the reference with the first input.
 * Split only the success path. Unresolved outgoing edges remain for review. */
export function expandAdaptedForm(graph: FlowGraph, original: FlowNode): FlowGraph | null {
  const questions = adaptFormQuestions(original);
  const first = graph.nodes.find(n => n.id === original.id);
  if (!questions.length || first?.type !== 'input') return null;
  if (questions.length === 1) return graph;
  if (graph.nodes.length + questions.length - 1 > 150 || graph.edges.length + questions.length - 1 > 300) return null;
  const groups = new Set(graph.nodes.map(n=>n.data.formGroupV1));
  let number = 1;
  while (groups.has('form-' + number)) number++;
  const formGroupV1 = 'form-' + number;
  const pending = graph.edges.filter(e => e.source === first.id && e.port.startsWith('review-'));
  let draft: FlowGraph = {
    nodes: graph.nodes.map(n => n === first ? {...n, data:{...n.data, formGroupV1}} : n),
    edges: graph.edges.filter(e => !pending.includes(e)),
  };
  let source = first.id;
  for (const question of questions.slice(1)) {
    const id = crypto.randomUUID();
    const expanded = appendFlowQuestion(draft, source, id, crypto.randomUUID());
    if (!expanded) return null;
    draft = {...expanded, nodes:expanded.nodes.map(n => n.id === id ? {...n,data:{...question,formGroupV1}} : n)};
    source = id;
  }
  return AutomationGraphV1Schema.safeParse({
    nodes:draft.nodes, edges:[...draft.edges,...pending.map(e=>({...e,source}))],
  }).data ?? null;
}

function textFor(node: FlowNode) {
  const rule = readGroupedRule(node.data);
  const fixture = object(node.data.reviewFixture);
  const step = rule?.op === 'review' && rule.program.steps.length === 1 ? rule.program.steps[0] : undefined;
  if (origin(node) === 'Text') {
    if (step?.[0] === 'render') return template(step[1]);
    if (fixture.kind === 'masked') return template(fixture.preview);
    if (!node.data.reviewProgram) return template(node.data.text);
  }
  if (origin(node) === 'Form' || origin(node) === 'RdStationInput') {
    const inputs = adaptFormQuestions(node);
    if (inputs.length === 1) return template(inputs[0]?.text);
  }
  return '';
}

function scriptFor(node: FlowNode) {
  if (origin(node) !== 'Script') return;
  const rule = readGroupedRule(node.data);
  const step = rule?.op === 'review' && rule.program.steps.length === 1 ? rule.program.steps[0] : undefined;
  const script = FlowScriptSchema.safeParse(
    step?.[0] === 'set' ? {op:'set', variable:step[1], value:step[2]}
    : step?.[0] === 'copy' ? {op:'template', variable:step[1], template:'{{'+step[2]+'}}', transform:'none'}
    : rule,
  ).data;
  if (!script || !key(script.variable)) return;
  if (script.op === 'set' && !safeText(script.value)) return;
  if (script.op === 'template' && !template(script.template)) return;
  if (script.op === 'translate' && !script.values.every(safeText)) return;
  return script;
}

/** An explicit role change, never an import-time rewrite. Defaults must be
 * fresh library values. Do not merge the source data into the destination. */
export function adaptImport(node: FlowNode, type: string, defaults: Data): Draft {
  const draft = (data: Data, ...warnings: string[]) => ({data,warnings});
  const review = 'Confira as saídas e escolha novamente os destinos.';
  switch (type) {
    case 'message': {
      const text = textFor(node);
      if (!text) return draft({text}, 'Preencha a mensagem. O texto original não pôde ser aproveitado com segurança.');
      if (text.includes('[omitido]') || text.includes('[revisar]')) return draft({text}, 'Complete os trechos omitidos antes de usar a mensagem.');
      return draft({text}, 'Confira os nomes das variáveis da mensagem.');
    }
    case 'input': {
      const questions = adaptFormQuestions(node);
      const warnings = [];
      if (questions.length > 1) warnings.push('O formulário será dividido em ' + questions.length + ' perguntas encadeadas.');
      if (questions.some(q=>q.inputConfigVersion===2)) warnings.push('Configure a saída de tentativas esgotadas em cada pergunta com validação.');
      if (origin(node) === 'RdStationInput') warnings.push('A captura é local. O mapeamento de envio ao RD Station precisa ser configurado à parte.');
      if (!questions.length) warnings.push('Defina a pergunta, o formato e a variável que guardará a resposta.');
      return draft(questions[0] ?? {inputConfigVersion:1,text:textFor(node),variable:''}, ...warnings);
    }
    case 'schedule':
      return draft({timezone:defaults.timezone??'America/Sao_Paulo',weekly:[],exceptions:[]},
        'Defina o fuso, os dias e os horários. Confira os destinos de aberto e fechado.');
    case 'condition': {
      const terms = predicates(node);
      if (terms.length===1) return draft(terms[0]!, review);
      return draft({field:'',operator:'equals',value:''},
        'Defina uma comparação. Regras múltiplas exigem saídas e condições próprias.');
    }
    case 'switch': {
      const data = asSwitch(node);
      return data ? draft(data, 'Relacione cada valor e a saída padrão aos destinos corretos.')
        : draft({switchVersion:1,variable:'',cases:[]}, 'Configure uma variável e os valores de cada saída.');
    }
    case 'variable': {
      const script = scriptFor(node);
      return script ? draft({variable:script.variable,scriptV1:script})
        : draft({variable:'',value:''}, 'A regra anterior não cabe em uma atribuição. Configure as operações e as variáveis antes de usar.');
    }
    case 'redirect': return draft({}, 'Escolha o bloco de destino neste diagrama.');
    case 'subflow': return draft({automationId:'',timeoutMs:10000}, 'Escolha o subfluxo da empresa e a versão de destino.');
    case 'handoff':
      return draft(defaults.handoffVersion===3 ? {handoffVersion:3,routeKey:''} : {handoffVersion:1},
        'Escolha o destino autorizado e reveja a regra para indisponibilidade.');
    case 'http':
      return draft({httpConfigVersion:1,method:'GET',url:'',credentialId:'',queryParameters:{},
        target:'http.result',timeoutMs:15000,maxResponseBytes:32768,retryAttempts:0},
        'Defina método, endereço, credencial, dados e variável de resposta. Nenhuma chamada foi feita.');
    case 'media':
      return draft({mediaEffectVersion:2,channelId:'',mediaId:'',mediaRevision:1,caption:'',target:'media.result',timeoutMs:15000},
        'Escolha a caixa e o arquivo autorizado. O anexo da origem não foi transferido.');
    default: return draft(structuredClone(defaults), 'Configure o novo bloco desde o início.', review);
  }
}
