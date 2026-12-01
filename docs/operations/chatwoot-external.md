# Chatwoot por empresa — controle e operação

## Chegada de cartão de contato e de anexo indisponível

Nos canais QR individuais autorizados em `QR_INBOUND_NOTICE_SCOPES`, o Broker pode publicar uma linha de entrada no Atendimento quando recebe um cartão de contato ou quando o ativo de uma mensagem de entrada encerrou a aquisição com motivo conhecido. Configurar na API e no worker a mesma lista de pares `UUID-organização/UUID-canal` separados por vírgula, conferindo a caixa e a instância em cada ambiente. O padrão vazio mantém o comportamento anterior. Remover o par suspende novas admissões nesse canal. Verificar o destino, a capacidade LIVE do LAB2 e a custódia antes da habilitação.

Um cartão individual `contactMessage` recebido com direção explícita gera texto fixo ligado à chave do original. O Broker descarta os bytes vCard e os dados do contato compartilhado. O aviso não agenda um bot. O formato não passa a ser aceito para saída. Para mídia, conferir `messaging_media.status`, `last_error`, `attempts` e, nas entradas novas diagnosticadas, `descriptor.declaredBytes` e `descriptor.lastDownload`. A última medição contém tempo em milissegundos, se a leitura foi solicitada, tamanho decodificado e, quando conhecido, bytes do corpo HTTP lidos inclusive em interrupção. O tamanho real e a integridade continuam validados pelo armazenamento; exceder o limite declarado de 16 MiB encerra a aquisição antes da leitura.

Um aviso de mídia exige canônico individual `INCOMING/CONTACT`, mesmo canal, mesma chave física QR e ativo terminal. Em falha transitória, o limite da aquisição é seis tentativas. Os códigos distinguem formato, tamanho, referência expirada (HTTP 410), recurso não localizado (HTTP 404), leitura interrompida, resposta inválida, origem indisponível e divergência de tamanho. Para um erro legado `MEDIA_DOWNLOAD_FAILED` esgotado, o aviso relata somente o encerramento das tentativas. Não deduzir HTTP ou tamanho de um registro antigo a partir desse código.

Para um job antigo já falho nas caixas autorizadas, conferir antes a tripla original, canônico, ativo, tentativa anterior, mapa, recibo e linha pública na rota do LAB2. Havendo comprovação de ausência de efeito, a ação administrativa de retry do próprio job conserva o diagnóstico e as tentativas do ativo terminal identificável. A transação recusa a retomada de um caso com possível efeito anterior e exige conciliação. A ação não é uma autorização em lote. Para confirmar o resultado, exigir um único `broker_message_id`, recibo LIVE `PERSISTED` e linha pública `incoming` na conversa correta. Um ACK do WhatsApp referente a outra direção não satisfaz esse aceite.

O aviso preserva o ID do canônico e sua ligação ao ativo. Na revisão LAB2 compatível existe consulta ao recibo persistido, sem operação de enriquecimento do anexo nessa mesma linha. Se bytes válidos forem recuperados depois, preservar o ativo e a linha original. Anexação posterior no painel exigirá um contrato próprio que confirme sua identidade e a integridade do arquivo; repetir a criação com corpo diferente conflita com o recibo anterior.

## Escopo e evidência

Uma organização Broker corresponde a uma conta em uma instalação Chatwoot.
Instalações diferentes podem usar os mesmos IDs remotos. O destino aprovado,
a organização e a conta fazem parte do vínculo; o número da conta sozinho não
identifica uma empresa. O canal continua `Channel::Api`, com um webhook por inbox.
Não configurar um segundo webhook de conta, AgentBot ou conexão direta do engine.

Esta implementação está em validação local. Consulte
`docs/validation/2026-09-16-execution.md` e a matriz de resultados.
Fixtures locais não comprovam compatibilidade com qualquer versão Chatwoot,
WhatsApp real, alta disponibilidade ou recuperação anterior ao ACK.

## Preparação de homologação (não executada automaticamente)

1. Fazer backup e ensaiar restauração em ambiente isolado. Manter a chave de cifra
   no cofre junto com o procedimento de restauração; ela não pertence ao Git.
