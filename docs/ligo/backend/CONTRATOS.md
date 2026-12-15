# Contratos do Broker e referências públicas

## Broker em ambiente local

Especificação [OpenAPI](../../api/openapi.json). Rotas em apps/api/src/http/routes/automations.ts. Autenticação JWT, organização da sessão e papel atual resolvido no servidor. A leitura exige vínculo vigente. Escrita, histórico R2 e simulação exigem OWNER ou ADMIN. Um papel ausente ou insuficiente resulta em 403. O navegador consulta também GET /v1/automations/status para as capacidades do ambiente.

| Método e caminho relativo a /v1/automations | Entrada | Resposta e efeito |
|---|---|---|
| GET na coleção | q opcional até 120 caracteres, status DRAFT, PUBLISHED ou ARCHIVED, pageSize de 1 a 200, cursor até 256 caracteres | data e nextCursor. Busca literal em nome ou ID e estado antes de paginar. Consulta inválida recebe 400 |
| POST na coleção | Nome, grafo nativo, origem opcional e cabeçalho de idempotência | Definição com ID e revisão do rascunho. Sem vínculo automático |
| GET /:id | ID na organização | Definição com draft, lifecycleStatus, activeVersion e updatedAt |
| PUT /:id | Nome, grafo e revisão esperada | Nova revisão, conflito 409 em edição obsoleta |
| POST /ligo/import | Projeções de diagramas e respectivas origens, corpo até 2.000.000 bytes | Importação transacional ou recuperação das origens já registradas |
| GET /ligo/history | Organização autenticada | Até 200 definições de origem R2 não arquivadas |
| POST /:id/validate | ID e corpo vazio, valida o rascunho persistido | Problemas por bloco e campo |
| POST /:id/simulate | ID do rascunho, relógio e sequência de eventos | Efeitos simulados, variáveis, espera e rastro de execução |
| GET /:id/versions | ID da automação | Versões anteriores. Publicar é uma ação separada |

## Referências funcionais da Ligo

Leitura do portal público v1.1.0 no Chromium em 14/12/2026. Os links documentam comportamentos externos. A estrutura interna do fornecedor permanece desconhecida. Nenhuma chamada de negócio foi realizada.

