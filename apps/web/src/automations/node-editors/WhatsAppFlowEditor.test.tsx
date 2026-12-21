// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WhatsAppFlowEditor } from "./WhatsAppFlowEditor.js";
const id = "51ad0a82-8987-4d9c-a061-5468d57a3a86";
it("uses only authorized public IDs, distinguishes pending and revoked and previews without sending", async () => {
  const request = vi.fn().mockResolvedValue({
    connections: [
      { id, status: "READY", phoneNumberId: "12345" },
      {
        id: "91ad0a82-8987-4d9c-a061-5468d57a3a86",
        status: "REVOKED",
        phoneNumberId: "67890",
      },
    ],
  });
  const onChange = vi.fn();
  const data = {
    flowVersion: 1,
    connectionId: id,
    flowId: "54321",
    body: "Teste local",
    screen: "INICIO",
    cta: "Abrir",
  };
  render(
    <WhatsAppFlowEditor
      data={data}
      client={{ request } as never}
      editable
      onChange={onChange}
    />,
  );
  expect(await screen.findByRole("option", { name: /12345/ })).toBeVisible();
  expect(screen.queryByRole("option", { name: /67890/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Texto do botão"), {
    target: { value: "Avançar" },
  });
  expect(onChange).toHaveBeenCalledWith({ ...data, cta: "Avançar" });
  expect(screen.getByText(/flow_message_version/)).toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0]![0]).toBe("/v1/meta-onboarding");
});

it("offers the current box only after matching the authorized list, without auto-binding", async () => {
  const request = vi
    .fn()
    .mockResolvedValue({
      connections: [{ id, status: "PENDING", phoneNumberId: "12345" }],
    });
  const onChange = vi.fn();
  const data = {
    flowVersion: 1,
    connectionId: "",
    flowId: "",
    screen: "",
    body: "",
    cta: "Abrir",
  };
  const props = {
    client: { request } as never,
    data,
    editable: true,
    onChange,
  };
  const { rerender } = render(
    <WhatsAppFlowEditor {...props} preferredId={id} />,
  );
  const shortcut = await screen.findByRole("button", {
    name: "Usar caixa atual · ID 12345",
  });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(shortcut);
  expect(onChange).toHaveBeenCalledWith({ ...data, connectionId: id });
  rerender(<WhatsAppFlowEditor {...props} preferredId="another" />);
  expect(screen.queryByRole("button", { name: /Usar caixa atual/ })).toBeNull();
  rerender(
    <WhatsAppFlowEditor
      {...props}
      data={{ ...data, connectionId: id }}
      preferredId={id}
    />,
  );
  expect(screen.getByText(/tem pendências/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Usar caixa atual/ })).toBeNull();
});
it("recovers from access errors without disclosing the upstream response", async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(Error("private detail"))
    .mockResolvedValueOnce({ connections: [] });
  render(
    <WhatsAppFlowEditor
      data={{}}
      client={{ request } as never}
      editable
      onChange={vi.fn()}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Tentar novamente" }),
  );
  expect(await screen.findByText(/Nenhuma conexão disponível/)).toBeVisible();
  expect(screen.queryByText(/private detail/)).toBeNull();
});
