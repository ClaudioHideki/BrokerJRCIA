import { describe, expect, it } from 'vitest';
import { validateAutomationGraph } from '@jrc/contracts';
import { simulateConversation } from '../../src/modules/automations/simulation.js';
import { labMenus, labGraph } from '../flow-r05.js';

describe.each(labMenus)('R05 Playground · $name', menu => {
  const graph = labGraph(menu);
  const root = {
    automationId: '11111111-1111-4111-8111-111111111111',
    version: 1, runtimeStateVersion: 2 as const, graph,
  };
  const preview = (...replies: string[]) => simulateConversation(
    root, { text: 'Oi', replies, clock: '2026-12-15T12:00:00Z' },
    async () => { throw new Error('Unexpected dependency'); },
  );
  const prompt = `Olá! Escolha o assunto para continuar.\n1 - ${menu.first}\n2 - ${menu.second}`;
  const correction = `Escolha uma das opções do menu.\n${prompt}`;
  it('accepts 1 and ends after the first route', async () => {
    expect(validateAutomationGraph(graph)).toEqual([]);
    const result = await preview('1');
    expect(result.status).toBe('COMPLETED');
    expect(result.state.variables.assunto).toBe(menu.first);
    expect(result.effects.map(effect => effect.payload.text))
      .toEqual([prompt, `Você escolheu ${menu.first}. Esta é uma demonstração.`]);
  });
  it('corrects 0, keeping the menu active until 2', async () => {
    const waiting = await preview('0');
    expect(waiting.status).toBe('WAITING');
    expect(waiting.state.variables.assunto).toBeUndefined();
    const result = await preview('0', '2');
    expect(result.status).toBe('COMPLETED');
    expect(result.state.variables.assunto).toBe(menu.second);
    expect(result.effects.map(effect => effect.payload.text))
      .toEqual([prompt, correction, `Você escolheu ${menu.second}. Esta é uma demonstração.`]);
  });
  it('ends on the third 9, without a false choice or a fourth prompt', async () => {
    const result = await preview('9', '9', '9');
    expect(result.status).toBe('COMPLETED');
    expect(result.state.waiting).toBeUndefined();
    expect(result.state.variables.assunto).toBeUndefined();
    expect(result.effects.map(effect => effect.payload.text))
      .toEqual([prompt, correction, correction, 'Limite de tentativas atingido.']);
    await expect(preview('9', '9', '9', '1')).rejects.toThrow('AUTOMATION_SIMULATION_NOT_WAITING');
  });
});