2. Aplicar migrações aditivas 0018–0023 pelos comandos existentes. O backfill preserva
   as contas MANAGED e os ciphertexts; não gera prova de compatibilidade.
3. Configurar `PUBLIC_ORIGIN` HTTPS e `INTEGRATION_ENCRYPTION_KEY` conforme o ambiente.
   `CHATWOOT_BASE_URL` é o destino MANAGED opcional. `CHATWOOT_PLATFORM_TOKEN` só
   pode operar nesse destino. Não fornecer esse token a instalações externas.
4. Ativar `CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED` e `CHATWOOT_CONTROL_ENABLED`
   apenas no ambiente piloto. Os padrões são `false`.
   Para o Dashboard App, ativar também `CHATWOOT_EMBED_ENABLED`; seu padrão é
   `false` e depende do controle ligado. A resposta de status informa as flags;
   o portal oculta os controles desligados. Isso não desliga o worker de mensagens.
5. O administrador da empresa solicita a origem HTTPS, sem token. O administrador
   JRC confere e aprova a revisão exata e as origens de mídia necessárias.
6. Somente então vincular ID da conta e token de um administrador dessa conta.
   Rotação válida aumenta a versão e reinicia as evidências. Rotação rejeitada
   conserva a credencial anterior; revisar o acesso no destino.
7. Emitir chave restrita com `chatwoot:read`, `chatwoot:manage`, `chatwoot:pair` e,
   se necessário, `chatwoot:disconnect`. Não conceder escopos genéricos. O segredo
   é revelado uma vez; revogar e reemitir se for perdido. Guardá-lo só no backend.

Os nomes efetivos das variáveis devem ser conferidos em `.env.example` antes da
ativação. DNS público e TLS válido são obrigatórios para destinos externos; IPs
literais, origens privadas, caminhos, redirects autenticados e rebinding são recusados.
Anexos em origens de mídia aprovadas nunca recebem o token da API.

## API de controle

Prefixo: `/v1/integrations/chatwoot/control`. Autenticação: `X-JRC-API-Key` com uma chave
restrita vinculada, ou sessão JWT autorizada do Broker. Consulte o header efetivo
no OpenAPI. Mutações exigem `Idempotency-Key`. Não enviar organização, conta ou
papel no corpo. O Rails atribui o usuário em `X-JRC-External-Actor` para auditoria.

| Operação | Método/caminho | Efeito |
|---|---|---|
| Contexto | GET `/context` | Confere vínculo e capacidades observadas |
| Onboarding | POST `/onboarding` | Persiste a operação e retorna 202 |
| Progresso | GET `/onboarding/:operationId` | Lê etapa, IDs e resultado |
| Recuperação | POST `/onboarding/:operationId/recover` | RETRY, RECONCILE ou CANCEL autorizados |
| Saúde | GET `/connections/:integrationId/status` | Consulta; não cria QR |
| Pareamento | POST `/connections/:integrationId/pair` | Confere acesso remoto e inicia/reutiliza desafio |
| Progresso do pareamento | GET `/connections/:integrationId/pair-operations/:operationId` | Consulta estado durável da operação CONNECT; pode entregar uma vez o QR/código efêmero |
| Identidade | POST `/connections/:integrationId/confirm-identity` | Admin aprova a revisão observada pelo provider |
| Logout | POST `/connections/:integrationId/disconnect` | Desconexão explícita e auditada |
| Agentes | PUT `/connections/:integrationId/agents` | Associa agentes existentes na conta |

Exemplo sanitizado de início:

```json
{
  "name": "Atendimento de homologação",
  "source": { "kind": "EXISTING", "instanceId": "00000000-0000-4000-8000-000000000001" },
  "agentIds": [],
  "replaceExistingWebhook": false
}
```

Conferir os nomes/enums exatos no contrato OpenAPI versionado. Não reaproveitar a
chave idempotente para um input diferente. O progresso sobrevive ao processo;
UNKNOWN exige conciliação por ID/callback. Cancelamento não exclui inbox nem sessão.
Nenhuma transação de banco deve ficar aberta enquanto um backend chama o outro.

## Pareamento e diagnóstico

- QR/pairing code fica apenas em memória da tela autorizada. Para recuperar um
  desafio quando o cliente conhece o `operationId` mas não recebeu o QR do POST,
  o Broker guarda o desafio cifrado em Redis por no máximo 60 segundos e nunca
  além do prazo do provider. Não registrar em banco, logs,
  atributos, localStorage ou capturas de tela reais.
