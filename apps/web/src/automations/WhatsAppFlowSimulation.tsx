import { useState } from "react";
import type { WhatsAppFlowWait, WhatsAppFlowResponse } from "@jrc/contracts";
export function WhatsAppFlowSimulation({
  wait,
  disabled,
  onEvent,
}: {
  wait: WhatsAppFlowWait;
  disabled: boolean;
  onEvent: (event: WhatsAppFlowResponse) => void;
}) {
  const [answer, setAnswer] = useState("");
  const { waitId, nodeId } = wait;
  return (
    <section
      className="jrc-wa wa-simulation"
      aria-label="Teste de WhatsApp Flow"
    >
      <figure>
        <figcaption>WhatsApp Flow · Simulação JRC</figcaption>
        <div>{wait.body}</div>
        <strong>{wait.cta}</strong>
      </figure>
      <small>Use uma resposta fictícia. Nenhuma mensagem será enviada.</small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (answer.trim() && !disabled)
            onEvent({
              type: "FLOW_REPLY",
              nodeId,
              waitId,
              fields: { [wait.field]: answer.trim() },
            });
        }}
      >
        <label>
          Resposta de teste · {wait.field}
          <input
            value={answer}
            disabled={disabled}
            maxLength={1024}
            onChange={(e) => setAnswer(e.target.value)}
          />
        </label>
        <div className="flows-actions">
          <button
            className="flows-primary"
            disabled={disabled || !answer.trim()}
          >
            Simular conclusão
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onEvent({ type: "FLOW_ERROR", nodeId, waitId })}
          >
            Simular falha
          </button>
        </div>
      </form>
    </section>
  );
}
