# Eventos, filas e retomadas

| Origem | Processamento | Resultado esperado | Evidência |
|---|---|---|---|
| Digitação, filtro e próxima página | Consulta HTTP. Descartar respostas de gerações anteriores | Lista da empresa e do filtro atual | ligo-r2.test.ts e bot-workspace.spec.ts |
| Criar ou editar identidade | Requisição síncrona, sem fila | Revisão persistida ou conflito, sem ativar canal | bot-workspace.spec.ts |
| Importar lote | Transação e trava por origem | Todos os diagramas ou nenhum | ligo-r2.test.ts |
| Testar | Reexecução com relógio e eventos MESSAGE ou ELAPSE | Rastro e efeitos locais | AutomationStudio.test.tsx e ligo-session.test.ts |
| Expirar coleta | Worker nativo retoma a espera persistida | Descartar duplicata. MENU cria outra espera. SAIR encerra | automation-input-timeout.test.ts |

Ver [motor](../MOTOR_EXECUCAO.md) para a sequência de avisos aos 5, 10 e 15 minutos e fim aos 16. A simulação usa tempo controlado. A prova do worker usa banco descartável. Não houve entrega física. Geração assíncrona de relatórios, callbacks externos e eventos globais continuam pendentes de contrato e prova.

A navegação entre conta oficial e Flow não gera envio, evento de ativação ou inscrição Meta. Cada captura em sequência inicia uma espera nativa independente. Uma mensagem aceita segue next. O prazo da primeira pergunta, quando configurado, segue timeout sem criar a espera da segunda. A prova foi por simulação local.

O nó whatsapp-flow existe apenas em rascunho. Os nomes completed, timeout e error são portas propostas e não registram eventos reais. Não criar espera nem despachar mensagem por uma prévia. A validação do grafo recusa o nó antes da simulação e da publicação.

## Flow e atendimento

O Playground trata FLOW_REPLY, FLOW_ERROR e expiração com espera vinculada a uma visita ao nó. O receptor opcional usa bloqueio transacional e atualização única, com reversão se o consumidor falhar. Na sessão simulada de atendimento, PENDING → QUEUED → ACTIVE → CLOSED. Encerramento válido sinaliza retomada uma única vez. Falta persistir o ciclo e reconciliar resultados incertos.
