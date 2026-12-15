// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WhatsAppFlowSimulation } from "./WhatsAppFlowSimulation.js";
it("offers only synthetic replies and fails without sending", () => {
  const onEvent = vi.fn(),
    wait = {
      nodeId: "form",
      waitId: "11111111-1111-4111-8111-111111111111",
      field: "setor",
      body: "Olá",
      cta: "Abrir",
    };
  render(
    <WhatsAppFlowSimulation wait={wait} disabled={false} onEvent={onEvent} />,
  );
  const ok = screen.getByRole("button", { name: "Simular conclusão" });
  expect(ok).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Resposta de teste · setor"), {
    target: { value: "Suporte" },
  });
  fireEvent.click(ok);
  expect(onEvent).toHaveBeenCalledWith({
    type: "FLOW_REPLY",
    nodeId: "form",
    waitId: wait.waitId,
    fields: { setor: "Suporte" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Simular falha" }));
  expect(onEvent).toHaveBeenLastCalledWith({
    type: "FLOW_ERROR",
    nodeId: "form",
    waitId: wait.waitId,
  });
});
