import type { AutomationGraphV1 } from "./automations-v1.js";

// A native, editable example. Each reminder opens a fresh durable input wait.
export function idleReceptionFlow(holidays: string[] = []): AutomationGraphV1 {
  const nodes: AutomationGraphV1["nodes"] = [],
    edges: AutomationGraphV1["edges"] = [];
  function node(
    id: string,
    type: string,
    label: string,
    x: number,
    y: number,
    data: Record<string, unknown> = {},
  ) {
    nodes.push({ id, type, label, position: { x, y }, data });
  }
  function edge(source: string, target: string, port = "next") {
    edges.push({ id: source + "-" + port, source, target, port });
  }
  node("start", "start", "Início", 60, 60);
  node("hours", "schedule", "Expediente", 360, 60, {
    timezone: "America/Sao_Paulo",
    weekly: [1, 2, 3, 4, 5].map((day) => ({
      day,
      start: "08:30",
      end: day === 5 ? "16:45" : "17:45",
    })),
    exceptions: holidays.map((date) => ({ date, intervals: [] })),
  });
  node("closed", "message", "Fora do expediente", 700, 60, {
    text: "Estamos fora do horário de atendimento.",
  });
  edge("start", "hours");
  edge("hours", "closed", "closed");
  edge("closed", "end");
  edge("hours", "ask0", "open");
  const prompts = [
    "Como podemos ajudar? Digite MENU para recomeçar ou SAIR para encerrar.",
    "Ainda precisa de ajuda?",
    "Aguardamos sua resposta.",
    "A sessão termina em um minuto.",
  ];
  for (const [i, text] of prompts.entries()) {
    const id = "ask" + i;
    node(
      id,
      "input",
      i ? "Lembrete de " + i * 5 + " minutos" : "Coletar solicitação",
      360,
      300 + i * 230,
      {
        inputConfigVersion: 1,
        variable: "answer",
        text,
        timeoutSeconds: i === 3 ? 60 : 300,
      },
    );
    edge(id, "menu");
    edge(id, i === 3 ? "expired" : "ask" + (i + 1), "timeout");
  }
  node("menu", "condition", "Recomeçar?", 700, 360, {
    field: "answer",
    operator: "equals",
    value: "MENU",
    comparisonMode: "JRC_NORMALIZED",
  });
  node("exit", "condition", "Encerrar?", 1020, 360, {
    field: "answer",
    operator: "equals",
    value: "SAIR",
    comparisonMode: "JRC_NORMALIZED",
  });
  node("accepted", "message", "Confirmar resposta", 1320, 600, {
    text: "Resposta registrada.",
  });
  node("expired", "message", "Prazo encerrado", 1040, 990, {
    text: "Sessão encerrada por inatividade.",
  });
  node("end", "end", "Encerrar", 1660, 360);
  edge("menu", "ask0", "yes");
  edge("menu", "exit", "no");
  edge("exit", "end", "yes");
  edge("exit", "accepted", "no");
  edge("accepted", "end");
  edge("expired", "end");
  return { nodes, edges };
}
