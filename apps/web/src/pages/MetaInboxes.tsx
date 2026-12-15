import { useState } from "react";
export type Inbox = { id: string; name: string; connectionId: string | null };
type Official = { id: string; phoneNumberId: string; status: string };
export function MetaInboxes({
  boxes,
  connections,
  busy,
  save,
}: {
  boxes: Inbox[];
  connections: Official[];
  busy: boolean;
  save: (
    data: { names: string[] } | { id: string; connectionId: string },
  ) => void;
}) {
  const [draft, setDraft] = useState("");
  const names = draft
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);
  const available = connections.filter(
    (c) => c.status === "READY" && !boxes.some((b) => b.connectionId === c.id),
  );
  return (
    <section className="jrc-inboxes" aria-label="Caixas do WhatsApp oficial">
      <h2>Caixas do WhatsApp oficial</h2>
      <p>
        Organize o atendimento por área. Cada caixa pode usar um número
        autorizado. O vínculo não ativa o bot nem transfere conversas.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save({ names });
        }}
      >
        <label>
          Uma caixa por linha
          <textarea
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ex. Comercial"
            disabled={busy}
          />
        </label>
        <button
          disabled={
            busy ||
            !names.length ||
            names.length > 20 ||
            names.some((n) => n.length > 100)
          }
        >
          Salvar caixas
        </button>
      </form>
      {(names.length > 20 || names.some((n) => n.length > 100)) && (
        <p role="alert">Use até 20 nomes de até 100 caracteres cada.</p>
      )}
      {!boxes.length && <p>Nenhuma caixa cadastrada.</p>}
      <div>
        {boxes.map((b) => {
          const current = connections.find((c) => c.id === b.connectionId);
          return (
            <article key={b.id}>
              <strong>{b.name}</strong>
              {b.connectionId ? (
                <p>
                  {current?.status === "READY" ? "Vinculada" : "Indisponível"} ·
                  ID {current?.phoneNumberId ?? "desconhecido"}
                </p>
              ) : (
                <>
                  <p>Aguardando número oficial</p>
                  {available.length > 0 && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const id = new FormData(e.currentTarget).get(
                          "connection",
                        );
                        if (
                          typeof id === "string" &&
                          available.some((c) => c.id === id)
                        )
                          save({ id: b.id, connectionId: id });
                      }}
                    >
                      <select
                        required
                        name="connection"
                        aria-label={"Número de " + b.name}
                        disabled={busy}
                        defaultValue=""
                      >
                        <option value="">Escolha o ID</option>
                        {available.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.phoneNumberId}
                          </option>
                        ))}
                      </select>
                      <button disabled={busy}>Vincular</button>
                    </form>
                  )}
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
