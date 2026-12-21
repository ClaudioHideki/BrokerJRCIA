// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { it, expect } from "vitest";
import { BotDraftNavigation } from "./BotDraftNavigation.js";

const nodes = [
  { id: "menu", label: "Assuntos", type: "menu" },
  { id: "agenda", label: "Expediente", type: "schedule" },
  { id: "bot.ia", label: "Resumo", type: "ai-summarize" },
  { id: "api:2", label: "Consultar", type: "http" },
  { id: "oficial", label: "Cadastro", type: "whatsapp-flow" },
  { id: "fila", label: "Equipe", type: "handoff" },
  { id: "grupo", label: "Financeiro", type: "subflow" },
];

function open(dirty=false) {
  render(<MemoryRouter><BotDraftNavigation botId="abc" nodes={nodes}
    suffix="?channel=f0bb79ec-4c68-4045-a4e7-4934676a152d&area=flow"
    locked={dirty} /></MemoryRouter>);
}

it("groups the draft and keeps channel context when jumping to a specific block",()=>{
  open();
  const nav=within(screen.getByRole("navigation",{name:"Configuração do fluxo"}));
  for(const name of ["Comportamento","Atendimento humano","Integrações","Inteligência artificial","WhatsApp Flow","Subfluxos"]) {
    expect(nav.getByText(name)).toBeInTheDocument();
  }
  expect(nav.getByText("Consultar")).toHaveAttribute("href","/automations/abc/edit?channel=f0bb79ec-4c68-4045-a4e7-4934676a152d&area=flow&node=api%3A2");
  expect(nav.getByText("Caixas e números da Meta")).toHaveAttribute("href","/channels/meta/connect");
  expect(nav.getByText("Cadastro")).toBeInTheDocument();
  expect(nav.getByText(/somente no simulador/i)).toBeInTheDocument();
});

it("prevents navigation while the identity has unsaved changes",()=>{
  open(true);
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText(/salve ou cancele/i)).toBeVisible();
});
