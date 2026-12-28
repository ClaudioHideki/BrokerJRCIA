# Flow para várias empresas · validação de desenvolvimento

Candidata de desenvolvimento em `codex/flow-multiempresa-142`, com base nas revisões `97ffffff` de recebimento da central e `c5b131d` do editor. Os dois históricos foram preservados. A aplicação do Grupo JRC e a da GoPure não fazem parte desta alteração. Não houve acionamento de clientes, campanhas, mudança de canal, chamada telefônica nem alteração do Zero.

A [matriz de aceite das 142 opções](flow-142-aceite.csv) separa o que foi exercitado localmente do que precisa de homologação. Cada cenário é uma proposta de teste e não representa aprovação automática.

## Conferência no editor compilado

A central sintética carregou o editor incorporado da revisão `c2571c7`. Para cada código do catálogo, a rotina selecionou Chatbot ou URA, preencheu a busca, conferiu a opção, inseriu o bloco com o teclado, leu o nome no painel e desfez a inserção. Os 142 códigos passaram. A sessão só consultou dados fictícios, sem gravação remota ou chamada externa. Os arquivos da aplicação permanecem iguais nas revisões posteriores que atualizam testes e evidências.

O editor reconheceu **18 opções nativas, 63 de preparação ou simulação, uma prévia de WhatsApp Flow e 60 rascunhos de voz**. Inserir um bloco testa a navegação. A homologação de cada função ainda exige conferir seus campos, executar o caso de aceite e testar o fornecedor quando houver.

## O que está disponível para verificar

| Área | Comportamento e limite |
| --- | --- |
| Biblioteca | A aba Essencial oferece atalhos. Avançado e a busca cobrem 82 referências de chatbot e 60 de telefonia. Os modelos fornecem configuração por instância. Um item de desenho ou laboratório não ganha autorização de execução ao ser inserido. |
| Controle de autoria | A lista de bots oferece Permissões do Flow para proprietários e administradores. Selecionar um operador da empresa e conceder consulta, edição com teste ou edição com publicação. Operadores não podem vincular caixas, gerenciar credenciais ou conciliar envios por essa concessão. A troca de papel ou a suspensão do vínculo revoga a concessão. |
| HTTP e n8n | Configurar credencial de origem permitida e HTTPS. No retorno, selecionar campos do JSON com um exemplo fictício. Apenas o caminho e o nome da variável entram na configuração. Até 16 valores simples. No novo modo, uma escrita sem confirmação ou com HTTP 202 fica em revisão. O retorno assíncrono autenticado em produção continua pendente. |
| IA | Geração de texto com personalidade, restrições, referência e perguntas frequentes do próprio bot. A resposta de contingência cobre falta de referência. O escopo é conferido na publicação e na execução. Uma citação literal não comprova a interpretação. A biblioteca compartilhada, conectores de documentos e ferramentas de escrita continuam pendentes. |
| Áudio | É possível habilitar a primeira mensagem de áudio e o uso da transcrição que já estiver pronta na central. Uma mídia configurada como nota de voz exige OGG/Opus mono com alternativa textual. Há modos de resposta por texto, preferência da conversa ou mesmo formato. A identificação de um áudio, por si só, não fornece seu conteúdo. Transcrição própria, geração de fala e confirmação em aparelho continuam pendentes. |
| Modelos oficiais | Criação e reconciliação de modelos de texto de Marketing e Utilidade com exemplos, cabeçalho, rodapé, respostas rápidas e botões URL. A numeração do corpo é independente da numeração do botão. No exemplo de carrinho, nome, produto e cupom ocupam as posições 1, 2 e 3 do corpo. O sufixo de compra ocupa a posição 1 do botão. Os valores vêm do sistema que conhece o carrinho. O envio individual ainda cobre variáveis apenas no corpo. Nenhum modelo foi submetido. |
| Telefonia | Prévia local com espera, teclas, silêncio, opção inválida, transferência simulada e término. Falta homologar mídia bidirecional, permissões por empresa e consentimento, PABX, WhatsApp Calling e transferência real. Não há discagem no simulador. |
| Tempo de entrega | `FLOW_CENTRAL_BURST_ORGS` ausente mantém o padrão. Em teste controlado aceita lista explícita de UUIDs de empresa separados por vírgula. Lista inválida desativa a opção inteira. O processo contínuo da central pode reservar até quatro mensagens em sequência enquanto estiver dentro do orçamento de início e após cada recibo canônico. Não cria outro consumidor nem altera a espera de tentativas incertas. |

## Experimento de menu com dados sintéticos

O teste [flow-three-paths](../../apps/api/tests/unit/flow-three-paths.test.ts) usa duas definições de bot com destinos distintos em uma mesma conta de central fictícia. Em cada entrada, confirma uma saudação, um menu e uma transferência lógica para o destino esperado após a resposta. As três opções são Comercial, Financeiro e Atendimento. A correlação usa o identificador de espera emitido pelo menu.

| Entrada | Execuções | Mediana em ms | P95 em ms | P99 em ms |
| --- | ---: | ---: | ---: | ---: |
| Texto | 1.000 | 0,0245 | 0,0781 | 0,1719 |
| Referência de áudio | 1.000 | 0,0181 | 0,0595 | 0,1397 |