- Duas abas compartilham janela curta de pareamento. Repetir o POST com a mesma
  chave não recupera o segredo; somente uma leitura GET autorizada pode consumir
  o desafio efêmero, antes da expiração.
- `GET pair-operations/:operationId` exige permissão `chatwoot:pair` vigente e
  as mesmas restrições de primeiro pareamento administrativo e identidade do POST;
  devolve `operationId`, `state`, `instanceStatus`, `reconciliationRequired`,
  `lastError`, `updatedAt` e `action` apenas da conexão vinculada. `action` é
  `null` ou um QR/código ainda válido. A primeira leitura autorizada consome o
  desafio atomicamente; outra leitura recebe `null`. O Broker revalida a
  permissão e o vínculo também depois da leitura do Redis. `SUCCEEDED` significa
  que a chamada ao provider terminou; não significa que o telefone já está
  conectado. Se o provider retornou `CONNECTION_PENDING` sem QR, esta consulta
  não cria um desafio novo: é necessário um mecanismo futuro de reconciliação
  com lease/fence para chamar o provider com segurança. Enquanto a lease de um
  PENDING normal estiver fresca, novas intenções unem-se à mesma operação sem
  repetir a chamada. Após a lease expirar, uma nova chave recebe HTTP 409
  `CONNECT_RECONCILIATION_REQUIRED`; verifique o status em vez de reiniciar
  a conexão. Repetir a chave antiga não recria nem recupera o QR.
- Se `beginConnection` terminou em timeout ou abort, a operação mantém
  `reconciliationRequired=true` e `lastError=PROVIDER_TIMEOUT` ou
  `PROVIDER_ABORTED`, inclusive após expirar a lease. Uma nova chave retorna
  HTTP 409 `CONNECT_RECONCILIATION_REQUIRED` antes de outra chamada ao provider.
  Use a consulta de status para observar a conexão; uma observação transitória
  de `DISCONNECTED` não libera retry, pois a chamada anterior pode continuar
  no provider. Somente resultado confirmado `CONNECTED` encerra a dúvida sem
  outro efeito. Para voltar a parear após resultado incerto não confirmado,
  ainda falta um contrato de reconciliação explícito com geração da sessão do
  provider; o produto ainda não possui uma ação administrativa segura de reset
  remoto para esse estado. Não remova o bloqueio manualmente no banco nem apague
  a caixa ou o histórico de atendimento.
- A recuperação usa `INTEGRATION_ENCRYPTION_KEY` e o Redis já configurados no
  Broker, sem variável ou migration nova. Todas as réplicas precisam compartilhar
  a mesma chave e o mesmo Redis. Se o cache falhar, a resposta síncrona do POST
  ainda pode exibir o desafio, mas não há recuperação posterior pelo GET. Se o
  POST inteiro se perder, repetir a mesma chave idempotente pode devolver o
  `operationId` sem o QR; esse ID permite consultar o GET uma única vez.
- O Evolution atual responde a `GET instance/connect/:id` com o QR em `connecting`,
  mas pode iniciar outra conexão se o estado for `close`. `connectionState` não
  contém QR, e o webhook configurado não inclui `QRCODE_UPDATED`. Não fazer
  retry automático do provider em uma consulta de progresso. O contrato futuro
  precisa de leitura somente do desafio com geração/revisão da sessão e uma
  ação explícita de reconciliação cercada por lease e idempotência no Broker.
- Vínculo QR BAILEYS novo, criado por administrador autenticado ou chave vinculada
  com `chatwoot:manage`, recebe intenção finita para matrícula da primeira identidade.
  Criação já conectada pode concluí-la imediatamente; instância desconectada exige
  POST `pair` com `chatwoot:pair` **e** `chatwoot:manage`. A janela é de até dois
  minutos, limitada à validade do desafio e ao prazo de criação de 24 horas.
  Replays não renovam o prazo. Antes de consumir, o Broker revalida autoridade,
  origem/Account/revisões, instância, primeira identidade observada e inbox API com
  callback/segredo correto. GET nunca aprova identidade. O worker só consome uma
  intenção administrativa já armada.
