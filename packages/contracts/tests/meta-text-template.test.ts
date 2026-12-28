import { describe, expect, it } from 'vitest';
import { CreateTextTemplateRequestSchema } from '../src/messaging/schemas.js';

const template = {
  name: 'ver_carrinho', language: 'pt_BR', category: 'MARKETING',
  body: 'Olá, {{1}}!\nO item {{2}} ainda está reservado para você.',
  bodyExamples: ['Ana', 'Produto de teste'],
};
const url = { type: 'URL', text: 'Continuar', url: 'https://example.org/loja/{{1}}', example: 'pedido-01' };
const reply = { type: 'QUICK_REPLY', text: 'Falar com a loja' };

describe('modelo oficial de texto', () => {
  it('preserva solicitações sem variáveis e sem componentes opcionais', () => {
    const fixed = { name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'Entrega em andamento.' };
    expect(CreateTextTemplateRequestSchema.parse(fixed)).toEqual(fixed);
  });
  it('mantém exemplos independentes e aceita até dois links agrupados e dez botões no total', () => {
    const input = { ...template, header: 'Loja {{1}}', headerExample: 'Exemplo', footer: 'Responda SAIR para parar.',
      buttons: [url, { type: 'URL', text: 'Ver loja', url: 'https://example.org' },
        ...Array.from({ length: 8 }, (_, i) => ({ ...reply, text: 'Opção ' + i }))] };
    expect(CreateTextTemplateRequestSchema.parse(input)).toEqual(input);
  });
  it.each([
    { bodyExamples: undefined }, { bodyExamples: ['Ana', '  '] }, { bodyExamples: ['Ana', 'Item', 'Outro'] },
    { body: 'Olá {{2}}, selecione {{1}}.' }, { body: 'Olá {{1}}, consulte {{3}}.' },
    { body: 'Olá {{1}} {{2}}!' }, { body: 'Olá {{1}} e {{2}}}!' }, { body: '{{1}} e {{2}} aqui.' },
    { body: 'Olá {{nome}}.', bodyExamples: ['Ana'] }, { body: 'Olá {{01}}.', bodyExamples: ['Ana'] },
    { header: 'Loja {{1}}' }, { header: 'Loja {{2}}', headerExample: 'Laboratório' },
    { header: 'a'.repeat(61) }, { headerExample: 'Laboratório' }, { footer: 'Ver {{1}}' },
    { footer: 'a'.repeat(61) }, { buttons: [{ ...reply, text: 'b'.repeat(26) }] },
    { buttons: [url, reply, { ...url, text: 'Ajuda' }] },
    { buttons: [url, { ...url, text: 'Ajuda' }, { ...url, text: 'Sobre' }] },
    { buttons: [reply, { ...reply, text: ' FALAR COM A LOJA ' }] },
    { buttons: [{ ...url, example: undefined }] }, { buttons: [{ ...url, example: 'https://example.net/' }] },
    { buttons: [{ ...url, url: 'https://example.org/{{1}}/outra' }] },
    { buttons: [{ ...url, url: 'https://example.org/{{4}}' }] },
    { buttons: [{ ...url, url: 'https://example.org{{1}}' }] },
    { buttons: [{ ...url, url: 'https://user:pass@example.org/{{1}}' }] },
    { buttons: [{ ...url, url: 'javascript:alert(1)', example: undefined }] },
    { buttons: [{ ...url, url: 'https://example.org/' }] },
    { buttons: [{ ...reply, url: 'https://example.org/' }] },
    { buttons: Array.from({ length: 11 }, (_, i) => ({ ...reply, text: 'Opção ' + i })) },
  ])('recusa configuração inválida %#', change => {
    expect(CreateTextTemplateRequestSchema.safeParse({ ...template, ...change }).success).toBe(false);
  });
});
