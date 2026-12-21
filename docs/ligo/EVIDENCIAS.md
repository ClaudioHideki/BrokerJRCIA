# Evidências de 14/12/2026

| Verificação | Resultado |
|---|---|
| Piloto offline | 6 passaram, zero pulos |
| npm test -- --maxWorkers=5 | 4.667 passaram em 597 arquivos antes dos últimos incrementos |
| Editor, Ligo, calendário, scheduler, transformações e HTTP simulado | 174 passaram em 22 arquivos após as mudanças finais |
| PostgreSQL descartável | 21 passaram em quatro arquivos com LIGO_R2 definido |
| Playwright ligo-r2.spec.ts | 2 passaram, desktop e celular em Chromium com API e PostgreSQL locais |
| npm run build | Passou com avisos de anotação de dependência e tamanho de bundle |
| Painel | 192 registros, filtros conferidos em jsdom com 82 entradas de chatbot, 60 de URA e 25 indicadores |

A primeira suíte geral falhou em evolution-image-contract, documentation-assets, documentation-runtime, history-progress-route-policy, repository-baseline, security-audit-pdf-verification, runtime-schema, openapi, audit-corrections-readiness e LigoReview. Foram inicializados o submódulo fixado, o contrato e o manual gerado, as políticas de rota, o probe e os manifestos. O lote foi concluído e os testes passaram na repetição. Uma corrida do teste de histórico foi corrigida aguardando a habilitação da ação após a leitura do papel. O teste de navegador usou fakeredis com suporte local a QUIT após falha inicial no teardown. A última repetição usou Redis 7.4.3 real, local e descartável, com ambos os casos aprovados em 23,6 segundos e teardown concluído.

A suíte completa de integrações, CI, provedores, mídia física e jornadas de clientes não foram executados. O resultado de navegador não equivale a homologação de WhatsApp.

## Continuação visual em 14/12/2026

- Vitest geral com cinco workers passou em 599 arquivos e 4.679 testes. A corrida anterior apontou a lista de parâmetros da auditoria. O inventário e a expectativa passaram a incluir q e status. A seleção dirigida de 219 casos está contida na suíte geral.
- Integração com PostgreSQL local e LIGO_R2 definido passou em 22 casos de ligo-r2, automation-input-timeout, automation-subflow-persistence e flows-storage. A busca literal com dois tenants e cursor de uma linha foi exercitada com nomes contendo % e _.
- Chromium com Redis 7.4.3 e PostgreSQL descartáveis passou nas quatro combinações de bot-workspace.spec.ts e ligo-r2.spec.ts em desktop e celular. A mesma sessão abriu duas abas para forçar conflito de revisão. Uma execução intermediária excedeu 8 segundos no login da área legada Conexões. A repetição com a mesma verificação passou. O teste configura o relógio antes de executar o Playground para evitar uma mudança concorrente de aba.
- npm run typecheck e npm run build concluídos. Os dez PNGs da galeria carregaram em 390 e 1280 px sem transbordamento de página. O menu móvel de detalhes da simulação passou a exibir duas linhas.
- Não houve CI, teste físico, publicação ou acesso autenticado à Ligo. A validação do frontend JRC usa dados sintéticos e não mede paridade visual com as telas internas.

## Cartões e busca · 14/12/2026

A verificação de resultados antigos falhou antes da correção. Após a alteração passaram 139 testes em 17 arquivos de AutomationStudio, BotSetupJourney, NewAutomation, FlowCanvas e Ligo. TypeScript e build passaram. Um ensaio de desktop iniciou enquanto a versão anterior estava disponível. A repetição após o build passou nas quatro jornadas de bot-workspace e ligo-r2 em 42,6 segundos. A galeria abriu 12 capturas em 390 e 1280 px. A suíte geral e o cenário completo de conexão de caixa QR não foram repetidos neste incremento. O teste de Opções por teclado está em AutomationStudio.test.tsx. O teste em Chromium cobre clique externo e filtro com um único cartão.

## JRC-199 · condição binária · 14/12/2026