- Legado sem intenção, intenção expirada ou número diferente exigem confirmação
  explícita da `observedRevision` atual por administrador. A identidade aprovada
  nunca é substituída automaticamente. Agente precisa de grant específico e
  identidade anterior aprovada para reconectar. Revogação, logout ou alteração do
  contexto impedem a matrícula; nova ação administrativa pode rearmar enquanto
  elegível. Troca observada bloqueia envio e preserva a fila até decisão explícita.
- A matrícula requer a migração aditiva `0073_chatwoot_initial_identity`; não há
  backfill de identidades legadas nem chave por caixa. Controle habilitado e saúde
  disponíveis são pré-condições do caminho novo. Uma falha/resposta perdida de
  CREATE é conciliada pelo fluxo existente; GET não vira autorização. Após a
  conciliação, um POST administrativo pode retomar dentro do prazo, sem repetir
  criação cegamente. Meta permanece no próprio onboarding.
- READY indica configuração. CONNECTED indica sessão. OPERATIONAL exige identidade,
  callback assinado na revisão/credencial atual e sucessos de entrada/saída recentes
  posteriores à aprovação da identidade. Sem essas provas: UNVERIFIED.
- Perfil 200 registra acesso administrativo, sem atestar assinatura. Segredo ausente
  registra incompatibilidade. Evidências são datadas e vinculadas à versão da chave.
- `CHATWOOT_CONTEXT_CHANGED`: atualizar e revisar configuração. `IDENTITY_CONFIRMATION_REQUIRED`:
  admin deve conferir número observado. `CHATWOOT_REQUEST_REJECTED`: revisar token/permissões;
  a operação não faz logout do WhatsApp. `UNKNOWN`: conciliar antes de novo POST.

## Dashboard App opcional e portal

Com `CHATWOOT_CONTROL_ENABLED=true` e `CHATWOOT_EMBED_ENABLED=true` em laboratório,
o administrador abre **JRC Conversas → Painel opcional no Chatwoot → Preparar painel**.
O Broker gera um registro por empresa/revisão do destino, nome e URL HTTPS própria.
O ID público da URL não autentica ninguém. A URL não contém credencial.

**Instalar ou conferir aplicativo** verifica acesso administrativo à conta, lista
`/api/v1/accounts/:accountId/dashboard_apps` e concilia pela URL exata. O payload
confirmado no fork é `{dashboard_app:{title,content:[{type:'frame',url}]}}`.
Essas chamadas usam a Application API com a credencial cifrada do destino aprovado.
Não dependem do Platform App. 403/404 oferecem cadastro manual, quando a edição
possuir Dashboard Apps. Nenhuma versão é considerada compatível só pelo número.

Há lease persistente de 60s entre réplicas e `UNKNOWN` gravado **antes** do POST.
Após resposta perdida/reinício, o botão só lista e reconcilia; ausência na lista
não autoriza repetir uma criação incerta. Confira o destino manualmente nesse caso.
Se um app previamente confirmado foi removido e a listagem atual não o encontra,
o administrador pode instalá-lo novamente. Remover o app não altera inbox, webhook,
mensagens, grants nem a sessão WhatsApp. Não há transação de banco aberta durante HTTP.

Rotas autenticadas adicionais (JWT de OWNER/ADMIN, corpo vazio nas mutações):

- POST `/v1/integrations/chatwoot/embed-apps`: registro estável.
- GET `/v1/integrations/chatwoot/embed-apps/:id`: nome, URL e estado de instalação.
- POST `/v1/integrations/chatwoot/embed-apps/:id/install`: instalar/conferir.
- GET `/v1/integrations/chatwoot/connections/:id/operator-grants`: membros e concessões.
  O PUT existente substitui as concessões e exige `Idempotency-Key`.

Em **Controle das conexões**, selecione uma caixa para consultar sessão, transporte,
QR temporário e identidade. A confirmação exige seleção explícita e a revisão
observada pelo servidor. Administradores concedem consulta/reconexão por caixa;
agentes não aprovam identidade nem fazem a primeira vinculação. Para usuário
restrito, use **Leitor** e grants específicos: OPERATOR é um papel legado com
permissões gerais de conexão e não deve ser utilizado como sinônimo de agente restrito.
O portal permite criar a conexão e vinculá-la à caixa pelo fluxo já existente,
independentemente de conversa, iframe ou Dashboard App. O painel na conversa não
insere botões no assistente nativo de caixas de um produto externo.

