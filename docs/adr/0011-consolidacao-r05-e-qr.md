# 0011 · Preservação dos dois históricos de migrations

**Proposta em 15/12/2026 para a candidata de laboratório.**

## Contexto

A partir de 0098, a linha da API tem 0099_qr_media_20_mib e o Flow tem 0099_ligo_origin até 0103_meta_flow_waits. O Drizzle compara o instante do último registro. Um banco R05 podia concluir a atualização sem erro e continuar sem a ampliação da mídia QR. O teste também reproduziu a aceitação silenciosa de um histórico adulterado.

## Decisão proposta

Preservar nomes, arquivos SQL, hashes e instantes. O manifesto consolida 104 entradas, ordenando o histórico por instante e ajustando apenas as posições de leitura do journal. Um banco novo ou com prefixo exato, incluindo a linha QR, segue o migrador padrão. Um histórico diferente falha antes da aplicação do SQL de negócio.

A única exceção reconhecida é a sequência exata das 103 entradas R05. Mesmo nesse caso o processo normal recusa a migração com R05_RECONCILIATION_REQUIRED. A opção explícita `--reconcile-r05` do migrador libera apenas a lacuna conhecida. Sob a função jrc_migrator e trava da tabela de controle, verifica-se a sequência, a data e o SHA-256 do SQL de QR. A aplicação e a inserção da linha correspondente são atômicas. A comparação por hash e data permanece estrita. A segunda execução precisa ser idempotente.

## Consequências

Não aplicar essa opção por padrão no Compose. Conferir estrutura e permissões da base alvo e manter um único processo migrador. Sem autorização de migração nesta entrega. O ensaio cobriu bancos sintéticos das duas origens e recusa de hash divergente. A reversão do código não desfaz DDL nem autoriza remover colunas ou registros.

[Evidência automatizada](../../apps/api/tests/integration/r05-consolidation.test.ts) · [Implementação](../../apps/api/src/db/migrate.ts)
