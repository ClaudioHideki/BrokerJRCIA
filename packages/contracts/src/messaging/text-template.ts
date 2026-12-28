import { z } from 'zod';

// https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/components/
// The header, body and each URL have separate positional namespaces.
const singleLine = (limit: number) => z.string().trim().min(1, 'Preencha o campo.')
  .max(limit, 'Reduza o texto para até ' + limit + ' caracteres.')
  .regex(/^[^\r\n\t]+$/u, 'Use uma única linha.');
const fixedText = (limit: number) => singleLine(limit)
  .regex(/^[^{}]+$/u, 'Este campo não aceita variáveis.');

const marker = /\{\{([1-9]\d{0,2})\}\}/gu;
export function templateBodyPositions(body: string): number[] {
  return [...body.matchAll(marker)].map(match => Number(match[1]));
}

const button = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('QUICK_REPLY'), text: fixedText(25) }),
  z.strictObject({ type: z.literal('URL'), text: fixedText(25), url: singleLine(2000), example: fixedText(2000).optional() }),
]);
export type TextTemplateButton = z.infer<typeof button>;

function validButtonLink(url: string, example?: string): boolean {
  const dynamic = url.endsWith('{{1}}');
  const base = dynamic ? url.slice(0, -5) : url;
  if (dynamic !== Boolean(example) || /[{}\s\\]/u.test(base) || !/^https:\/\/[^/\s?#]+/iu.test(base)) return false;
  if (example && (/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(example) || /[\s\\]/u.test(example))) return false;
  try {
    const prefix = new URL(base);
    if (prefix.username || prefix.password || !prefix.hostname) return false;
    if (!dynamic) return true;
    // The variable may vary a path or a query value, never the origin.
    if (!/^https:\/\/[^/?#]+[/?]/iu.test(base) || base.includes('#')) return false;
    const result = new URL(base + example);
    return result.origin === prefix.origin && result.href.length <= 2000;
  } catch {
    return false;
  }
}

export const CreateTextTemplateRequestSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9_]{1,512}$/u, 'Use letras minúsculas, números e sublinhado no nome.'),
  language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/u, 'Informe o código de idioma, como pt_BR.'),
  category: z.enum(['UTILITY', 'MARKETING']),
  header: singleLine(60).optional(),
  headerExample: fixedText(60).optional(),
  body: z.string().trim().min(1, 'Informe o corpo do modelo.').max(1024, 'O corpo aceita até 1.024 caracteres.'),
  bodyExamples: z.array(fixedText(1024)).min(1).max(100).optional(),
  footer: fixedText(60).optional(),
  buttons: z.array(button).min(1).max(10, 'Use até dez botões.').optional(),
}).superRefine((input, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  const header = input.header ?? '';
  if (/[{}*_~\x60]/u.test(header.replace('{{1}}', ''))) {
    issue(['header'], 'O cabeçalho aceita texto simples e uma única variável {{1}}.');
  }
  if (header.includes('{{1}}') !== Boolean(input.headerExample)) {
    issue(['headerExample'], 'Forneça um exemplo somente quando houver {{1}} no cabeçalho.');
  }
  const positions = templateBodyPositions(input.body);
  if (/[{}]/u.test(input.body.replace(marker, '')) ||
      positions.some((position, index) => position !== index + 1) || positions.length > 100) {
    issue(['body'], 'Numere as variáveis do corpo em ordem, de {{1}} até {{100}}, sem saltos ou repetições.');
  } else if (/^\{\{|\}\}$|\}\}\s*\{\{/u.test(input.body)) {
    issue(['body'], 'Inclua texto antes, depois e entre as variáveis do corpo.');
  } else if (positions.length !== (input.bodyExamples?.length ?? 0)) {
    issue(['bodyExamples'], 'Preencha um exemplo para cada variável do corpo.');
  }
  const buttons = input.buttons ?? [];
  const labels = new Set<string>();
  let groups = 0;
  let urls = 0;
  for (const [index, current] of buttons.entries()) {
    const text = current.text.toLowerCase();
    if (labels.has(text)) issue(['buttons', index, 'text'], 'Use textos diferentes em cada botão.');
    labels.add(text);
    if (current.type !== buttons[index - 1]?.type) groups++;
    if (current.type === 'URL') {
      urls++;
      if (!validButtonLink(current.url, current.example)) {
        issue(['buttons', index, 'url'], 'Use um link HTTPS fixo ou finalize com {{1}} e informe apenas um sufixo de exemplo.');
      }
    }
  }
  if (groups > 2) issue(['buttons'], 'Mantenha os links juntos e as respostas rápidas juntas.');
  if (urls > 2) issue(['buttons'], 'Use no máximo dois links.');
});
export type CreateTextTemplateRequest = z.infer<typeof CreateTextTemplateRequestSchema>;

export function textTemplateComponents(input: CreateTextTemplateRequest) {
  const components: Record<string, unknown>[] = [];
  if (input.header) components.push({
    type: 'HEADER', format: 'TEXT', text: input.header,
    ...(input.headerExample ? { example: { header_text: [input.headerExample] } } : {}),
  });
  components.push({
    type: 'BODY', text: input.body,
    ...(input.bodyExamples ? { example: { body_text: [input.bodyExamples] } } : {}),
  });
  if (input.footer) components.push({ type: 'FOOTER', text: input.footer });
  if (input.buttons) components.push({
    type: 'BUTTONS',
    buttons: input.buttons.map(item => item.type === 'URL' && item.example
      ? { ...item, example: [item.example] } : item),
  });
  return components;
}