A autorização do embed usa prova vinculada ao navegador e aprovação autenticada no
Broker. O exchange emite um JWT de cinco minutos com audiência exclusiva do embed,
tenant, revisão do destino, conta, inboxes concedidas, usuário externo, escopos e
nonce. O servidor mantém somente o hash da sessão e revalida sessão, credencial,
destino, vínculo e revisão em cada operação; por isso expiração, revogação ou mudança
de contexto falham fechadas. O token permanece apenas na memória do módulo e nunca é
aceito pelas APIs genéricas, administrativas, de mensagens, Meta ou automações.

## Homologação e rollback

### Revisão de uma mensagem individual já recebida pelo Broker

O comando abaixo examina o trabalho original no serviço da API do Broker. Informe os UUIDs da organização, integração, trabalho e mensagem canônica, além dos IDs numéricos da conta, caixa e conversa no JRC Conversas. Obtenha os IDs das duas pontas da ocorrência. Os campos da prévia não incluem texto, telefone ou anexo.

```sh
node apps/api/dist/commands/review-pending-mirror.js --org "$ORG" --integration "$INTEGRATION" --job "$JOB" --message "$MESSAGE" --account "$ACCOUNT" --inbox "$INBOX" --conversation "$CONVERSATION" --diagnose
```

1. Consulte o diagnóstico. `PENDING_WITHOUT_TARGET_BEHIND_UNKNOWN` identifica pendência na mesma conversa e ausência de um destino registrado para o trabalho. Confira a mensagem na origem e a ausência na caixa pelo ID canônico. A busca por nome ou texto pode localizar outro atendimento.
2. Repita o comando sem `--diagnose` para obter a prévia. O Broker verifica a identidade ativa, o contato, a caixa, a conversa e o protocolo de recibo do destino. Somente uma entrada individual ou uma saída observada, com ID do provedor e registro original intocado, pode ser admitida. A mídia precisa estar disponível. Quando há vários trabalhos `SENT`, `DELIVERED` ou `READ` para a mesma mensagem, todos precisam estar pendentes, com zero tentativas e sem operações anteriores. A lista de trabalhos integra o digest. Uma alteração exige uma nova prévia.
3. Com a recuperação autorizada, repita o comando com `--approve "$DIGEST"`, usando o valor integral da prévia. Essa operação registra a decisão no histórico de auditoria e habilita o worker a espelhar exclusivamente a mensagem original. O consumidor usa seu idempotency key canônico e o horário original. Uma saída observada continua identificada como `EXTERNAL_OBSERVED` no JRC. A decisão fica vinculada à mensagem, ao destino, ao contato e à revisão de credencial.
4. Confira o estado `SUCCEEDED`, o ID remoto e uma única mensagem na conversa de destino. Uma resposta `QUEUED` informa apenas a admissão. Se uma tentativa ficar incerta, consulte o recibo do protocolo antes de decidir sobre a ocorrência.

O trabalho escolhido cria o espelho. Os demais aguardam seu recibo confirmado e o vínculo com o mesmo ID remoto para processar o estado. Se houver mudança de contato ou resultado incerto no trabalho escolhido, os demais ficam pendentes para conciliação.

Executar os três níveis da matriz separadamente. O piloto precisa observar entrada,
saída, anexos, status, duplicatas e queda do Broker **antes** de aceitar o webhook.
Se a versão Chatwoot descartar esse webhook sem retry/catch-up, bloquear liberação
operacional até existir recuperação testada. Não confundir retries internos do
Broker, após o ACK, com recuperação do emissor antes dele.

Para suspender a funcionalidade, desligar as flags de novas superfícies. Não remover
webhook, inbox, fila ou sessão e não desfazer migrações. O worker mantém transporte
existente e proteção de identidade. Revogar uma chave de controle interrompe controle,
sem desligar o número. Reverter para binário anterior ao suporte EXTERNAL só depois
de migrar/esvaziar essas integrações com procedimento autorizado: não apontar jobs
externos silenciosamente ao destino MANAGED.
## Duas conversas abertas para o mesmo número

