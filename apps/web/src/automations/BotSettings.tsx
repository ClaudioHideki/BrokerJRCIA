import { BotDraftNavigation } from "./BotDraftNavigation.js";
import { BotDescription } from "./BotDescription.js";
import { useEffect, useRef, useState } from "react";
import type { AutomationDefinitionV1 } from "@jrc/contracts";
import { ApiClientError, type ApiClient } from "../api/client.js";
import { saveAutomation } from "./api.js";

export function BotSettings({
  item,
  suffix,
  client,
  close,
  saved,
}: {
  item: AutomationDefinitionV1;
  suffix: string;
  client: ApiClient;
  close: () => void;
  saved: (result: AutomationDefinitionV1) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(item.name),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const [description, setDescription] = useState(item.description ?? "");
  const unchanged =
    name.trim() === item.name &&
    description.trim() === (item.description ?? "");
  async function save() {
    if (busy || !name.trim() || unchanged) return;
    setBusy(true);
    setError("");
    try {
      const updated = await saveAutomation(client, {
        ...item,
        name: name.trim(),
        description: description.trim(),
      });
      if (dialog.current?.open) saved(updated);
    } catch (e) {
      setError(
        e instanceof ApiClientError && e.status === 409
          ? "O rascunho mudou. Feche e atualize a lista antes de tentar novamente."
          : "Não foi possível salvar. Verifique sua permissão e tente novamente.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="bot-dialog"
      aria-labelledby="bot-settings-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <span className="bot-kicker">IDENTIDADE</span>
        <h2 id="bot-settings-title">Configurações do bot</h2>
        <label>
          Nome do bot
          <input
            autoFocus
            required
            maxLength={120}
            disabled={busy}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p>
          Alterar a identidade salva uma revisão do rascunho. A versão em
          atendimento permanece a mesma.
        </p>
        <BotDescription
          value={description}
          onChange={setDescription}
          disabled={busy}
        />
        <dl>
          <dt>ID do bot</dt>
          <dd>{item.id}</dd>
          <dt>Revisão</dt>
          <dd>{item.draft.revision}</dd>
          <dt>Versão publicada</dt>
          <dd>{item.activeVersion ?? "Nenhuma"}</dd>
        </dl>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>
            Cancelar
          </button>
          <button
            className="bot-primary"
            disabled={busy || !name.trim() || unchanged}
          >
            {busy ? "Salvando…" : "Salvar alterações"}
          </button>
        </footer>
      </form>
      <BotDraftNavigation botId={item.id} nodes={item.draft.graph.nodes}
        suffix={suffix} locked={busy || !unchanged} />
    </dialog>
  );
}