- Os dois testes novos do adaptador e da interface falharam antes da implementação. A execução final dirigida passou em 145 testes de 17 arquivos. A suíte geral anterior não foi repetida.
- Com LIGO_R2, 23 testes em quatro arquivos de integração passaram no ambiente PostgreSQL local. Dos 30 registros de condições do kit, seis satisfazem os critérios estruturais. As seis não foram convertidas automaticamente.
- TypeScript e build concluídos. O Vite avisou sobre tamanho de chunks acima de 500 kB.
- Nas jornadas do Chromium uma execução retornou alerta genérico na segunda aba em desktop. A causa não foi determinada. Acrescentada a asserção de HTTP 409 no PUT. A repetição final passou em 6 de 6 casos em 35,4 segundos. A importação sintética reabriu o nó nativo nos dois perfis e verificou que o campo e o valor originais ficaram fora das requisições. A galeria abriu 14 imagens em 390 e 1280 px.
- O banco e o Redis locais foram encerrados. Não houve publicação nem teste em canal real.

## Autenticação, identidade e gatilhos · 14/12/2026

- O diretório inicial local permitiu iniciar o controle do navegador sem erro 267. Foi possível ler o bot institucional e navegar em formulários da Ligo sem gravar alterações. O inventário do controlador reconheceu a extensão Edge. A inspeção ocorreu no navegador do Codex.
- O primeiro teste de persistência encontrou descrição ausente. Após a implementação, 23 testes de integração passaram em quatro arquivos, inclusive empresas distintas, limites, chave idempotente, escrita concorrente, omissão e remoção. O teste ampliado de classificação foi repetido isoladamente com o kit e passou.
- O teste do gatilho sem acento falhou antes da correção. A normalização agora detecta colisões sem alterar condições exatas. A prova abrange a prévia local.
- Seis jornadas passaram no Chromium com PostgreSQL e Redis locais. O teste de descrição passou a usar o papel acessível textbox, pois o seletor por rótulo não localizou a área já preenchida. As capturas foram revistas com massa sintética.
- O teste da cadeia de migrações foi ajustado para incluir 0100. Na repetição dirigida com dois workers e limite global de 90 s, 262 de 263 testes passaram. O scanner de histórico excedeu o limite próprio de 15 s. A execução isolada do arquivo security-audit-data com um worker passou nos 27 testes com limites originais. Não somar essas execuções como testes distintos.
- TypeScript, build, geração de OpenAPI e guia da API executados localmente. Vite alertou sobre tamanho de chunks. A suíte total do repositório não foi repetida. Não houve CI, imagem publicada, implantação ou teste de canal físico.

## 14/12/2026 · JRC-210 e JRC-211

- Antes da implementação, cinco falhas em 29 testes, cobrindo consulta, editor, contrato e armazenamento. Após implementação, 187 aprovações em 22 arquivos com filtro automation-menu MenuEditor FlowCanvas ligo AutomationStudio NewAutomation. Nova rodada de automation-menu-v2 FlowCanvas.ligo MenuEditor passou 31/31, incluindo dois casos adicionais de consulta sem edição e preservação da variável. As rodadas se sobrepõem.
- PostgreSQL local, quatro arquivos com 23 aprovações (ligo-r2, automation-input-timeout, automation-subflow-persistence e flows-storage). Depois foi adicionado e executado isoladamente o caso de Menu em ligo-r2.test.ts. Rascunho sem versão ativa, reabertura, outra empresa recebe 404 ao simular, resposta inválida seguida da válida grava o rótulo, revisão 2 em NONE sem atribuição. Total de 24 casos distintos. Sem canal conectado.
- Typecheck e build local aprovados. Playwright bot-workspace e ligo-r2 em desktop e Pixel 7 passou 6/6 após corrigir ocultação do contador em tela estreita. Após o ajuste final de altura, novo build e bot-workspace 2/2 com a primeira opção dentro da paleta. Galeria com 16 imagens sintéticas verificadas em 390 e 1280 px sem transbordamento horizontal. PostgreSQL e Redis temporários encerrados.
- Catálogo e matrizes regenerados. Nenhum teste automatizado contra serviços reais. Sem suíte global, CI, publicação de imagem, implantação ou homologação operacional.