Quando um agente responde na segunda conversa, o Broker consulta a mensagem humana salva no JRC, o contato, a caixa e o identificador de origem. Uma pendência de espelhamento em outro contato permite um novo ciclo quando todas essas evidências coincidem. O vínculo anterior continua consultável. A entrega da mesma notificação duas vezes gera uma única saída física na fila.

Esse tratamento começa na admissão de uma nova intenção assinada. Uma intenção anterior sem ciclo conserva seu estado para revisão. `CHATWOOT_CYCLE_WAITING_PREVIOUS_MIRROR` indica espera pela identificação dos espelhos incertos dessa conexão ou pela sua conciliação. `CHATWOOT_CYCLE_HISTORICAL_INTENT_REVIEW` indica que a mensagem canônica foi criada fora da janela de cinco minutos da admissão assinada. A verificação usa o horário original da admissão com o Broker, inclusive quando a fila leva mais tempo para processar.
## Espelho de uma saída já observada no WhatsApp

Para uma saída individual nova, o Broker registra a caixa e o contato aprovados na primeira observação QR que identifica a mensagem. O vínculo contém a revisão do destino e da credencial, a instância e a referência ao evento do provedor. Diante de outra gravação incerta nessa conversa, o worker confere o contato remoto antes de gravar no JRC. Os recibos posteriores de entrega e leitura podem atualizar a mensagem depois da confirmação nativa da primeira gravação. Eventos que já aguardavam reconciliação ou chegaram pela importação conservam o tratamento anterior. Nos casos que exigem aprovação, consulte o procedimento de revisão individual acima.

Um trabalho `MIRROR_MESSAGE` em `UNKNOWN` pode corresponder à gravação no JRC de uma mensagem que já saiu pelo WhatsApp. Para a origem `EXTERNAL_OBSERVED`, o Broker exige uma tentativa incerta que identifique a mesma caixa e conversa e que esteja vinculada à mesma mensagem. A nova mensagem precisa ter identificador de provedor próprio. Uma entrada admitida ou uma saída observada aprovada para revisão pode então ser gravada uma única vez no JRC por meio do recibo nativo. `CHATWOOT_MIRROR_ISOLATION_CHANGED` indica que a evidência mudou entre a seleção e a gravação. Consulte os identificadores de ambas as mensagens e da tentativa antes de uma nova revisão.

## Prioridade do atendimento e fila revisada

O worker geral pode confirmar uma atualização de status cuja resposta se perdeu depois que o JRC gravou o recibo. Para habilitar, inclua o UUID da organização em `CHATWOOT_STATUS_RECEIPT_RECOVERY_ORGANIZATIONS` (lista separada por vírgulas) e recarregue o worker. O valor vazio desativa essa verificação.

A consulta alcança respostas humanas individuais de uma parte cujo job de status expirou em `UPDATE_STATUS`. O Broker confere no JRC a mesma mensagem pública, o agente, a intenção, a chave do provedor e o estado de transporte. Um recibo compatível encerra o job e registra `STATUS_PATCH_CONFIRMED_BY_RECEIPT` na auditoria. Quando a prova está ausente ou diverge, o job permanece `UNKNOWN`. Cada verificação consulta até uma mensagem com limite de três segundos. O intervalo mínimo entre as leituras do mesmo job é de cinco minutos.

Quando existem trabalhos elegíveis nas duas filas da mesma caixa, o worker oferece até três oportunidades ao atendimento corrente e uma aos espelhos aprovados para revisão individual. Dentro de cada fila vale a ordem de criação e identificador. Uma classe única ocupa as oportunidades disponíveis. O histórico explícito continua por último. O contador em `chatwoot_connections.live_claims_since_review` é gravado na mesma transação da reivindicação, inclusive quando há mais de um worker.

No Compose do Dokploy, utilize `migrate` com a imagem de API que inclui `0096_chatwoot_live_claim_streak`. Na janela, execute o preflight e, após `READY`, a aplicação pontual. Uma segunda execução retorna `CURRENT`. O comando usa a conexão de manutenção existente, confere o manifesto anterior inteiro e grava a coluna e o registro Drizzle numa única transação. Uma espera de trava superior a três segundos cancela a operação.

