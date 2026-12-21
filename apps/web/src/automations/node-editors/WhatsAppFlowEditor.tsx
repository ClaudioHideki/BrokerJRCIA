import { useEffect, useState } from "react";
import {
  WhatsAppFlowConfig,
  whatsAppFlowPreview,
  type FlowNode,
} from "@jrc/contracts";
import type { ApiClient } from "../../api/client.js";
type Connection = {
  id: string;
  phoneNumberId: string;
  status: "READY" | "PENDING" | "REVOKED";
};
type Props = {
  preferredId?: string | undefined;
  client: ApiClient;
  data: FlowNode["data"];
  editable: boolean;
  onChange: (data: FlowNode["data"]) => void;
};

export function WhatsAppFlowEditor({
  preferredId,
  client,
  data,
  editable,
  onChange,
}: Props) {
  const [accounts, setAccounts] = useState<Connection[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setAccounts(null);
    client
      .request<{ connections: Connection[] }>("/v1/meta-onboarding", {
        signal: controller.signal,
      })
      .then(({ connections }) => {
        if (!controller.signal.aborted)
          setAccounts(
            connections.filter(
              (c) => c.status === "READY" || c.status === "PENDING",
            ),
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [client, attempt]);
  const preferred = accounts?.find((c) => c.id === preferredId);
  const selected = accounts?.find((c) => c.id === data.connectionId);
  const preview = selected ? whatsAppFlowPreview(data) : null;
  const parsed = WhatsAppFlowConfig.safeParse(data);
  const value = (field: string) => String(data[field] ?? "");
  const change = (field: string, next: string) => {
    if (editable) onChange({ ...data, [field]: next });
  };
  const fieldError = (key: string) =>
    !parsed.success &&
    parsed.error.issues.find((issue) => issue.path[0] === key)?.message;
  return (
    <div className="jrc-wa">
      <strong>WhatsApp Flow</strong>
      <p>
        Teste no Playground com dados fictícios. A publicação e o envio pela
        Meta estão bloqueados.
      </p>
      {preferred && !data.connectionId && (
        <button
          type="button"
          disabled={!editable}
          onClick={() => change("connectionId", preferred.id)}
        >
          Usar caixa atual · ID {preferred.phoneNumberId}
        </button>
      )}
      <label>
        Conexão oficial
        <select
          disabled={!editable || !accounts}
          value={selected?.id ?? ""}
          onChange={(e) => change("connectionId", e.target.value)}
        >
          <option value="">Escolha o ID do número</option>
          {accounts?.map((c) => (
            <option key={c.id} value={c.id}>
              ID {c.phoneNumberId} ·{" "}
              {c.status === "READY" ? "Pronta" : "Pendente"}
            </option>
          ))}
        </select>
      </label>
      {failed ? (
        <div role="alert">
          Não foi possível consultar as conexões oficiais. Confira a permissão
          de administrador.
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            Tentar novamente
          </button>
        </div>
      ) : accounts === null ? (
        <p role="status">Carregando conexões…</p>
      ) : accounts.length === 0 ? (
        <p>Nenhuma conexão disponível. Consulte WhatsApp oficial.</p>
      ) : null}
      {accounts && value("connectionId") && !selected && (
        <p role="alert">A conexão salva não está disponível.</p>
      )}
      {value("connectionId") && (
        <button
          type="button"
          disabled={!editable}
          onClick={() => change("connectionId", "")}
        >
          Remover seleção
        </button>
      )}
      {selected?.status === "PENDING" && (
        <p role="status">A conexão tem pendências na Meta.</p>
      )}
      <label>
        ID do Flow
        <input
          inputMode="numeric"
          maxLength={64}
          placeholder="ID do formulário na Meta"
          value={value("flowId")}
          onChange={(e) => {
            if (/^\d*$/.test(e.target.value)) change("flowId", e.target.value);
          }}
        />
      </label>
      <label>
        Tela inicial
        <input
          maxLength={80}
          placeholder="INICIO"
          value={value("screen")}
          onChange={(e) => change("screen", e.target.value)}
        />
      </label>
      {value("screen") && fieldError("screen") && (
        <small role="alert">{fieldError("screen")}</small>
      )}
      <label>
        Mensagem de abertura
        <textarea
          rows={3}
          maxLength={1024}
          value={value("body")}
          onChange={(e) => change("body", e.target.value)}
        />
      </label>
      <label>
        Texto do botão
        <input
          maxLength={20}
          value={value("cta")}
          onChange={(e) => change("cta", e.target.value)}
        />
      </label>
      <small>{value("cta").length}/20 caracteres</small>
      <fieldset>
        <legend>Resposta do formulário</legend>
        <label>
          Campo recebido
          <input
            maxLength={64}
            value={String(data.responseField ?? "resposta")}
            onChange={(e) => change("responseField", e.target.value)}
          />
        </label>
        {fieldError("responseField") && (
          <small role="alert">{fieldError("responseField")}</small>
        )}
        <label>
          Salvar na variável
          <input
            maxLength={64}
            value={String(data.variable ?? "respostaFlow")}
            onChange={(e) => change("variable", e.target.value)}
          />
        </label>
        {fieldError("variable") && (
          <small role="alert">{fieldError("variable")}</small>
        )}
        <label>
          Prazo em segundos
          <input
            type="number"
            min={1}
            max={604800}
            value={String(data.timeoutSeconds ?? 300)}
            onChange={(e) => {
              if (!editable) return;
              const seconds = Number(e.target.value);
              if (
                Number.isInteger(seconds) &&
                seconds >= 1 &&
                seconds <= 604800
              )
                onChange({ ...data, timeoutSeconds: seconds });
            }}
          />
        </label>
        <small>
          Conecte conclusão, prazo esgotado e falha. Use apenas dados de teste.
        </small>
      </fieldset>
      <figure aria-label="Prévia da mensagem">
        <figcaption>Prévia JRC</figcaption>
        <div>{value("body") || "Sua mensagem"}</div>
        <strong>{value("cta") || "Abrir formulário"}</strong>
      </figure>
      {preview ? (
        <details>
          <summary>Conferir dados da prévia</summary>
          <pre>{JSON.stringify(preview, null, 2)}</pre>
        </details>
      ) : (
        <small>
          Selecione uma conexão e preencha todos os campos para conferir os
          dados.
        </small>
      )}
      <p>
        Confira o ID e a tela inicial no WhatsApp Manager. O Broker não verifica
        o formulário na Meta nesta etapa.
      </p>
    </div>
  );
}
