import { expect, it } from 'vitest';
import { createAutomationService } from '../../src/modules/automations/service.js';
import { labGraph, labMenus } from '../flow-r05.js';
import { attendanceDatabase, seedAttendanceTenant } from './helpers/attendance.js';

it('R05 · reopens three unpublished drafts, isolates revisions and replays all nine journeys', async () => {
  const db = await attendanceDatabase();
  try {
    const { org } = await seedAttendanceTenant(db.database, false);
    const other = (await seedAttendanceTenant(db.database, false)).org;
    await db.database.pool.query(
      'INSERT INTO flow_features(organization_id,enabled) VALUES($1,true),($2,true) ON CONFLICT(organization_id) DO UPDATE SET enabled=true',
      [org, other],
    );
    const editor = createAutomationService({ transact: db.transact });
    const reader = createAutomationService({ transact: db.transact });
    const ids: string[] = [];
    for (const menu of labMenus) {
      const graph = labGraph(menu);
      const { id } = await editor.create(org, { name: menu.name + ' (inicial)', graph });
      ids.push(id);
      const edit = { name: menu.name, graph, revision: 1 };
      await editor.save(org, id, edit);
      await expect(editor.save(org, id, { ...edit, name: 'Obsoleto' }))
        .rejects.toMatchObject({ statusCode: 409 });
      await expect(reader.get(other, id)).rejects.toMatchObject({ statusCode: 404 });
      await expect(reader.save(other, id, { ...edit, name: 'Outra empresa', revision: 2 }))
        .rejects.toMatchObject({ statusCode: 409 });
      await expect(reader.simulate(other, id, { text: 'Oi' })).rejects.toMatchObject({ statusCode: 404 });
      const draft = await reader.get(org, id);
      expect(draft).toMatchObject({ name: menu.name, activeVersion: null, draft: { revision: 2 } });
      expect(draft.draft.graph).toEqual(graph);
      expect(await reader.validate(org, id)).toMatchObject({ valid: true });
      for (const { replies, expected } of [
        { replies: ['1'], expected: menu.first },
        { replies: ['0', '2'], expected: menu.second },
        { replies: ['9', '9', '9'], expected: undefined },
      ]) {
        const result = await reader.simulate(org, id, { text: 'Oi', replies });
        expect(result.status).toBe('COMPLETED');
        expect(result.state.variables.assunto).toBe(expected);
        expect(result.effects.at(-1)?.payload.text).toBe(
          expected ? `Você escolheu ${expected}. Esta é uma demonstração.` : 'Limite de tentativas atingido.',
        );
      }
      expect((await editor.get(org, id)).draft).toEqual(draft.draft);
    }
    expect((await reader.list(org)).data.map(row => row.id)).toEqual(expect.arrayContaining(ids));
    expect((await reader.list(other)).data.filter(row => ids.includes(row.id))).toEqual([]);
  } finally {
    await db.dispose();
  }
}, 60_000);