```sh
docker compose --profile maintenance run --rm --no-deps --entrypoint node migrate apps/api/dist/db/apply-live-claim-streak.js --check
docker compose --profile maintenance run --rm --no-deps --entrypoint node migrate apps/api/dist/db/apply-live-claim-streak.js --apply
```

Confira `CURRENT` com o preflight e a prontidão dos processos após a troca da imagem. Se for necessário voltar à imagem predecessora, mantenha a coluna aditiva e o registro Drizzle. API e worker anteriores consultam a estrutura da qual dependem. O comando de auditoria do manifesto do binário anterior identifica que o banco já está na revisão posterior.

## Entradas de grupo com distribuição de chave na Evolution 2.3.8

Um webhook de grupo pode trazer texto ou mídia junto de `senderKeyDistributionMessage`. Para habilitar a extração do conteúdo em um canal, configure `QR_GROUP_INGRESS_CUSTODY_SCOPES` na API e no worker. O valor padrão é vazio. A lista aceita escopos separados por vírgula, cada um no formato `UUID-organização/UUID-canal/revisão-da-identidade/fingerprint-hex-de-64-caracteres/corte-epoch-segundos`. Escopos duplicados ou inválidos interrompem a inicialização do serviço QR.

Antes da ativação, confira o vínculo da organização, canal, conta, caixa e dono da sessão. Consulte a revisão e o fingerprint na mesma linha de `whatsapp_group_catalogs`. Confira a seleção, a participação e o webhook para essa identidade. Registre a configuração anterior e fixe o corte cinco minutos após a conferência da identidade, para cobrir a tolerância de relógio do normalizador. Conserve o mesmo corte nos reinícios. Em uma troca de dono ou revisão, confira o novo vínculo e defina outro corte. A observação de uma mensagem espontânea com chave, grupo e participante correspondentes permite conferir o canônico, o recibo e a mensagem pública na caixa.

O Broker bloqueia a linha do catálogo enquanto verifica a revisão, o fingerprint, o dono e o horário do original. A Evolution envia o dono em `sender` e o participante em `key.participant`. O original precisa ter `messageTimestamp` posterior ao corte. Divergência retorna `409 GROUP_INGRESS_CUSTODY_CHANGED` antes do registro de mídia ou mensagem. Eventos exclusivamente técnicos continuam sendo descartados. As regras vigentes de seleção determinam o espelhamento no Atendimento.