A medição abrange apenas o cálculo inicial em memória, da chamada ao motor até a geração dos efeitos de saudação e menu. Não mede transcrição, gravação em fila, espera entre trabalhadores, rede, confirmação no JRC, Meta ou aparelho. A conferência da transferência é feita após o cronômetro. O objetivo de latência de ponta a ponta permanece sem validação. Para reproduzir, use `FLOW_BENCHMARK=1` no teste acima com o relatório detalhado do Vitest.

## Verificações e publicação

- A regressão direcionada passou em 80 arquivos, com 787 testes. A conferência prévia ao commit repetiu 14 testes em quatro arquivos. Os resultados de baterias sobrepostas não foram somados. Os 142 códigos, canais, categorias e títulos do CSV coincidem com o catálogo.
- Após a revisão de permissões, 28 testes de autoria e entrega passaram no PostgreSQL. A revalidação inclui um administrador que perdeu o cargo depois de abrir a sessão. Em uma bateria anterior, um teste de integração excedeu o tempo. A repetição isolada do arquivo passou nos sete casos.
- Os dois testes que detectaram a falta das rotas de permissões no OpenAPI passaram após atualizar o gerador e o inventário. A bateria final de contratos e rotas passou em 14 casos, distribuídos em cinco arquivos. O inventário confere 392 operações com as políticas declaradas. O verificador do pacote web examinou 33 arquivos sem achados.
- A checagem de tipos e a compilação web passaram com Node.js 24.18.0 local. A integração contínua usa 24.19.0. A tentativa de executar a suíte geral local foi interrompida por demora. Os resultados selecionados não substituem a suíte do GitHub.

- A [migração 0105](../../apps/api/drizzle/migrations/0105_flow_authors.sql) foi exercitada apenas em PostgreSQL 16 local e descartável. Verificar a revisão e o estado do banco de destino antes de qualquer promoção. Não aplicar a migração como efeito colateral de um teste.
- [Teste de permissões](../../apps/api/tests/integration/flow-author.test.ts), [entrega da central](../../apps/api/tests/integration/central-dispatcher.test.ts), [incerteza de escrita](../../apps/api/tests/unit/http-mapping.test.ts) e [controle de orçamento por turno](../../apps/api/tests/unit/central-turn.test.ts) usam dados sintéticos. A simulação não concede acesso a uma empresa real.
- O primeiro [build no GitHub](https://github.com/ClaudioHideki/BrokerJRCIA/actions/runs/52385882003) foi interrompido na verificação do PDF após a mudança no contrato. O manual foi regenerado com o gerador do projeto. As oito páginas foram conferidas com Poppler. A única diferença textual foi o identificador do contrato na página 8. O build local completo passou e uma nova geração do OpenAPI não produziu diferenças.
- No Edge local, o editor incorporado de `dd96c23` passou nos oito cenários da central sintética sem requisições externas, incluindo caixa, nota privada, decisão tipada, permissões de publicação e fechamento da sessão. A correção posterior do atalho de teste do operador foi verificada em componentes React.
- A rodada final com isolamento padrão passou nos 147 testes de 13 arquivos. Um ensaio sem isolamento havia apresentado quatro falhas nos testes com substituição de dependências do recibo de mídia. Os quatro casos passaram individualmente e na repetição do lote com o isolamento do projeto.
- Na [segunda execução no GitHub](https://github.com/ClaudioHideki/BrokerJRCIA/actions/runs/52388163476), o build, o editor incorporado e as migrações em banco vazio passaram. A suíte de unidade, contrato e HTTP teve 5.453 testes aprovados e uma divergência entre o inventário histórico e as permissões atuais. A comparação agora exige as concessões exatas em quatro ações de autoria e reconhece a validação de um fluxo como consulta. O registro histórico ficou intacto. Os 34 testes locais de auditoria, concessões e conhecimento passaram após o ajuste.
- A [terceira execução](https://github.com/ClaudioHideki/BrokerJRCIA/actions/runs/52389621136) aprovou os 5.454 testes unitários, de contrato e HTTP e os 1.186 da suíte web. A etapa de integração teve 2.299 aprovações, 8 casos ignorados e duas falhas nos testes que comparavam o histórico e as políticas do PostgreSQL antes da migração 0105. Atualizei as expectativas para conferir a nova política, o hash da migração e os privilégios por coluna. Os dois arquivos completos passaram no PostgreSQL 16 local, com 28 testes. A alteração não modifica o SQL instalado. A aprovação da suíte remota completa precisa ser conferida na revisão final.
- A revisão acrescentou proteção das referências da IA nas rotas de leitura do console, do editor incorporado e das versões antigas. Cobriu também a confirmação de mídia sem legenda, os destinos de erros HTTP, o código numérico de falha e a pausa no simulador para escritas com recibo inconclusivo.
- A compilação web local sinalizou um pacote principal acima de 500 kB. Avaliar separação do editor e dos simuladores sob demanda antes de promover a candidata.
- Rever as migrações com os demais desenvolvedores, homologar navegação e consistência do catálogo, verificar as permissões em ambiente isolado e confirmar a imagem por revisão antes de qualquer piloto. Sem habilitação por padrão do processamento em lote.
- A paridade das 142 opções exige evidência por operação. Continuam pendentes contratos externos, credenciais e testes bidirecionais em ambiente autorizado, a integração final com Sytel e a pesquisa de chamadas nas demais caixas.