## 14/12/2026 · JRC-212 a JRC-215

- MetaConnect, ChannelDetail, FlowCanvas.ligo, BotSetupJourney, AutomationStudio e NewAutomation. Três falhas esperadas antes da implementação. Depois, 132/132 testes em oito arquivos. Regressão de captura e perguntas após três falhas iniciais, 57/57 em nove arquivos com ligo-session, FlowCanvas.ligo, automation-input e InputEditor. FlowCanvas está nas duas execuções.
- LigoPalette.test.tsx passou um teste que percorre 142 linhas, categorias, nomes, IDs e os doze atalhos permitidos. O teste de inventário não executa os 142 blocos.
- PostgreSQL temporário, 23/23 em meta-onboarding.test, channel-facade-isolation e ligo-r2. A fachada encontrou a caixa pelo ID da conexão, resolveu o canal de transporte, recusou o ID de transporte como público e recusou a empresa alheia com 404. Graph simulado.
- Typecheck e build local passaram. O Vite avisou sobre tamanho de bundle. Playwright final passou 10/10 em desktop e Pixel 7 com meta-flow, bot-workspace e ligo-r2. A jornada oficial simulou /v1/meta-onboarding e as leituras de caixa e vínculo. Nenhuma escrita nas rotas monitoradas de Meta, caixas ou automações nessa jornada. A jornada separada de perguntas criou, salvou e reabriu um rascunho na aplicação local. Não houve envio ou publicação.
- Galeria com 18 capturas locais carregadas sem transbordamento horizontal em 390 e 1280 px. Redis e PostgreSQL temporários encerrados. Sem CI, imagem, implantação ou homologação física.

## 14/12/2026 · JRC-216 e JRC-217

- Antes da implementação faltavam contrato e editor. O teste do atalho de caixa também falhou antes da mudança. Rodada final de Vitest com 144/144 testes em 11 arquivos pelos filtros whatsapp-flow-draft, WhatsAppFlowEditor, automation-node-definitions, FlowCanvas.ligo, LigoPalette, MetaConnect, BotSetupJourney, AutomationStudio e NewAutomation. Não somar com as rodadas anteriores.
- PostgreSQL temporário com 24/24 em ligo-r2, meta-onboarding.test e channel-facade-isolation. Rascunho de grafo conectado reaberto com ID público. Outra empresa, ID de transporte e conexão revogada recusados. Remoção da seleção permitiu salvar uma nova revisão. Publicação e simulação recusadas mesmo com três saídas conectadas.
- Typecheck e build local aprovados, com aviso de tamanho do bundle. Playwright final com 12/12 em desktop e Pixel 7, arquivos meta-flow, bot-workspace e ligo-r2. Lista da Meta simulada, preenchimento e prévia por dois caminhos, remoção da conexão e reabertura do rascunho sem conexão no servidor local. O teste de persistência com conexão é o de PostgreSQL.
- Galeria com 20 imagens carregadas sem transbordamento horizontal em 390 e 1280 px. Servidores temporários encerrados. Sem testes em canal físico, CI, publicação ou deploy.

## 14/12 • Resposta do Flow, caixas e IMBridge

- Build local e typecheck passaram. Vite avisou sobre tamanho de pacote e anotação em dependência. Vitest direcionado passou 193 testes em 23 arquivos. PostgreSQL isolado passou 25 testes em ligo-r2, meta-onboarding e channel-facade-isolation. O caso de concorrência usa duas empresas fictícias, mesmo remetente e mesmo ID de mensagem, retomada com falha, repetição e dois consumidores.
- Playwright com Redis e PostgreSQL locais, JRC_E2E_WHATSAPP_FLOW=1, 16 aprovações em desktop e celular nas suítes flow-replies, meta-flow, bot-workspace e ligo-r2. Exercitou cadastro e recarga de caixas. A autorização do número é sintética. Galeria com 24 imagens válidas a 390 e 1280 px.
- Corrigidos o catálogo de ciclo de vida e a remoção do vínculo do canal. O servidor de teste agora usa o serviço de cadastro sem configuração externa. A primeira compilação concorrente esgotou memória. Validado novamente com GOMAXPROCS=2 e RAYON_NUM_THREADS=2.
- Não houve CI, publicação, alteração de produção, envio, conexão real ou homologação física. A [análise da Sytel](backend/SYTEL_IMBRIDGE.md) é documental e estática.

