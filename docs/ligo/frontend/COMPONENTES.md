# Componentes React e responsabilidades

Caminhos relativos a apps/web/src.

| Componente | Entrada e interação | Saída e dependências |
|---|---|---|
| pages/AutomationStudio.tsx · AutomationsPage e BotWorkspace | Sessão ativa, busca, filtro, cursor, cards e abas | automations/api.ts, permissões do ambiente e troca da árvore por organização |
| pages/NewAutomation.tsx | Modelo inicial, nome, arquivo e revisão | Grafo nativo, persistência e navegação para edição |
| automations/BotSettings.tsx | Definição atual, cliente e callbacks | Diálogo modal com foco, cancelamento e salvamento otimista por revisão |
| automations/LigoReview.tsx, LigoConditions e LigoRules | Projeção local do arquivo, substituições, comparações e colisões | Bloqueios explícitos, sem executar scripts do arquivo |
| flows/FlowCanvas.tsx | Grafo, catálogo, seleção, busca e erros | Centralização visual, edição no inspetor e portas de destino |
| pages/AutomationStudio.tsx · AutomationEditorPage | Rascunho, relógio e respostas sintéticas | Drawer de teste, rastro, variáveis e efeitos simulados |

Consultar [matriz](../MATRIZ_FRONT_BACK.md) para os limites de cada candidato. A existência de um componente não garante compatibilidade de formatos, canais ou permissões.

### Ações por bot

automations/BotOptions.tsx recebe os controles permitidos pelo BotWorkspace. O botão informa a expansão com aria-expanded e referencia o painel por ID. Escape devolve foco ao disparador. Clique ou foco externo fecha o painel. Ações de leitura e de escrita mantêm rotas e verificações anteriores. O botão Criar bot abre Nova automação. A jornada iniciada por caixa preserva a denominação e o parâmetro de canal.

### BotDescription

Componente compartilhado entre NewAutomation e BotSettings. A edição mantém o rascunho local até o envio, limita o campo a 150 caracteres e exibe contador. O cartão renderiza texto simples com quebra de linha. Não renderizar HTML de usuário. A identidade é independente do grafo e das integrações.

## Referência Ligo no FlowCanvas

`LigoPalette` abre por demanda no catálogo v1. A lista compacta `ligo-palette.ts` é gerada pelo mesmo comando de BLOCOS.md. O gerador verifica unicidade, total e distribuição por categoria. A busca local ignora caixa e acentos em nomes, categorias e IDs. Trocar de origem mantém a consulta. Escape limpa a busca. Homônimos conservam categoria e ID. A busca nos blocos nativos também reconhece o tipo técnico.

Atalhos para Texto, Menu, Formulário, Temporizador, Imagem, Vídeo, Áudio e Documento chamam a inserção nativa quando disponível. Mídia abre configuração genérica. O autor ainda deve definir o tipo e o recurso autorizado. Modo consulta ou 150 nós impedem adicionar. URA só permite consultar. A biblioteca não lê arquivos, não cria vínculos externos nem traduz automaticamente controles.

No Menu com limite de tentativas e mensagem de erro habilitados, o seletor de armazenamento oferece número, texto e nenhuma atribuição. O controle da variável some no último modo. Desativar V2 remove a política. Consulte [contratos](../backend/CONTRATOS.md).

## Segunda rodada · JRC-212 a JRC-215

O cartão MetaConnect mantém a hierarquia do console JRC. Os campos de busca e estado filtram localmente. Não se oferece navegação de chatbot para uma autorização revogada. ChannelDetail abre Flow a pedido. A organização ativa continua sendo definida pela sessão. RouteReview reaproveita a validação nativa. FlowCanvas e appendFlowQuestion inserem uma nova captura em uma ação do histórico.

A biblioteca passa de oito para doze atalhos. Humano exige escolher um destino, API v2 abre consulta HTTP sem importar valores, Grupo pede subfluxo publicado e Condicional começa com comparação binária. A transferência entre bots e o Script permanecem em consulta. Formulário insere uma captura. Perguntas adicionais são criadas no inspetor. A [lista verificada](BLOCOS.md) registra o estado da observação de cada painel.

## WhatsApp Flow · prévia local

FlowCanvas oferece uma ação de prévia no catálogo do editor da empresa. A referência JRC-024 oferece a mesma ação. É independente dos doze atalhos para blocos executáveis. WhatsAppFlowEditor exibe conexão, identificador do formulário, tela inicial, mensagem e botão. Um cartão JRC mostra a mensagem e o texto do botão. A área de dados técnicos só abre com configuração válida e uma conexão presente na lista. A tela informa o bloqueio de publicação.

O seletor consulta a lista da empresa e exibe o ID do número. Apresenta carregamento, falha com nova tentativa, lista vazia, número pendente e conexão previamente salva indisponível. Uma conexão revogada não pode ser escolhida. A seleção pode ser removida mantendo os campos. A caixa atual é sugerida apenas por correspondência do ID público autorizado. Não há seleção automática, consulta a um formulário remoto ou envio.

## Controles de ensaio

MetaInboxes em MetaConnect permite criar nomes por linha e selecionar uma conexão pronta por caixa. Reinicia a seleção ao mudar de empresa. WhatsAppFlowSimulation apresenta resposta, erro e expiração no Playground. [Capturas](galeria.html#resposta-flow).

## Revisão do desenho e ensaios

LigoReview usa DiagramRoutes para percorrer ligações em ambas as direções, selecionar o menor percurso e filtrar por bloco. Menus com 2 a 10 opções literais podem gerar ensaio independente pelo NewAutomation após seleção expressa. FlowCanvas prepara API v2 por método e permite adaptar Nps para pesquisa local. As saídas de tentativas e tempo ficam disponíveis para associação quando configuradas.

## Plano opcional por bot

LigoPlan em LigoReview lê revisao.json localmente. Exibe finalidade, tempo observado e decisões por diagrama. Para consultar destinos, selecionar uma resposta, horário ou estado de expediente. O botão de destino filtra o cartão correspondente. As adaptações são optativas e mutuamente exclusivas com inventários de métodos ou ajustes manuais de condicionais. A troca de mapa descarta o plano. DataNodeEditor disponibiliza quatro operações novas em expressão v2.

### Revisão de perguntas e consultas

LigoPlan apresenta as contagens por tipo no diagrama e permite filtrar sem alterar o lote. Cada cartão pode localizar o bloco na prévia. As perguntas exibem variável, tipo e limite quando conhecido. A revisão exibe aviso para a pergunta sem saída. Criar ensaio de formulário gera perguntas em sequência com saída neutra para falha. Criar ensaio de API acrescenta coleta sintética e normalização aos novos perfis. LigoReview inclui as perguntas adicionais na prévia e o editor de expressão oferece Resumo de pedidos.
