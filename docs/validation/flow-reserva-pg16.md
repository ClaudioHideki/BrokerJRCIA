# Reserva de espelhos no PostgreSQL 16

As consultas de reserva do worker geral e das filas dedicadas podiam repetir buscas de comprovantes para cada mensagem em espera. Para entradas de contato, a prova de uma saída humana nunca se aplica. A guarda usa organização, canal, mensagem, direção, origem e histórico. O ramo de saída mantém todas as exigências originais.

A consulta por resposta humana compara as chaves UUID e bigint pelos tipos dos índices. A conversão usa `pg_input_is_valid` e mantém a igualdade textual canônica. Campos ausentes, inválidos ou com grafia alternativa não autorizam um atalho. A rotina continua com transação curta, limites, ordenação, bloqueios de concorrência e tratamento de operação incerta inalterados. Não há migração.

## Evidência local

Com PostgreSQL 16.15 em instância isolada, o ensaio sintético colocou 1.700 entradas bloqueadas, 61 respostas, 5 situações incertas e 2 entradas aptas diante de 12 mil mapeamentos e 12 mil observações. O tempo de execução do SELECT geral passou de 11.679 ms para 150–300 ms e o dedicado passou de 11.130 ms para 158–320 ms. Os acessos a blocos em memória passaram de 916.229 para 24.428 e de 916.240 para 24.439. A distribuição é artificial. A duração de uma reserva não representa a latência final do WhatsApp.

Nas suítes `chatwoot-worker-isolation`, `individual-mirror-lane`, `chatwoot-live-receipts`, `chatwoot-status-proof` e `chatwoot-tenants`, 151 testes passaram. O caso condicionado a `TEST_PRE_DISPATCH_PREVIOUS_WORKER` fica no fluxo de compatibilidade do GitHub. Uma nova execução dirigida do caso de seleção geral e dedicada confirmou as guardas com PostgreSQL. Outras 31 verificações unitárias passaram.

## Acompanhamento

Comparar por janela e função os cancelamentos de reserva, trabalhos elegíveis, idade do primeiro item, taxas de sucesso, estados incertos e tempos entre recebimento, execução, confirmação da central e recibo final. Verificar heartbeats, mudanças concorrentes de imagem e pressão de CPU em cada instância. Não reenviar operações sem confirmação. A reversão de aplicação mantém dados e comprovantes e usa a imagem imutável anterior de cada serviço.
