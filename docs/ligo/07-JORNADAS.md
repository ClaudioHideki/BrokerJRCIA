# Jornadas do Flow no Grupo JRC LAB

## Registro de 15/12/2026

O relatório Broker JRC Flow R05 descreve três rascunhos de demonstração de seis blocos. A regressão recria esses menus em uma empresa sintética, preservando os rascunhos do laboratório. No Playground, reinicie a simulação antes de cada coluna e use `Oi` como entrada inicial.

| Rascunho | `1` | `0` e depois `2` | `9`, `9`, `9` |
|---|---|---|---|
| Construtora | Empreendimentos | Correção e Assistência técnica | Limite e encerramento |
| JRC Institucional | Suporte | Correção e Comercial | Limite e encerramento |
| Agência | Novo projeto | Correção e Projetos em andamento | Limite e encerramento |

A escolha válida grava o rótulo em `assunto`. A resposta inválida reapresenta o menu até esgotar as três tentativas. O encerramento por limite deixa a variável sem valor. Os testes conferem a sequência das mensagens e a rejeição de uma resposta após o encerramento.

- [Menus de demonstração](../../apps/api/tests/flow-r05.ts) e [nove simulações do Playground](../../apps/api/tests/unit/flow-r05-journeys.test.ts). Os nove casos passaram localmente.
- [Persistência e isolamento](../../apps/api/tests/integration/flow-r05-journeys.test.ts). Um teste passou em PostgreSQL sintético na VM. Cria os três rascunhos, salva a segunda revisão, recusa a gravação obsoleta, reabre em outra instância do serviço, valida e simula as nove sequências. A empresa de controle não lista esses IDs, recebe 404 na leitura e simulação e 409 ao tentar salvar. A revisão original permanece intacta e sem publicação.

## Construtora no mapa R2

Contagem sobre `01_Construtora/mapa.json` do pacote JRC Ligo R2. Foram consideradas somente as ligações locais dirigidas a partir do início de cada diagrama. As posições abaixo seguem a ordem do arquivo, a partir de zero. A numeração visual sozinha não determina destinos.

| Diagrama | Nós | Ligações | Nós com caminho local | Quantidades de opções por menu |
|---|---:|---:|---:|---|
| 0 | 55 | 56 | 13 | 3, 2, 2, 2, 3, 3, 2, 2, 3, 4 |
| 1 | 9 | 7 | 8 | — |
| 2 | 7 | 6 | 7 | — |
| 3 | 3 | 2 | 3 | — |
| 4 | 24 | 23 | 5 | 2, 2 |
| 5 | 7 | 0 | 1 | — |
| 6 | 1 | 0 | 1 | — |
| 7 | 8 | 15 | 8 | 2, 5, 5 |
| 8 | 17 | 21 | 17 | 4, 3 |
| 9 | 11 | 10 | 10 | 3 |
| 10 | 36 | 45 | 33 | 2, 2, 9, 3 |
| **Total** | **178** | **185** | **106** | **22 menus e 68 opções** |

Os 72 nós restantes exigem revisão de regras globais, redirecionamentos e ligações ausentes. O diagrama 5 traz sete nós sem ligações e o 6 contém apenas o início. Os dez identificadores compartilhados por grupo e início de subfluxo exigem preservar o diagrama de origem.

O [ensaio de menus da Construtora](../../apps/api/tests/unit/flow-r2-construtora.test.ts) usa as quantidades da tabela e rótulos sintéticos. O adaptador `prepareMenuRoute` cria saídas locais. O simulador executou 68 correções seguidas de escolha válida, 22 encerramentos por tentativas e 22 por tempo. Todos os 112 casos passaram. A opção `9` é válida em um menu do diagrama 10. Por isso o teste de limite usa `0`. As três tentativas e os 300 segundos são parâmetros do ensaio do Broker. A política comercial de cada menu ainda precisa de confirmação.

## Regressão e pendências

A bateria local passou em 170 casos de sete arquivos, incluindo os 121 novos casos. Para repetir na raiz do Broker, use um ambiente de testes com PostgreSQL descartável para a segunda linha.

