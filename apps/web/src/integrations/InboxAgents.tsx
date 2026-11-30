import { useEffect, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import type { IntegrationRequest } from './ChatwootPanel.js';

const members = z.object({ data: z.array(z.object({
  id: z.number().int().positive(), name: z.string(), email: z.string(), assigned: z.boolean(),
})) });
type Member = z.infer<typeof members>['data'][number];

export function InboxAgents({ request, connectionId, disabled, humanInboxId, describeError }: {
  request: IntegrationRequest;
  connectionId: string;
  disabled: boolean;
  humanInboxId?: number;
  describeError?: (error: unknown) => string;
}) {
  const [users, setUsers] = useState<Member[] | null>(null);
  const [busy, setBusy] = useState(humanInboxId !== undefined);
  const [error, setError] = useState('');
  const version = useRef(0);
  const api = useRef(request);
  api.current = request;
  const path = '/connections/' + connectionId + '/agents' + (humanInboxId === undefined ? '' : '?expectedInboxId=' + humanInboxId);

  async function refresh(addIds?: number[]) {
    const current = ++version.current;
    setBusy(true);
    setUsers(null);
    setError('');
    try {
      if (addIds) {
        const updated = await api.current(path, 'POST', { userIds: addIds });
        if (current !== version.current) return;
        if (humanInboxId === undefined) {
          setUsers(members.parse(updated).data);
          return;
        }
      }
      const result = members.parse(await api.current(path));
      if (current === version.current) setUsers(result.data);
    } catch (cause) {
      if (current === version.current) setError(describeError?.(cause) ?? 'Não foi possível confirmar os atendentes desta caixa.');
    } finally {
      if (current === version.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (humanInboxId !== undefined) void refresh();
    return () => { version.current++; };
  }, [connectionId, humanInboxId]);

  function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ids = new FormData(event.currentTarget).getAll('agent').map(Number);
    if (ids.length && !busy && !disabled) void refresh(ids);
  }

  const controls = <>
    <button type="button" className="button button--secondary" disabled={disabled || busy} onClick={() => void refresh()}>Consultar atendentes</button>
    {error && <p role="alert">{error}</p>}
    {users && <form onSubmit={assign}>
      {users.map(user => <label className="integration-check" key={user.id}>
        <input type="checkbox" name="agent" value={user.id} disabled={user.assigned || busy || disabled} defaultChecked={user.assigned} />
        {user.name} · {user.email}{user.assigned && ' · Vinculado'}
      </label>)}
      {users.length ? <button className="button" disabled={busy || disabled}>Adicionar selecionados</button>
        : <p>Nenhum atendente cadastrado nesta conta.</p>}
    </form>}
  </>;
  if (humanInboxId !== undefined) return <section aria-label="Atendimento humano">
    <p role="status">{busy ? 'Conferindo atendentes…' : users?.some(user => user.assigned) ? 'Agente vinculado' : 'Aguardando agente'}</p>
    {controls}
  </section>;
  return <details><summary>Atendentes desta caixa</summary>
    <p>Vincule os atendentes que devem receber as conversas desta conexão.</p>{controls}
  </details>;
}
