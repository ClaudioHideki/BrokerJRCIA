import { describe, expect, it, vi } from 'vitest';

import {
  MetaCloudClient,
  type MetaCloudFetch,
} from '../src/meta/cloud-client.js';

const options = {
  accessToken: 'server-owned-token',
  graphVersion: 'v23.0',
  phoneNumberId: '123456789012345',
  wabaId: '987654321098765',
} as const;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('MetaCloudClient configuration', () => {
  it.each([
    [{ ...options, graphVersion: 'latest' }],
    [{ ...options, graphVersion: 'v23.0/../../me' }],
    [{ ...options, phoneNumberId: 'phone-1' }],
    [{ ...options, wabaId: 'https://attacker.invalid' }],
    [{ ...options, accessToken: '' }],
    [{ ...options, accessToken: 'token\nX-Injected: yes' }],
    [{ ...options, timeoutMs: 0 }],
    [{ ...options, maxResponseBytes: 0 }],
    [{ ...options, maxTemplatePages: 0 }],
  ])('rejects invalid server configuration without exposing its value', (invalid) => {
    expect(() => new MetaCloudClient(invalid)).toThrowError(
      expect.objectContaining({
        code: 'INVALID_META_CONFIGURATION',
        message: 'INVALID_META_CONFIGURATION',
      }),
    );
  });
});

