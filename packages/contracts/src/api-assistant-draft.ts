import type {AutomationGraphV1} from './automations-v1.js';
export function apiAssistantDraft(): AutomationGraphV1 {
  const nodes: AutomationGraphV1["nodes"] = [
    {
      id: "start",
      type: "start",
      label: "Mensagem recebida",
      position: { x: 60, y: 180 },
      data: {},
    },
    {
      id: "lookup",
      type: "http",
      label: "Consultar API v2",
      position: { x: 380, y: 180 },
      data: {
        httpConfigVersion: 2,
        method: "POST",
        url: "",
        credentialId: "",
        headers: {},
        queryParameters: {},
        bodyJson: '{"pergunta":"{{message}}"}',
        target: "consulta", responseMode:"body",
        timeoutMs: 15000,
        retryAttempts: 0,
        maxResponseBytes: 32768,
      },
    },
    {
      id: "summary",
      type: "ai-summarize",
      label: "Resumir com IA",
      position: { x: 750, y: 80 },
      data: {
        aiConfigVersion: 1,
        operation: "summarize",
        credentialId: "",
        model: "",
        content: "{{consulta}}",
        target: "resumo",
        timeoutMs: 15000,
        maxOutputTokens: 256,
        maxResponseBytes: 32768,
        maxCostMicros: 100000,
      },
    },
    {
      id: "answer",
      type: "message",
      label: "Resposta ao cliente",
      position: { x: 1090, y: 80 },
      data: { text: "{{resumo}}" },
    },
    {
      id: "problem",
      type: "message",
      label: "Consulta indisponível",
      position: { x: 1090, y: 500 },
      data: { text: "Não foi possível concluir a consulta agora." },
    },
    {
      id: "end",
      type: "end",
      label: "Encerrar",
      position: { x: 1430, y: 180 },
      data: {},
    },
  ];
  const edge = (source: string, port: string, target: string) => ({
    id: source + "-" + port,
    source,
    port,
    target,
  });
  return {
    nodes,
    edges: [
      edge("start", "next", "lookup"),
      edge("lookup", "success", "summary"),
      edge("summary", "success", "answer"),
      edge("answer", "next", "end"),
      edge("problem", "next", "end"),
      ...["client_error", "server_error", "timeout", "unknown"].map((port) =>
        edge("lookup", port, "problem"),
      ),
      ...["error", "timeout", "unknown"].map((port) =>
        edge("summary", port, "problem"),
      ),
    ],
  };
}
