import { Pool } from 'pg';
import { welcomeFlow } from '@jrc/contracts';
import { withOrganizationTransaction } from '../../src/db/tenant-transaction.js';
import { connectionStringForRole } from './helpers/task7.js';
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

it('R05 · isolates script drafts, rejects stale writes and executes the reopened revision', async () => {
  const db = await attendanceDatabase();
  try {
    const { org } = await seedAttendanceTenant(db.database, false);
    const other = (await seedAttendanceTenant(db.database, false)).org;
    await db.database.pool.query(
      'INSERT INTO flow_features(organization_id,enabled) VALUES($1,true),($2,true) ON CONFLICT(organization_id) DO UPDATE SET enabled=true',
      [org, other],
    );
    const editor = createAutomationService({ transact: db.transact });
    const initial = { name: 'Oficina de testes', description: 'Sem canal', graph: welcomeFlow() };
    const { id } = await editor.create(org, initial, 'script-draft');
    const second = await editor.create(other, initial, 'script-draft');
    expect(second.id).not.toBe(id);

    function scriptGraph(variable: string, template: string, transform: 'upper' | 'trim') {
      const graph = welcomeFlow();
      const entry = graph.edges.find(edge => edge.source === 'start')!;
      const message = graph.nodes.find(node => node.id === entry.target)!;
      message.data.text = '{{' + variable + '}}';
      const scriptV1 = { op: 'template', variable, template, transform };
      graph.nodes.push({
        id: 'script', label: 'Gerar saudação', type: 'variable',
        position: { x: 200, y: 80 }, data: { variable, scriptV1 },
      });
      entry.target = 'script';
      graph.edges.push({ id: 'next-script', source: 'script', target: message.id, port: 'next' });
      return graph;
    }

    const firstEdit = { ...initial, revision: 1, graph: scriptGraph('saudacao_lab', 'Olá, {{message}}!', 'upper') };
    const revision = await editor.save(org, id, firstEdit);
    expect(revision.draft.revision).toBe(2);
    expect(await editor.validate(org, id)).toMatchObject({ valid: true, errors: [] });
    const firstRun = await editor.simulate(org, id, { text: 'Lia' });
    expect(firstRun.state.variables.saudacao_lab).toBe('OLÁ, LIA!');
    expect(firstRun.effects.at(-1)?.payload.text).toBe('OLÁ, LIA!');

    const next = {
      ...initial, name: 'Oficina editada', revision: 2,
      graph: scriptGraph('resposta_lab', '{{message}} | JRC', 'trim'),
    };
    await expect(editor.get(other, id)).rejects.toMatchObject({ code: 'AUTOMATION_NOT_FOUND' });
    await expect(editor.save(other, id, next)).rejects.toMatchObject({ code: 'AUTOMATION_CHANGED' });
    await editor.save(org, id, next);
    await expect(editor.save(org, id, firstEdit)).rejects.toMatchObject({ code: 'AUTOMATION_CHANGED' });

    const pool = new Pool({ connectionString: connectionStringForRole(db.database.connectionString, 'jrc_app') });
    try {
      const reader = createAutomationService({ transact: (tenant, work) => withOrganizationTransaction(pool, tenant, work) });
      const draft = await reader.get(org, id);
      expect(draft).toMatchObject({
        name: next.name, description: initial.description, lifecycleStatus: 'DRAFT', activeVersion: null,
        draft: { revision: 3, graph: next.graph },
      });
      expect(await reader.validate(org, id)).toMatchObject({ valid: true, errors: [] });
      const result = await reader.simulate(org, id, { text: 'Lia' });
      expect(result.status).toBe('COMPLETED');
      expect(result.state.variables.resposta_lab).toBe('Lia | JRC');
      expect(result.state.variables).not.toHaveProperty('saudacao_lab');
      expect(result.effects.at(-1)?.payload.text).toBe('Lia | JRC');
      expect(await reader.get(other, second.id)).toMatchObject({
        name: initial.name, draft: { revision: 1, graph: initial.graph },
      });
      expect((await reader.get(org, id)).draft).toEqual(draft.draft);
    } finally {
      await pool.end();
    }
  } finally {
    await db.dispose();
  }
}, 60_000);