| Fonte | Comportamento descrito | Contrato JRC a verificar |
|---|---|---|
| [Início de atendimento](https://docs.bots.digitalcontact.cloud/#/endpoint-cliente) e [resposta](https://docs.bots.digitalcontact.cloud/#/endpoint-boteria) | POST para abertura e retorno por conversa, mensagem e sessão, com texto ou mídia | Correlacionar sessão, caixa e atendimento. Confirmar aceite antes de marcar entrega |
| [Transferência externa](https://docs.bots.digitalcontact.cloud/#/endpoint-transferencia-externa-cliente) e [retorno](https://docs.bots.digitalcontact.cloud/#/endpoint-transferencia-externa-ligobots) | Encaminhar conversa e responder à sessão ativa | Distinguir transferência externa de fila humana. Testar sessão encerrada e retorno duplicado em simulador |
| [Canal customizado](https://docs.bots.digitalcontact.cloud/#/custom-channel) | Mensagem, estado e finalização | Vincular canal e organização, conciliar recebimento e repetição |
| [Estado da sessão](https://docs.bots.digitalcontact.cloud/#/session_status) | Verificar sessão ativa por contato com autorização para o bot | Validar vínculo antes da consulta, evitar exposição entre empresas |
| [Variáveis](https://docs.bots.digitalcontact.cloud/#/variable_update), [ativa](https://docs.bots.digitalcontact.cloud/#/update_variable) e [inativa](https://docs.bots.digitalcontact.cloud/#/update_variable_inactive) | Atualização varia com estado e canal | Distinguir memória da execução e persistência por contato. Definir validade e conflito antes de habilitar escrita externa |
| [Empresa](https://docs.bots.digitalcontact.cloud/#/relatorios_company), [setor](https://docs.bots.digitalcontact.cloud/#/relatorios_sector), [bot](https://docs.bots.digitalcontact.cloud/#/relatorios_bot) e [consulta de estado](https://docs.bots.digitalcontact.cloud/#/relatorios_check) | Contagens por recorte, mensagens e acompanhamento de relatórios | Definir período, fuso, denominador, visibilidade e estado da geração. Conferir os 25 indicadores com massa sintética |

## Descrição opcional

POST /v1/automations e PUT /v1/automations/:id aceitam description textual com até 150 caracteres após remoção dos espaços externos. Omitir preserva o valor na atualização. String vazia remove. Valores maiores são recusados. Na criação o texto preenchido participa da idempotência. A listagem e a leitura por ID retornam a propriedade somente quando preenchida. Um consumidor antigo com decodificador estrito pode exigir atualização antes da adoção do campo. Validar os consumidores embarcados antes de qualquer implantação.

### Menu V2 • armazenamento da escolha

Em `data.menuConfigVersion = 2`, `choiceStorage` é opcional. NUMBER ou ausência grava o valor numérico como string, LABEL grava o rótulo configurado e NONE omite a atribuição. A chave é `variable` ou `menu.choice`. NONE não apaga uma variável anterior nem desativa o histórico. A porta continua sendo option-{valor}. A atribuição ocorre só para resposta aceita na espera vigente. Configuração desconhecida impede validação. Não há nova tabela, evento ou fila. O campo acompanha o grafo do rascunho e a versão, com as mesmas permissões. Importações sem essa propriedade e menus antigos preservam seu comportamento. Os três modos são uma decisão do Broker. O painel original indica armazenamento, sem comprovar o formato utilizado.

### Caixa oficial e Flow · JRC-212

GET /v1/meta-onboarding retorna conexões no escopo autorizado. O ID público de uma caixa Meta é meta_connections.id. A fachada resolve o canal interno por organização e meta_connections.channel_id. O ID do número na Graph API e o ID da conta WABA não são telefones de exibição nem chaves de rota. Não há exibição de telefone completo fornecido por esse contrato.

GET /v1/channels/:id e GET /v1/channels/:id/automation usam o ID público. O segundo consulta o vínculo do canal interno e a revisão do proprietário. GET /v1/automations fornece o catálogo. Não enviar credenciais ou IDs de ativos na URL. Os parâmetros channel e area só preservam a navegação. Abertura não chama refresh, assinatura, envio ou vinculação. A lista e o filtro são descartados na troca de empresa. Sem nova tabela ou fila.

### Perguntas e revisão · JRC-213 e JRC-214

A revisão usa validateAutomationGraph e automationNodePorts no cliente, sob demanda. Mostra caminhos declarados e diagnósticos, sem resolver dependências remotas. appendFlowQuestion altera uma cópia do grafo. Divide apenas next e mantém prazo e esgotamento no nó original. Rejeita portas inválidas ou repetidas e destinos ausentes na origem, colisão de ID e limites de esquema. Pergunta nova usa input V1 com variável numerada livre e sem prazo inicial. O rascunho continua sujeito à revisão otimista. A simulação usa o motor de captura atual. Não há novo worker.


## WhatsApp Flow em rascunho

O [histórico oficial da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog/) identifica os parâmetros de mensagem e a validação da tela na navegação. O Broker implementa uma prévia local limitada por ID e tela inicial. Não se verificou o painel completo da Ligo nem a aceitação do objeto pela Meta.

- O nó whatsapp-flow usa flowVersion 1, connectionId público ou vazio, flowId numérico, screen, body e cta. Limites locais de 64 dígitos, 80 caracteres para tela, 1024 para mensagem e 20 para botão. O contrato de rascunho é estrito. A prévia completa exige tela com letras ASCII, números ou sublinhado, sem dígito inicial.
- A função whatsAppFlowPreview retorna só o objeto interativo local do tipo flow em modo navigate, com versão de mensagem 3. Não inclui destinatário, token de correlação, credencial ou dados iniciais. Não implementa troca de dados por endpoint, criação de formulários remotos ou envio.
- POST /v1/automations e PUT /v1/automations/:id usam o grafo já existente. Em criação, importação e edição, se houver IDs de conexão, uma consulta transacional confere empresa, canal META e estado PENDING ou READY. Conexão de outra empresa, revogada ou identificada pelo ID de transporte resulta em AUTOMATION_META_CONNECTION_UNAVAILABLE (422). O rascunho pode ser salvo sem seleção. Não há migration.
- As saídas completed, timeout e error são propostas locais para o desenho. O diagnóstico RUNTIME_UNAVAILABLE impede publicar e simular, inclusive com as saídas ligadas. Nenhum worker ou webhook novo. Antes de habilitar execução, conferir propriedade do formulário e tela, elegibilidade de envio, correlação por sessão, resposta duplicada, prazo e resultado incerto em homologação.

## Atualização local das caixas e do Flow

GET /v1/meta-onboarding devolve também inboxes. POST /v1/meta-onboarding/inboxes recebe names, de 1 a 20 nomes de até 100 caracteres. PUT /v1/meta-onboarding/inboxes/:id/connection recebe connectionId público. As rotas exigem JWT de OWNER ou ADMIN na empresa. Não há chamada de cadastro externo ao salvar as caixas.

POST /v1/automations/:id/simulate permite WhatsApp Flow no Playground. O transporte real e a publicação continuam bloqueados. A preparação isolada valida catálogo injetado por empresa, WABA, Flow publicado, tela e número da caixa. O recebimento interativo nfm_reply usa response_json e flow_token conforme [referência de resposta](https://developers.cm.com/messaging/docs/whatsapp-inbound). A [referência Meta](https://www.postman.com/meta/whatsapp-business-platform/request/wcidrlg/publish-flow) distingue o estado publicado do rascunho. Nenhum formulário publicado neste trabalho. O catálogo e a retomada transacional são dependências de teste. A composição da aplicação real ainda não registra o receptor. [Contrato de atendimento](SYTEL_IMBRIDGE.md).

## Consulta HTTPS e API v2

O contrato GET v1 permanece aceito. O perfil httpConfigVersion 2 suporta POST, PUT e PATCH com bodyJson de objeto limitado a 32 KiB, cabeçalhos opcionais Accept-Language e X-Request-ID, autenticação por cofre, origem permitida e sem redirecionamento. Não inserir segredos no conteúdo. O valor responseMode body extrai o corpo na saída de sucesso. O padrão full preserva a resposta anterior. Sem repetição automática de escrita, resultado incerto requer reconciliação. O modelo API → IA só usa o corpo. Conferir a exposição de dados antes de ativar cada fluxo.

## Mapas visuais e ensaios de menu

A análise local de ligações não envia dados. O lote reutiliza POST /v1/automations/ligo/import, com identidade por organização, bot, grupo e revisão. O ensaio independente usa POST /v1/automations com chave de idempotência e sem vínculo de origem. Menu v2 com escolha numérica, portas option-N, exhausted e timeout. A consulta HTTP permanece incompleta até configurar endereço, credencial e saídas. Sem migração de banco ou novo worker. [Validação em duas organizações](../EVIDENCIAS.md).

## Transformações de dados v2

As expressões PHONE_BR, CPF_FORMAT e FIRST_RECORD recebem source, target e errorVariable. PROTOCOL_SP usa o instante do evento e dispensa source. As portas success e error preservam o contrato v2. Um erro de formato não substitui o destino. O valor anterior pode existir e não deve ser usado na saída de erro. A geração por segundo não é chave de idempotência. O contrato de dados e o motor devem estar na mesma versão antes de habilitar grafos que usem essas operações.

O arquivo de revisão é local ao navegador. A persistência usa os contratos de automação existentes, sem novo endpoint, tabela, fila ou migration. A configuração de POST preserva o tempo observado e não repete chamadas. [Plano, campos e limitações](../CONTRATOS_E_ROTAS.md).

### Consultas revisadas e formulários

O novo campo opcional requestProfile do HTTP v2 exige POST. RECENT, OPEN e BY_ORDER enviam opções 1, 2 e 3. DOCUMENT depende de cpf formatado, usuario e TenantId. A validação efetiva ocorre no despachante depois da renderização do JSON e antes de obter a credencial. Eliminar o perfil ao converter para GET. Uma resposta simulada exercita o processamento local e não confirma que a requisição passaria pela política de transporte. Campos e limites estão em [Contratos e rotas](../CONTRATOS_E_ROTAS.md).

O plano opcional aceita metadados de marcação e resumo e uma lista estrita de perguntas. O resumo só é aplicado quando chegam três modalidades distintas do mesmo grupo. Preservar a saída ausente exige indicação explícita no plano e nenhuma ligação de origem. O lote usa as rotas, controle por organização e tabelas existentes de rascunho. Sem nova migration ou worker. As capturas usam os contratos de input existentes.
