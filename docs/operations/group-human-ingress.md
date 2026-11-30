# Entrada de grupos no atendimento humano

A operação de criação de caixa com `humanAttendance: true` registra a intenção da empresa. Depois da conclusão do cadastro, a sincronização do catálogo pode registrar a política de recebimento pela primeira vez. O Broker confere empresa, caixa, conexão, instância, origem do JRC, revisão do destino e o número aprovado. Confere também que o número observado pelo provedor antes e depois da listagem coincide com o aprovado no controle da conexão.

Para publicar uma mensagem nova, o worker confere o registro físico de entrada, a identidade do grupo, participação do número no catálogo vigente, webhook confirmado e capacidade de recibo nativo no JRC. A mesma política permite abrir a conversa de grupo com a atribuição humana já configurada na caixa. A reconciliação após perda de resposta consulta o recibo do mesmo original. Histórico, mensagens saídas do aparelho, resposta do operador e bot conservam seus fluxos e autorizações próprios.

## Grupos atuais e futuros

Cada atualização completa do catálogo fornece a prova dos grupos daquele número. Um grupo recém-observado pode receber mensagens no atendimento mesmo com a seleção manual desligada. A desmarcação explícita pela operação de seleção, com `enabled: false`, registra a exclusão daquele grupo para a identidade vigente. A lista de exclusões sobrevive à ausência do grupo em um catálogo posterior. Selecionar o grupo individualmente, ou usar “todos os atuais” enquanto ele consta no catálogo, remove a exclusão e aplica a seleção manual correspondente. A marca de seleção no catálogo continua representando a escolha manual.

Se o catálogo vence, a sessão se desconecta ou o webhook perde a confirmação, a entrada automática exige nova prova do escopo. Se apenas a credencial da conta gira, o Broker pausa o recebimento automático até confirmar um callback autenticado com a nova versão da credencial para o mesmo destino. Uma troca de número, destino ou identidade aprovada exige um novo vínculo autorizado. Conexões técnicas e cadastros anteriores mantêm o comportamento de seleção já configurado.

## Banco e disponibilidade

A migration `0098_human_group_ingress` acrescenta duas tabelas vazias protegidas por RLS e não executa backfill. Pede os locks de chave estrangeira inicialmente com `NOWAIT` em conexões, operações de cadastro e catálogos. Um escritor concorrente em qualquer uma dessas tabelas aborta a transação com SQLSTATE `55P03`. O limite local de espera por outros locks é de um segundo. A remoção do vínculo libera os registros filhos por cascata. A migration não altera o histórico de mensagens.

O teste de contenção em banco descartável disputa os três pais, verifica rollback integral e executa uma gravação do esquema anterior após a passagem livre. O ensaio do worker exercita um grupo futuro, perda da participação, reconciliação da imagem com dois workers e ausência de envio físico. [Contenção da migration](../../apps/api/tests/integration/human-group-ingress-upgrade.test.ts) · [Jornada de grupos](../../apps/api/tests/integration/whatsapp-group-central.test.ts)

### Atualização de 0096 para 0098 em banco compartilhado

Use o digest da imagem de API aprovado para a release. O job temporário recebe a conexão de migração em `MIGRATION_DATABASE_URL`, o nome do banco em `UPGRADE_DATABASE` e a empresa do lançamento em `UPGRADE_ORGANIZATION_ID`. Forneça também a quantidade aprovada de empresas em `UPGRADE_ORGANIZATION_COUNT` e o SHA-256 do inventário aprovado em `UPGRADE_INVENTORY_SHA256`. Calcule a assinatura sobre os UUIDs do inventário independente, em minúsculas e ordem crescente, unidos com vírgula, sem espaços ou quebra de linha. Mantenha os valores do ambiente no painel administrativo.

No job, use `node` como entrypoint. A consulta de pré-implantação é `node /app/apps/api/dist/db/upgrade-0098.js --check-shared`. Para executar, forneça os hashes aprovados dos dois arquivos SQL em `APPROVED_0097_SHA256` e `APPROVED_0098_SHA256` e use `node /app/apps/api/dist/db/upgrade-0098.js --apply-shared`. Repita a consulta para verificar `CURRENT`. Os modos `--check` e `--apply` continuam exigindo uma única empresa no banco.

O runner valida as 96 migrations anteriores, a visibilidade do inventário inteiro e a presença da empresa. Na aplicação, bloqueia o inventário e o diário com `NOWAIT` e confere a assinatura dentro da transação. Se a segunda migration encontrar um escritor concorrente, o PostgreSQL reverte também a primeira. Para voltar à imagem anterior após uma aplicação concluída, mantenha o esquema aditivo e os registros de entrega. A CI compila as versões anteriores e as exercita com o esquema 0098 e com uma tentativa interrompida após o aceite do provedor simulado.
