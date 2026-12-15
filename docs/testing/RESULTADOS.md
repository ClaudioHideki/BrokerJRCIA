# Resultados locais e da VM · 15/12/2026

## Decisão

**Admissão QR abaixo de 500 ms no ensaio sintético da VM.** Escopo de laboratório. A produção e o envio físico não foram testados.

## Admissão de webhook

[Teste automatizado](../../apps/api/tests/integration/qr-admission-capacity.test.ts) com Fastify inject, serviço QR, autenticação do canal e PostgreSQL descartável. Dez lotes sequenciais de dez requisições concorrentes, cada lote com cinco IDs de origem enviados duas vezes. Um canal, um contato, mensagens de texto, sem rede de operadora nem API de destino. A amostra inclui a primeira chamada. Medidas em milissegundos, por posto na distribuição ordenada.

| Versão e coleta | p50 | p95 | p99 | Máximo |
|---|---:|---:|---:|---:|
| Antes do filtro de reentrada | 2.003,5 | 2.743,4 | 3.050,2 | 3.067,2 |
| Antes, com perfil de consultas | 1.904,7 | 2.782,8 | 3.139,4 | 3.155,8 |
| Com filtro | 413,6 | 939,7 | 1.188,5 | 1.197,2 |
| Com filtro e perfil | 421,6 | 1.389,5 | 1.666,2 | 1.682,6 |
| Repetição com filtro | 428,1 | 1.326,0 | 1.606,5 | 1.628,3 |
| Base 88f6a0e nesta VM | 411,02 | 1.223,51 | 1.511,95 | n/d |
| Candidata | 129,99 | 433,74 | 554,78 | 555,50 |
| Repetição 1 | 160,71 | 276,03 | 357,10 | 357,12 |
| Repetição 2 | 170,05 | 440,77 | 563,52 | 563,91 |
| Repetição 3 | 176,20 | 396,53 | 524,04 | 524,64 |

Na candidata, cada rodada inicia um PostgreSQL 16 novo em tmpfs, com duas CPUs para o banco e três para a aplicação. Perfil SQL desligado. Dez transações concorrentes no cenário original passaram a uma por canal e processo. A fila admite até 64 operações por canal e empresa, contando a que está executando. Ao saturar responde 503 sem confirmar entrega. A trava no banco continua arbitrando entre processos. O caminho sem JRConversa evitou 50 atualizações sem destino. A consulta do canal só é compartilhada enquanto pendente. O endpoint v1 agrupa apenas repetições simultâneas com o mesmo canal, autorização, ID e hash validado dos bytes. Erros liberam a fila e permitem nova tentativa. O sucesso exige a confirmação do recibo após commit.

Cada rodada confirmou 100 respostas com recibo durável, 50 recibos, 50 mensagens e 50 IDs distintos no banco. A outra empresa não enxergou as mensagens. A contagem foi verificada depois de cada lote por outra conexão. A persistência após queda do host não foi exercitada. Banco em tmpfs, VM compartilhada e concorrência de outras suítes limitam a comparação. As repetições não constituem ensaio de tráfego sustentado.

**Causa demonstrada.** Na amostra com perfil, a consulta de elegibilidade de encerramento físico apareceu 49 vezes antes da correção mesmo sem qualquer controle de atendimento humano. O custo acumulado dessa consulta foi 18,9 s. A consulta de trava de canal acumulou 147,8 s somando tempos sobrepostos das requisições. Esses valores não são tempo de CPU. Após a correção, zero consultas completas de encerramento nesse cenário e 35,2 s acumulados na trava de canal.

**Correção.** [getOrCreateConversation](../../apps/api/src/modules/messaging/repository.ts) verifica na busca já existente os requisitos necessários de uma conversa individual humana com controle da mesma organização, canal e conversa e uma observação associada. Quando há candidato, a validação completa de autoridade, recibos, versão e estado remoto permanece, inclusive sob trava. Não se encurtou a garantia de commit. O teste falha se a consulta completa retornar a esse caminho sem atendimento.

**Diagnóstico.** O webhook agora distingue desligamento administrativo, interrupção inesperada do PostgreSQL, resultado de transação incerto e expiração por ociosidade em transação. Os códigos 57P01, 57P02, 08007 e 25P03 antes apareciam como UNCLASSIFIED nos quatro testes. A resposta pública continua genérica. Os códigos não identificam retroativamente as 86 ocorrências de 14/12.