## 14/12 • API v2 e dashboard

Build e typecheck locais aprovados. Vitest direcionado de API, IA, editor e execuções com 263 aprovações em 24 arquivos. Outro recorte de importação, JRConversa, transferência, webhooks e paleta com 169 em 10 arquivos após atualizar a lista explícita dos 15 atalhos. As rodadas não devem ser somadas como suítes disjuntas. A integração mais recente passou 29 testes em 4 arquivos com LIGO_R2, incluindo 33 métodos cruzados com 35 diagramas e falha incerta de HTTP. As quatro suítes Playwright passaram 18 cenários em desktop e celular, incluindo criação e reabertura do modelo API e IA, contadores filtrados e caminhos dos links. Galeria final com 26 imagens. Sem evidência de autorização empresarial Meta ou transporte real.

## 14/12 · Rotas, importação e ensaio de respostas

- A variável JRC_REVIEW_MAPS aponta para a pasta privada que contém cinco pastas de mapas. LIGO_R2 identifica o kit anterior. Os casos de dados privados são condicionais e foram executados com ambas definidas nesta rodada.
- npm test -- --maxWorkers=1 ligo LigoReview LigoPalette automation-menu-v2 MenuEditor FlowCanvas AutomationStudio passou em 18 arquivos e 168 testes. Inclui todos os 20 menus aptos, 65 opções, 20 saídas de limite e 20 de tempo, armazenamento das cinco notas, revisão de ciclo e quatro métodos HTTP sem segredos.
- npm run test:integration -- --maxWorkers=1 --testTimeout=90000 ligo-r2 meta-onboarding.test channel-facade-isolation passou em 3 arquivos e 27 testes no PostgreSQL temporário. Duas organizações sintéticas, 17 grafos reabertos com igualdade integral e 20 ensaios validados pelo serviço. Acesso cruzado aos 37 registros retornou 404. Nenhuma versão ativa. A suíte descarta as bases de teste ao terminar.
- npm run build passou com aviso do Vite sobre chunks maiores que 500 kB. Playwright com um worker, PostgreSQL e Redis locais, nos arquivos flow-replies, meta-flow, bot-workspace e ligo-r2 passou em 20 casos de desktop e celular. Os testes simulam os canais.
- O índice privado foi percorrido em Chromium em 390 e 1280 px. Em cada largura, 445 seleções, 396 saídas, sem erro de página ou excesso de largura. A galeria pública do checkout carregou as 26 imagens locais nos dois tamanhos. Matrizes e painel gerados por catalogo.mjs e build.mjs.
- Testes direcionados. Sem validação de envio, fila ou recebimento real. [Escopo e limitações](FLUXOS_HOYA_SAMARITANO.md).

## 14/12 · Contratos de API e rotas