```sh
npm test -- --maxWorkers=1 apps/api/tests/unit/flow-r2-construtora.test.ts apps/api/tests/unit/flow-r05-journeys.test.ts apps/api/tests/unit/automation-menu-attempts.test.ts apps/api/tests/unit/automation-menu-v2.test.ts apps/api/tests/unit/automation-menu-back.test.ts apps/api/tests/unit/automation-conversation-simulation.test.ts apps/web/src/automations/ligo.test.ts
npm run test:integration -- apps/api/tests/integration/flow-r05-journeys.test.ts
```

A [migração da Construtora](MIGRACAO_WHATSAPP.md) ainda requer vincular cada porta ao destino comprovado, resolver a decisão de horário sem destino, testar os 35 scripts, os seis POST e os sete nós de atendimento humano em contexto. O teste de menu não homologa regras comerciais, publicação, entrega de mensagens, recepção pelo agente ou operação de números oficiais. A validação visual das quatro abas exige conferência na versão implantada. HOYA e Samaritano continuam seguindo o [levantamento específico](FLUXOS_HOYA_SAMARITANO.md).

## Mapa de revisão na interface JRC

O lote de revisão deve ser separado dos três menus demonstrativos, sem vínculo ou publicação. No mapa R2 conferido há 11 diagramas, 178 nós, 185 ligações, 22 menus e 68 opções. O adaptador retém posições, afasta cartões sobrepostos e conserva as ligações originais. Só inclui títulos e opções curtas filtradas. Rótulos com formatos não aceitos usam alternativas numeradas. Textos de conversas, corpos de scripts, URLs e parâmetros de integrações ficam fora. A ausência de correspondência verificável entre portas e ligações exige revisão de saídas. Nunca inferir a ordem pelos índices.

O botão Diagramas permite abrir cada grupo, inclusive o diagrama sem ligações. O título Principal volta à raiz. Em Detalhes, conferir vizinhos de entrada e saída. Os grupos aparecem por associação exata entre ID do nó de grupo e início do filho na mesma empresa. Ambiguidade, raiz duplicada ou ciclo impedem agrupamento automático. Em caso de filtros, os resultados individuais continuam acessíveis. O editor usa os endpoints de listagem, detalhe e importação transacional já existentes. A visualização não implica execução ou homologação do atendimento.

O ensaio na VM em 15/12 preservou os três menus na revisão 2. O usuário de leitura reabriu os 11 novos diagramas e as 11 consultas pela empresa de controle receberam 404. A prévia com topologia equivalente mostrou uma sobreposição entre zoom e navegação. A correção foi verificada em 319 px e desktop, inclusive retorno do diagrama com um único bloco. O teste de navegador de regressão está em apps/web/tests/e2e/ligo-r2.spec.ts.

### 15/12/2026 · Construtora no LAB e comparação autenticada

Na branch codex/broker-p0-r05-20261215, 9f3e8a5 passou na CI 49616088850 (947 Web, 73 jornadas aprovadas, 3 puladas) e teve Web publicada no run 49616138356. Dokploy Flow R2 LAB com Web em sha256:b21fb8ef374b90097da0c1eaf5c382098db74fbee185b69dd1c8354345802d9e e API anterior preservada. Abertura dos 11 diagramas e 10 retornos ao principal no navegador da VM. Reabertura dos 178 blocos e 185 conexões, 11 negativas de outra organização, três demonstrações preservadas. Não há execução de atendimento. Revisar 176 saídas. O início local não alcança 72 blocos pelas arestas explícitas. Um grupo tem sete blocos sem ligação e outro contém apenas o início.

Nova consulta em leitura à Construtora na Ligo confirmou atalhos superiores de variáveis, tags, versões e estado, biblioteca à esquerda, controles de início, ajuste e zoom no rodapé, pesquisa, personalização, salvamento e teste. A contagem visual de dois grupos exclui a entrada. O Broker contabiliza também esse ponto nos totais. A interface JRC acrescenta atalhos para localizar saídas e tags do diagrama, editar por blocos nativos conforme o catálogo e abrir o histórico do próprio bot. Em tela estreita usar Mais. Preferência de cartão local separada do rascunho. Ações de tag dependem do recurso e canal da empresa. O índice do diagrama não equivale a um cadastro global da Ligo. Nesta revisão também não foram importados scripts executáveis, credenciais, mídia ou o histórico publicado. Conferir o checkpoint do LAB para o digest vigente após a nova CI.