describe('MetaCloudClient sends', () => {
  it('sends text to the fixed Graph host and returns an acceptance, not delivery', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({
      messaging_product: 'whatsapp',
      contacts: [{ input: '5511999999999', wa_id: '5511999999999' }],
      messages: [{ id: 'wamid.accepted-1' }],
    }));
    const client = new MetaCloudClient({ ...options, fetch });

    const result = await client.sendText('5511999999999', 'Olá');

    expect(result).toEqual({ status: 'ACCEPTED', upstreamMessageId: 'wamid.accepted-1' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [input, init] = fetch.mock.calls[0] ?? [];
    expect(String(input)).toBe(
      'https://graph.facebook.com/v23.0/123456789012345/messages',
    );
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer server-owned-token',
    );
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5511999999999',
      type: 'text',
      text: { body: 'Olá' },
    });
  });

  it('sends a template with language and optional components', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({
      messaging_product: 'whatsapp',
      contacts: [{ input: '5511999999999', wa_id: '5511999999999' }],
      messages: [{ id: 'wamid.accepted-2' }],
    }));
    const client = new MetaCloudClient({ ...options, fetch });

    await client.sendTemplate('5511999999999', {
      name: 'pedido_pronto',
      language: 'pt_BR',
      components: [{
        type: 'body',
        parameters: [{ type: 'text', text: '42' }],
      }],
    });

    const [, init] = fetch.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5511999999999',
      type: 'template',
      template: {
        name: 'pedido_pronto',
        language: { code: 'pt_BR' },
        components: [{
          type: 'body',
          parameters: [{ type: 'text', text: '42' }],
        }],
      },
    });
  });

  it.each([
    ['invalid recipient', (client: MetaCloudClient) => client.sendText('not-a-number', 'hello')],
    ['empty text', (client: MetaCloudClient) => client.sendText('5511999999999', '')],
    ['oversized text', (client: MetaCloudClient) => client.sendText('5511999999999', 'x'.repeat(4_097))],
    ['invalid template name', (client: MetaCloudClient) => client.sendTemplate(
      '5511999999999',
      { name: 'UPPERCASE', language: 'pt_BR' },
    )],
    ['invalid template language', (client: MetaCloudClient) => client.sendTemplate(
      '5511999999999',
      { name: 'pedido_pronto', language: '../pt_BR' },
    )],
    ['non-JSON template components', (client: MetaCloudClient) => {
      const component: Record<string, unknown> = { type: 'body' };
      component.self = component;
      return client.sendTemplate(
        '5511999999999',
        { name: 'pedido_pronto', language: 'pt_BR', components: [component] },
      );
    }],
  ])('rejects %s before a request is attempted', async (_case, invoke) => {
    const fetch = vi.fn<MetaCloudFetch>();
    const client = new MetaCloudClient({ ...options, fetch });

    await expect(invoke(client)).rejects.toMatchObject({ code: 'INVALID_META_INPUT' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['a network failure', () => Promise.reject(new Error('socket included-secret'))],
    ['a 5xx response', () => Promise.resolve(new Response('sensitive upstream body', { status: 503 }))],
    ['a malformed 2xx response', () => Promise.resolve(jsonResponse({ messages: [] }))],
  ])('maps %s to UNKNOWN without retry or leaked details', async (_case, behavior) => {
    const fetch = vi.fn<MetaCloudFetch>().mockImplementation(behavior);
    const client = new MetaCloudClient({ ...options, fetch });

    const rejection = client.sendText('5511999999999', 'hello');

    await expect(rejection).rejects.toMatchObject({
      code: 'META_SEND_UNKNOWN',
      message: 'META_SEND_UNKNOWN',
    });
    await expect(rejection).rejects.not.toHaveProperty('cause');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('maps timeout to UNKNOWN and aborts the single request', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockImplementation((_input, init) => (
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      })
    ));
    const client = new MetaCloudClient({ ...options, fetch, timeoutMs: 5 });

    await expect(client.sendText('5511999999999', 'hello')).rejects.toMatchObject({
      code: 'META_SEND_UNKNOWN',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('treats a bounded-response overflow after POST as UNKNOWN', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(new Response('x'.repeat(129), {
      status: 200,
    }));
    const client = new MetaCloudClient({ ...options, fetch, maxResponseBytes: 128 });

    await expect(client.sendText('5511999999999', 'hello')).rejects.toMatchObject({
      code: 'META_SEND_UNKNOWN',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('maps a definite 4xx rejection without leaking the response body', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(
      new Response('customer payload and server-owned-token', { status: 400 }),
    );
    const client = new MetaCloudClient({ ...options, fetch });

    const rejection = client.sendText('5511999999999', 'hello');

    await expect(rejection).rejects.toMatchObject({
      code: 'META_REQUEST_REJECTED',
      message: 'META_REQUEST_REJECTED',
    });
    await expect(rejection).rejects.not.toHaveProperty('cause');
  });
});

describe('MetaCloudClient template creation', () => {
  it.each([true, false])('sends ordered positional examples and two quick replies (footer=%s)', async footer => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({ id: '123456', status: 'PENDING' }));
    const buttons = [{ type: 'QUICK_REPLY' as const, text: 'Tenho uma dúvida' }, { type: 'QUICK_REPLY' as const, text: 'Finalizar' }];
    const body = 'Olá, {{1}}!\nO item {{2}} ainda está disponível para compra.';
    await new MetaCloudClient({ ...options, fetch }).createTextTemplate({
      name: 'lembrete', language: 'pt_BR', category: 'MARKETING', body, bodyExamples: ['Ana', 'Exemplo'],
      ...(footer ? { footer: 'Responda SAIR para parar.' } : {}), buttons,
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      name: 'lembrete', language: 'pt_BR', category: 'MARKETING',
      components: [
        { type: 'BODY', text: body, example: { body_text: [['Ana', 'Exemplo']] } },
        ...(footer ? [{ type: 'FOOTER', text: 'Responda SAIR para parar.' }] : []),
        { type: 'BUTTONS', buttons },
      ],
    });
  });
  it('keeps the URL at index zero with its own sample, apart from header and body', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({ id: '123456', status: 'PENDING' }));
    const body = 'Olá, {{1}}! Para comprar {{2}}, use o cupom {{3}} na loja.';
    await new MetaCloudClient({ ...options, fetch }).createTextTemplate({
      name: 'continuar', language: 'pt_BR', category: 'MARKETING', body,
      header: 'Oferta de {{1}}', headerExample: 'junho', bodyExamples: ['Ana', 'Produto', 'CUPOM'],
      buttons: [{ type: 'URL', text: 'Comprar', url: 'https://example.org/{{1}}', example: 'loja-01' },
        { type: 'QUICK_REPLY', text: 'Tenho uma dúvida' }],
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)).components).toEqual([
      { type: 'HEADER', format: 'TEXT', text: 'Oferta de {{1}}', example: { header_text: ['junho'] } },
      { type: 'BODY', text: body, example: { body_text: [['Ana', 'Produto', 'CUPOM']] } },
      { type: 'BUTTONS', buttons: [
        { type: 'URL', text: 'Comprar', url: 'https://example.org/{{1}}', example: ['loja-01'] },
        { type: 'QUICK_REPLY', text: 'Tenho uma dúvida' },
      ] },
    ]);
  });
  it('rejects incomplete buttons even when the body is fixed before any Graph request', async () => {
    const fetch = vi.fn<MetaCloudFetch>();
    await expect(new MetaCloudClient({ ...options, fetch }).createTextTemplate({
      name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'Veja seu pedido.',
      buttons: [{ type: 'URL', text: 'Ver', url: 'https://example.org/{{1}}' }],
    })).rejects.toMatchObject({ code: 'INVALID_META_INPUT' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('submits a fixed text BODY to the channel WABA and reports review status', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({
      id: '1627019861106475', status: 'PENDING', category: 'UTILITY',
    }));
    const client = new MetaCloudClient({ ...options, fetch });

    await expect(client.createTextTemplate({
      name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY',
      body: 'Seu pedido está pronto para retirada.',
    })).resolves.toEqual({ id: '1627019861106475', status: 'PENDING', category: 'UTILITY' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://graph.facebook.com/v23.0/987654321098765/message_templates');
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer server-owned-token');
    expect(JSON.parse(String(init?.body))).toEqual({
      name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY',
      components: [{ type: 'BODY', text: 'Seu pedido está pronto para retirada.' }],
    });
  });

  it.each([
    { name: 'Uppercase', language: 'pt_BR', category: 'UTILITY', body: 'Olá' },
    { name: 'aviso', language: '../pt_BR', category: 'UTILITY', body: 'Olá' },
    { name: 'aviso', language: 'pt_BR', category: 'AUTHENTICATION', body: 'Olá' },
    { name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'Olá {{1}}' },
    { name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'x'.repeat(1025) },
  ])('rejects unsupported static template input before Graph', async input => {
    const fetch = vi.fn<MetaCloudFetch>();
    await expect(new MetaCloudClient({ ...options, fetch }).createTextTemplate(input as never))
      .rejects.toMatchObject({ code: 'INVALID_META_INPUT' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('maps definite Graph rejection without leaking provider body', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(
      new Response('server-owned-token and customer data', { status: 400 }),
    );
    const input = { name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'Olá' } as const;
    const failure = new MetaCloudClient({ ...options, fetch }).createTextTemplate(input);
    await expect(failure).rejects.toMatchObject({ code: 'META_REQUEST_REJECTED' });
    await expect(failure).rejects.not.toHaveProperty('cause');
  });

  it.each([401, 403, 429])('keeps a %i template POST uncertain instead of permanently rejected', async status => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(
      new Response('server-owned-token and customer data', { status }),
    );
    const client = new MetaCloudClient({ ...options, fetch });
    await expect(client.createTextTemplate({
      name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'Olá',
    })).rejects.toMatchObject({ code: 'META_TEMPLATE_SUBMISSION_UNKNOWN' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('accepts a successful Graph response containing only the new template ID', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({ id: '10001' }));
    const input = { name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'Olá' } as const;
    await expect(new MetaCloudClient({ ...options, fetch }).createTextTemplate(input))
      .resolves.toEqual({ id: '10001' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('keeps a successful POST with no ID uncertain and does not resubmit it', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({ success: true }));
    const input = { name: 'aviso', language: 'pt_BR', category: 'UTILITY', body: 'Olá' } as const;
    await expect(new MetaCloudClient({ ...options, fetch }).createTextTemplate(input))
      .rejects.toMatchObject({ code: 'META_TEMPLATE_SUBMISSION_UNKNOWN' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('MetaCloudClient template listing', () => {
  it('finds one template by name and language using the WABA-scoped Meta filter', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse({ data: [
      { id: '10001', name: 'aviso_entrega', language: 'en_US', status: 'APPROVED', category: 'UTILITY', components: [] },
      { id: '10002', name: 'aviso_entrega', language: 'pt_BR', status: 'PENDING', category: 'UTILITY', components: [{ type: 'BODY', text: 'Pronto.' }] },
    ] }));
    const client = new MetaCloudClient({ ...options, fetch });
    await expect(client.findTemplateByName('aviso_entrega', 'pt_BR')).resolves.toMatchObject({ id: '10002' });
    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://graph.facebook.com/v23.0/987654321098765/message_templates?limit=100&name=aviso_entrega',
    );
  });
  it('paginates with validated cursors on the fixed host and ignores provider next URLs', async () => {
    const fetch = vi.fn<MetaCloudFetch>()
      .mockResolvedValueOnce(jsonResponse({
        data: [{
          id: '10001',
          name: 'pedido_pronto',
          language: 'pt_BR',
          status: 'APPROVED',
          category: 'UTILITY',
          components: [{ type: 'BODY', text: 'Pedido {{1}} pronto' }],
        }],
        paging: {
          cursors: { before: 'before-1', after: 'cursor /+= 2' },
          next: 'https://attacker.invalid/steal-token',
        },
      }))
      .mockResolvedValueOnce(jsonResponse({
        data: [{
          id: '10002',
          name: 'boas_vindas',
          language: 'pt_BR',
          status: 'PAUSED',
          category: 'MARKETING',
          components: [],
        }],
        paging: { cursors: { before: 'before-2', after: 'unused-last-cursor' } },
      }));
    const client = new MetaCloudClient({ ...options, fetch });

    const templates = await client.listTemplates();

    expect(templates).toEqual([
      {
        id: '10001',
        name: 'pedido_pronto',
        language: 'pt_BR',
        status: 'APPROVED',
        category: 'UTILITY',
        components: [{ type: 'BODY', text: 'Pedido {{1}} pronto' }],
      },
      {
        id: '10002',
        name: 'boas_vindas',
        language: 'pt_BR',
        status: 'PAUSED',
        category: 'MARKETING',
        components: [],
      },
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://graph.facebook.com/v23.0/987654321098765/message_templates?limit=100',
    );
    expect(String(fetch.mock.calls[1]?.[0])).toBe(
      'https://graph.facebook.com/v23.0/987654321098765/message_templates?limit=100&after=cursor+%2F%2B%3D+2',
    );
    for (const [, init] of fetch.mock.calls) {
      expect(new Headers(init?.headers).get('authorization')).toBe(
        'Bearer server-owned-token',
      );
      expect(init?.redirect).toBe('error');
    }
  });

  it.each([
    ['malformed template data', { data: [{ id: '10001', name: '' }] }],
    ['an oversized cursor', {
      data: [],
      paging: { cursors: { after: 'x'.repeat(2_049) }, next: 'https://graph.facebook.com/next' },
    }],
  ])('rejects %s as an invalid provider response', async (_case, body) => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse(body));
    const client = new MetaCloudClient({ ...options, fetch });

    await expect(client.listTemplates()).rejects.toMatchObject({
      code: 'META_INVALID_RESPONSE',
      message: 'META_INVALID_RESPONSE',
    });
  });

  it('rejects a repeated pagination cursor instead of looping', async () => {
    const page = {
      data: [],
      paging: {
        cursors: { after: 'same-cursor' },
        next: 'https://graph.facebook.com/ignored',
      },
    };
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(jsonResponse(page));
    const client = new MetaCloudClient({ ...options, fetch });

    await expect(client.listTemplates()).rejects.toMatchObject({
      code: 'META_INVALID_RESPONSE',
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('bounds the number of template pages', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockImplementation(async (input) => {
      const cursor = new URL(String(input)).searchParams.get('after') ?? 'first';
      return jsonResponse({
        data: [],
        paging: {
          cursors: { after: `after-${cursor}` },
          next: 'https://graph.facebook.com/ignored',
        },
      });
    });
    const client = new MetaCloudClient({ ...options, fetch, maxTemplatePages: 2 });

    await expect(client.listTemplates()).rejects.toMatchObject({
      code: 'META_INVALID_RESPONSE',
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('bounds GET response bytes before parsing', async () => {
    const fetch = vi.fn<MetaCloudFetch>().mockResolvedValue(
      new Response(JSON.stringify({ data: [], padding: 'x'.repeat(200) }), { status: 200 }),
    );
    const client = new MetaCloudClient({ ...options, fetch, maxResponseBytes: 128 });

    await expect(client.listTemplates()).rejects.toMatchObject({
      code: 'META_RESPONSE_TOO_LARGE',
    });
  });
});