A ausência de identidade retorna `503 GROUP_IDENTITY_REQUIRED`. Na Evolution 2.3.8, as tentativas HTTP ficam em memória e um reinício pode interrompê-las. Quando a mensagem física existe na origem, sua recuperação exige conferir o dono e a geração no instante do evento, o original e os efeitos já gravados. O journal V2 também descarta esse formato misto. [Controlador de webhooks da Evolution 2.3.8](https://github.com/evolution-foundation/evolution-api/blob/182c255ae351ff31043d7d6b872799b809338c42/src/api/integrations/event/webhook/webhook.controller.ts)

Para desativar o piloto, restaure a lista anterior na API e no worker e confira a configuração dos dois processos. O retorno afeta as entradas seguintes. Confira as pendências anteriores por original na origem e no destino.

## Worker adicional para texto recebido em uma caixa

O serviço `live-mirror-worker`, do perfil Compose `live-mirror-canary`, consome textos individuais de entrada com destino já admitido e conversa mapeada. Mantém a ordem do worker geral e usa o recibo nativo do JRC. A consulta do recibo permite recuperar a confirmação quando o JRC gravou a mensagem e a resposta HTTP se perdeu.

Configure `LIVE_MIRROR_ORGANIZATION_ID` e `LIVE_MIRROR_TARGET_JSON`. O JSON contém `organizationId`, `integrationId`, `channelId`, `instanceId`, `origin`, `accountId`, `inboxId`, `destinationRevision` e `credentialRevision`. Obtenha os valores da mesma integração aprovada. Os identificadores da conta e caixa e as duas revisões são números. Confira o vínculo antes de iniciar o serviço. Um tick bem-sucedido atualiza o heartbeat, inclusive com fila vazia. Uma mudança de destino ou credencial exige reconferência do vínculo.

Com o serviço em execução, o comando abaixo mostra a quantidade e idade das entradas elegíveis, o primeiro tipo de trabalho na fila e os bloqueios identificados. A consulta tem limite de cinco segundos.

```sh
docker compose exec -T live-mirror-worker node apps/api/dist/commands/messaging-worker.js --mirror-queue
```

Compare a criação dos jobs, as tentativas, os recibos e as linhas públicas com os originais da mesma caixa e tipo. Conte os pendentes em separado. Confira a espera das respostas humanas e o tempo de seleção no banco. Para desativar a capacidade adicional, pare o serviço `live-mirror-worker`. O worker geral continua atendendo a fila com as reservas e recibos já gravados.

### Primeira conversa de grupo em caixa com atribuição automática

O recebimento de grupos em caixas humanas criadas pelo Broker usa `CHATWOOT_HUMAN_GROUP_INGRESS_ORGANIZATIONS`. Na API e nos workers, informe os UUIDs das organizações autorizadas separados por vírgula. Uma lista vazia mantém a seleção explícita de grupos. Para desativar a regra em uma empresa, remova o UUID e recarregue os processos que consomem essa configuração. A política já gravada deixa de autorizar o espelho de entradas em grupos sem seleção. O webhook, a identidade do número, a participação e o recibo nativo continuam sendo conferidos.

Para uma caixa com distribuição humana no JRC, configure `CHATWOOT_GROUP_HUMAN_ASSIGNMENT_TARGETS` no worker geral com um array JSON. Cada item tem os mesmos campos de identidade de `MESSAGING_WORKER_MIRROR_TARGET_JSON`. A origem, organização, canal, integração, instância, conta, caixa e revisões são validados contra o destino atual. Um array vazio conserva a política padrão.

Quando o grupo está selecionado, sua participação e o webhook estão confirmados e o JRC oferece recibo nativo, a primeira entrada pode criar uma conversa aberta. O JRC faz a distribuição de acordo com sua própria política e disponibilidade de agentes. A saudação precisa estar desligada e o grupo e a caixa precisam estar livres de executores automáticos. O Broker relê a conversa e conserva a atribuição informada pelo JRC. Uma troca de revisão exige conferir o destino antes de atualizar a configuração.

Para validar, confira uma única linha pública e seu recibo por original, o grupo e a caixa correspondentes e a atribuição observada. Uma interrupção após o POST exige consultar o recibo nativo antes de qualquer nova publicação. Para voltar à política anterior nas novas conversas, remova o alvo da lista no worker.

### Primeiro espelhamento de um recebimento interrompido antes do envio ao JRC

O piloto da revisão `c2d042e9a464713a744de536b55496c4ec338800` gravava a operação e a tentativa antes de publicar uma mensagem. Uma falha local anterior a esses registros podia deixar o primeiro espelho individual de texto em `UNKNOWN`. Confira a imagem que possuía o lease no horário e a ausência de recibo e de marcador do original na conta do JRC. O SHA informado pelo operador atesta a origem histórica da reivindicação.

No piloto já configurado para a única organização e caixa autorizadas, informe `MESSAGING_WORKER_PRE_DISPATCH_REVIEW_JSON` com `jobId`, `messageId`, `conversationId` e `writerSha`. Execute `node apps/api/dist/commands/messaging-worker.js --preview-pre-dispatch`. A prévia consulta o vínculo, o mapa do ciclo atual, a identidade canônica, os marcadores do primeiro lease e todas as tentativas, vínculos e tarefas irmãs do original. Confira os identificadores retornados com o original e a autorização.

Para aplicar, forneça o digest retornado em `MESSAGING_WORKER_PRE_DISPATCH_DIGEST` e execute `node apps/api/dist/commands/messaging-worker.js --apply-pre-dispatch` no mesmo escopo. O Broker audita a reserva e exige suporte ao horário original. A conclusão exige recibo nativo persistido, tentativa confirmada e mapeamento da mesma mensagem. Repetir o digest consulta a operação já reservada. Se a resposta do JRC se perder, o worker consulta `/receipts/{broker_message_id}` até obter prova. A versão anterior mantém a operação incerta em espera. Para retomá-la após rollback, use a revisão que reconhece `RECOVER_PRE_DISPATCH` e conserve os mesmos identificadores.
