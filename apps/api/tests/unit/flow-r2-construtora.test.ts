import { describe, expect, it } from 'vitest';
import { validateAutomationGraph } from '@jrc/contracts';
import { prepareMenuRoute } from '../../../web/src/automations/ligo.js';
import { simulateConversation } from '../../src/modules/automations/simulation.js';

// R2 snapshot: fields beyond the title and prompt, grouped by diagram index.
// No source labels, IDs, external actions or implied option-to-edge mappings.
const menuSizes = [
  [3, 2, 2, 2, 3, 3, 2, 2, 3, 4], [], [], [], [2, 2], [], [],
  [2, 5, 5], [4, 3], [3], [2, 2, 9, 3],
];

const cases = menuSizes.flatMap((sizes, diagram) =>
  sizes.map((size, index) => ({ diagram, index, size })));

describe.each(cases)('Construtora R2 · diagram $diagram · menu $index · $size options', ({ diagram, index, size }) => {
  const labels = Array.from({ length: size }, (_, i) => `Grupo ${diagram}, menu ${index}, item ${i + 1}`);
  const graph = prepareMenuRoute({
    id: String(index + 1).padStart(24, '0'), type: 'Menu', position: { x: 0, y: 0 },
    fields: ['Menu', 'Assunto', ...labels],
  });
  const preview = (events: Array<{ type: 'MESSAGE'; text: string } | { type: 'ELAPSE'; seconds: number }>) =>
    simulateConversation(
      { graph, version: 1, runtimeStateVersion: 2, automationId: '11111111-1111-4111-8111-111111111111' },
      { text: 'Oi', events, clock: '2026-12-15T12:00:00Z' },
      async () => { throw new Error('No subflows in a local menu trial'); },
    );

  it.each(labels.map((label, i) => ({ label, number: String(i + 1) })))(
    'selects $number after a correction, without calling a destination',
    async ({ label, number }) => {
      const result = await preview([{ type: 'MESSAGE', text: '0' }, { type: 'MESSAGE', text: number }]);
      expect(result.status).toBe('COMPLETED');
      expect(result.state.variables.escolha).toBe(number);
      expect(result.effects.map(effect => effect.kind)).toEqual(['SEND_TEXT', 'SEND_TEXT', 'SEND_TEXT']);
      expect(result.effects[0]?.payload.text).toContain(`${number} - ${label}`);
      expect(result.effects.at(-1)?.nodeId).toBe('result-option-' + number);
    },
  );

  it('treats 0 as invalid even where 9 is a valid choice', async () => {
    expect(validateAutomationGraph(graph)).toEqual([]);
    const result = await preview([0, 0, 0].map(() => ({ type: 'MESSAGE' as const, text: '0' })));
    expect(result.status).toBe('COMPLETED');
    expect(result.state.variables.escolha).toBeUndefined();
    expect(result.effects.at(-1)?.nodeId).toBe('result-exhausted');
  });

  it('expires at the local rehearsal deadline, without selecting an option', async () => {
    const result = await preview([{ type: 'ELAPSE', seconds: 300 }]);
    expect(result.status).toBe('COMPLETED');
    expect(result.state.variables.escolha).toBeUndefined();
    expect(result.effects.at(-1)?.nodeId).toBe('result-timeout');
  });
});
