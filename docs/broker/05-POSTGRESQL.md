# Fila do JRConversa · ensaio de 15/12/2026

## Histórico e limites da evidência

A amostra de 14/12 fornecida pelo operador registrou 92 respostas HTTP 503, das quais 86 no webhook WhatsApp. Os p95 históricos de sucesso foram 49.302 ms no WhatsApp e 20.237 ms no Chatwoot. Há coincidência temporal de CPU alta, cancelamentos PostgreSQL e falhas de espelhamento. Os erros de atualização de grupos estavam em outro canal. Esses dados não demonstram uma causa única para desconexões nem medem o estado atual.

## Reproduções no PostgreSQL 16 descartável

A seleção em [chatwoot-worker.ts](../../apps/api/src/modules/integrations/chatwoot-worker.ts) procura a primeira conexão ativa e autorizada com trabalho elegível, ordena por atualização e ID e usa trava com SKIP LOCKED. Há uma segunda seleção para reservar o trabalho, respeitando a cabeça da fila, a revisão humana e o escopo do piloto. A decisão final de despacho continua dependendo do vínculo e dos recibos.

**Ociosidade.** A versão inicial fazia a seleção complexa nos cinco ciclos mesmo quando o único trabalho estava agendado no futuro. O planejamento dessa consulta custou 131–259 ms por ciclo no ensaio instrumentado. A candidata consulta existência de trabalho vencido depois de tratar leases expirados. Usa o índice já disponível por organização, estado e disponibilidade, distingue histórico e exclui a sincronização v2. Na linha comum a verificação divide a consulta com a condição de empresa ativa. A seleção pesada caiu para zero em cinco ciclos. Quando a mensagem venceu, a seleção voltou e o recibo sintético foi registrado uma vez. Não se usa o tempo agregado do ensaio instrumentado como latência de webhook.

**Fila bloqueada.** Foram criados 7.387 espelhamentos pendentes, 202 respostas pendentes e 44 espelhamentos UNKNOWN em uma integração. A distribuição é sintética, concentrada numa única conversa e sem histórico real. Os 7.431 espelhamentos referenciam mensagens distintas. As respostas são registros mínimos. A consulta de elegibilidade recebeu uma subconsulta por organização que reúne as integrações com incerteza, respeitando a pausa de grupos. Evita repetir a busca correlacionada de bloqueio por candidato. As exceções por contato, o bloqueio na reserva e a verificação individual pré-envio permanecem.

| EXPLAIN ANALYZE com BUFFERS | Consulta correlacionada | Consulta por organização |
|---|---:|---:|
| Execução, três amostras em ms | 775,476 · 747,492 · 834,676 | 650,226 · 642,008 · 725,055 |
| Mediana de execução em ms | 775,476 | 650,226 |
| Mediana de planejamento em ms | 97,296 | 92,514 |
| Mediana de acessos a blocos em cache | 255.336 | 210.280 |
| Efeitos externos | 0 | 0 |
| Pendentes e incertos ao final | 7.589 e 44 | 7.589 e 44 |

A mediana de execução caiu 16,2% e os acessos em cache caíram 17,6% neste cenário. Uma primeira massa sem mensagens associadas teve menos acessos em cache, com mediana de execução pior na candidata (319,302 contra 368,639 ms). Essa sensibilidade impede extrapolar os números. Nenhuma das amostras apontou compilação JIT. Não houve mudança global de JIT, tamanho do pool, índices, timeouts ou número de workers.

## Reprodução segura

Usar exclusivamente banco de teste descartável e transporte simulado. A suíte [chatwoot-live-receipts](../../apps/api/tests/integration/chatwoot-live-receipts.test.ts) inclui o teste de ociosidade. A variável JRC_TEST_MIRROR_PLAN=1 ativa o plano do teste de ociosidade. JRC_TEST_MIRROR_VOLUME=1 habilita o ensaio de volume com o filtro `measures the blocked queue`. A comparação usou a mesma suíte e duas versões do worker, antes e depois da mudança da consulta de incertezas. O banco de cada ensaio foi criado do zero.

## Próxima medição

Variar organizações, caixas, contatos, distribuição de grupos, incertezas e volume de recebimentos simultâneos. Medir saturação de pool e tempo em cada etapa de admissão, p50, p95 e p99 de webhooks com e sem fila. As metas propostas de 500 e 1.500 ms para p95 e p99 são de webhook. Continuam sem comprovação. A consulta de fila isolada não representa a latência total.