- [Escopo e hipóteses](CONTRATOS_E_ROTAS.md). Variáveis JRC_REVIEW_MAPS e LIGO_R2 ativas nos testes. Os cenários de mapas privados usam dados externos ao Git e dependem das cinco pastas do novo pacote. Para reproduzir manter PostgreSQL e Redis de laboratório isolados e as simulações de WhatsApp Flow habilitadas.
- npm test -- --maxWorkers=1 ligo LigoReview LigoPalette automation-menu-v2 MenuEditor FlowCanvas AutomationStudio automation-data-v2 DataNodeEditor automation-data-nodes automation-switch http-query-simulation http-query-policy passou em 27 arquivos e 248 testes. Inclui comparações de cobrança nas duas cópias com resposta desconhecida, extremos dos seis horários, modos de pedido, seleção JSON com respostas sintéticas, erro, timeout e resultado incerto. A execução com dados de teste confirmou ausência de chamadas fetch durante a simulação.
- npm run test:integration -- --maxWorkers=1 --testTimeout=90000 ligo-r2 meta-onboarding.test channel-facade-isolation passou em três arquivos e 28 testes. PostgreSQL de laboratório, 17 diagramas com plano reaplicado sem duplicar e oito ensaios reabertos. Acesso cruzado aos 25 rascunhos negado, mapas inválidos para publicação e tentativa de publicar ensaios incompletos rejeitada no teste. Dados dos ensaios descartados no encerramento das bases de teste.
- npm run build passou com aviso do Vite sobre tamanho dos pacotes. Playwright --workers=1 flow-replies.spec.ts meta-flow.spec.ts bot-workspace.spec.ts ligo-r2.spec.ts passou em 22 casos desktop e celular. Inclui rejeição de arquivo com campo de código e reabertura de API e transformação nativa no editor. A execução final foi sequencial após um erro de memória ao sobrepor processos em uma rodada intermediária.
- Catálogo offline verificado por Chromium em 390 e 1280 px, com 164 classificações, 445 seleções e 396 saídas em cada largura. Galeria com 26 imagens carregadas em ambas. Matrizes regeneradas. Suíte direcionada e build local não comprovam recebimento no canal, integrações de clientes ou publicação.

## 14/12/2026 · Pedidos e formulários

A revisão consultas4 usa o pacote local com SHA-256 A153878010EE8890B52B83F89C3A147AA6EABDDCB0D50A7D78EA1A4ACD1854D5. JRC_REVIEW_MAPS deve apontar para a pasta que contém os cinco diretórios de mapas. Sem essa variável os testes de instantâneos privados não são executados. Para o kit anterior, manter LIGO_R2. Usar PostgreSQL e Redis descartáveis restritos a loopback.

| Escopo | Resultado local |
|---|---|
| Vitest direcionado | 316 testes em 33 arquivos. Inclui renderização tipada, transformações de dados e capturas, perfis de despacho com transporte simulado, importação e simulador |
| PostgreSQL | 28 testes em três arquivos. No caso dos planos, 17 mapas adaptados e 22 ensaios separados foram salvos e reabertos. Acesso cruzado retorna 404. Nenhum vínculo de canal |
| Build | TypeScript e Vite passaram após limitar o paralelismo e o uso de memória. Aviso de pacote acima de 500 kB |
| Navegador | 24 cenários Playwright em desktop e celular incluindo filtro, prévia e reabertura de formulário. Dados sintéticos |
| Mapa offline | Chromium em 390 e 1280 px. Todos os 445 cartões selecionados e 396 saídas contadas por resolução, sem transbordamento horizontal |

Reprodução com um worker por vez. A compilação inicial esgotou a memória do Windows. A primeira bateria de interface da revisão final teve cinco falhas de abertura por pressão de memória e alerta de limpeza. A repetição completa passou com NODE_OPTIONS="--max-old-space-size=360 --max-semi-space-size=4". Conferência sem bancos temporários da suíte ou portas 4173 e 56384 abertas. A rodada final usou GOMAXPROCS=1, GOMEMLIMIT=800MiB e RAYON_NUM_THREADS=1.

```text
npm test -- --maxWorkers=1 ligo LigoReview LigoPalette automation-menu-v2 MenuEditor FlowCanvas AutomationStudio automation-data-v2 DataNodeEditor automation-data-nodes automation-switch http-query-simulation http-query-policy http-query-dispatch automation-input HttpQueryEditor
npm run test:integration -- --maxWorkers=1 --testTimeout=90000 ligo-r2 meta-onboarding.test channel-facade-isolation
npm run build
node node_modules/@playwright/test/cli.js test --workers=1 flow-replies.spec.ts meta-flow.spec.ts bot-workspace.spec.ts ligo-r2.spec.ts
```

Para a suíte do navegador, habilitar JRC_E2E_WHATSAPP_FLOW=1 no build local e no teste. Nenhuma chamada real à API do cliente, mensagem, publicação ou homologação de provedor. O mapa original preserva as 396 setas e a migração adaptada pode desdobrar saídas e perguntas.