## Baterias por incremento

Não somar rodadas. Há sobreposição, e a verificação final local não equivale a CI completa.

| Alvo | Evidência |
|---|---|
| TypeScript | `npm run typecheck` passou após resolver os pacotes locais e novamente após o filtro de reentrada. A imagem de teste também compilou o conjunto |
| Unidade, contratos, HTTP e componentes | 1.554 testes aprovados em 159 arquivos. A primeira tentativa revelou submódulo ausente. Após inicializar a Evolution no SHA fixado, a bateria passou |
| Unidade após ajuste de entrada | 727 aprovados em 60 arquivos de QR, mensagens, JRConversa, banco e baseline |
| Integração inicial | 364 aprovados e 1 pulado em 7 arquivos. Inclui 88 da central de grupos e 54 de observação de saída QR |
| Espelhamento após mudar seleção de incertezas | 213 aprovados e 1 pulado em chatwoot-live-receipts e chatwoot-human-intents. O caso de rollback necessita de TEST_PRE_DISPATCH_PREVIOUS_WORKER |
| PostgreSQL e prontidão | 119 aprovados em 5 arquivos. Oito falhas reproduzidas antes da correção. A API rejeita os casos testados de perda de RLS, política aberta ou ausente, alteração de privilégios e ausência dos índices Meta |
| Dois históricos 0099 | 3 casos aprovados. A base QR e o R05 convergem a 104 registros e a alteração de hash é rejeitada. [Decisão](../adr/0011-consolidacao-r05-e-qr.md) |
| Efeitos QR e atendimento após otimização | 54 aprovados em 5 arquivos, incluindo oito de reentrada, 18 de ciclos, cinco de proteção de polling, 22 de armazenamento e um de concorrência |
| R05 | 9 sequências em três rascunhos e teste de reabertura por empresa. 112 ensaios de menus da Construtora com conteúdo sintético |
| Navegador | Build Vite e 12 testes Playwright aprovados na VM em projeto descartável, seis por perfil de computador e celular. Incluem a reabertura de escolhas de menu em ordem inversa. O build avisou sobre pacotes acima de 500 kB |
| Fila com volume | [Comparativo e limitações](../broker/05-POSTGRESQL.md). A preservação de UNKNOWN e a ausência de efeitos foram verificadas nas duas variantes |

## Reexecução em laboratório

Usar Node 24, o lockfile e o submódulo fixado. Configurar somente PostgreSQL e Redis descartáveis, com credenciais de teste e sem saída externa. Os comandos abaixo são seleções de testes, não a CI completa.

```sh
npm run typecheck
npm test -- --maxWorkers=2 apps/api/src/db/ apps/api/tests/http/qr- apps/api/tests/http/chatwoot- apps/api/tests/unit/qr- apps/api/tests/unit/chatwoot- apps/api/tests/unit/automation-menu apps/api/tests/unit/ligo- apps/api/tests/unit/flow-r apps/web/src/automations/ apps/web/src/flows/ packages/contracts/tests/ packages/providers/tests/ tests/repository-baseline.test.mjs
npm run test:integration -- --maxWorkers=1 qr-admission-capacity qr-chatwoot-storage qr-poll-fence attendance-resolved-reentry chatwoot-conversation-cycles
npm run test:integration -- --maxWorkers=1 chatwoot-live-receipts chatwoot-human-intents qr-outbound-observation whatsapp-group-central ligo-r2 flow-r05-journeys r05-consolidation
npm run test:integration -- --maxWorkers=1 central-transport-readiness local-attendance-readiness partner-api-readiness whatsapp-group-automation-schema apps/api/tests/integration/migrations.test.ts
npm run build
npx --no-install playwright test apps/web/tests/e2e/ligo-r2.spec.ts
git diff --check
```

JRC_TEST_QR_PROFILE=1 ativa a coleta no teste de admissão. A VM utilizou contêineres independentes com PostgreSQL 16 e Redis 7 em rede sem saída. Os testes de captura condicional que exigem LIGO_R2 não foram exercitados na VM. Faltam o ciclo de CI do SHA consolidado, imagens oficiais da candidata, a atualização de um projeto de homologação e o aceite físico de canal e atendimento. Nenhum procedimento de cópia ou recuperação de banco foi executado.
