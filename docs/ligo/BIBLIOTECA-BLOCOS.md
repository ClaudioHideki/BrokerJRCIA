# Biblioteca de blocos do Flow JRC

Veja o [manual de construção](MANUAL-CONSTRUTOR.md) para a finalidade de cada bloco, os exemplos de configuração, as categorias de URA e a [visita de teste](exemplo-visita.json).

## Criar um bot independente

1. Na empresa ativa, abra **Flows e automações → Criar bot**. Com permissão de edição, mantenha **Do zero**, escolha um nome e clique em **Criar e abrir editor**. O mapa abre com Início e a biblioteca. Modelos e arquivos de clientes ficam separados.
2. Em **Blocos**, clique ou arraste o tipo desejado. A busca aceita termos sem acentos. Por exemplo, `sc` retorna Script e duas operações de busca de produtos. Marque **Só disponíveis** para ocultar consultas. O selo Prévia indica uso restrito a teste.
3. A primeira inserção liga automaticamente o início vazio. Edite **Nome do bloco** e os campos daquela instância. Para criar o próximo, escolha uma saída livre, abra **Blocos** e selecione o tipo. Também é possível clicar no bloco de destino ou escolher **Próximos passos**. A inclusão de um bloco preserva a ligação de uma saída que já tem destino.
4. Em **Script**, use **Editar script**, defina a variável, o modelo e uma transformação, teste com dados fictícios e aplique. Em **Texto**, use `{{resultado}}` para ler a variável correspondente.
5. Salve o mapa, valide e abra o Playground. A publicação e a associação às caixas exigem ações próprias e autorização. Nenhuma delas faz parte da criação ou importação.

## Importar JSON

[Exemplo editável](../../apps/web/public/exemplo-bot-jrc.json) com quatro blocos e três conexões. A mensagem `biblioteca` deve gerar `Você escreveu BIBLIOTECA.` no teste do motor.

[Clube de leitura](exemplo-clube-leitura.json) tem oito blocos e nove conexões. O exemplo funciona com dados fictícios, sem número ou sistema de cliente. Em **Criar bot → Arquivo JSON**, selecione o arquivo, confira **Blocos do arquivo** e use **Importar rascunho e abrir editor**. Mantenha o exemplo no Playground. Reinicie a conversa entre os testes.

| Mensagens enviadas em sequência | Caminho e resultado |
|---|---|
| `Oi` → `1` | Menu → Texto → Encerrar. Informa o encontro de sábado às 10h. |
| `Oi` → `x` → `2` → `Ficção e ciência` | O menu pede nova tentativa. O formulário grava `titulo`. O Script converte o valor e guarda em `destaque`. O bloco Texto responde **Sua sugestão foi FICÇÃO E CIÊNCIA.** |
| `Oi` → `7` → `9` | Duas respostas inválidas levam à saída de tentativas esgotadas. Informa o encerramento e termina o teste. |

Para praticar, mude **Nome do bloco** e a **Mensagem** em Mostrar horário. A saída `option-1` continua ligada pelo identificador do destino. Faça um novo teste com a opção 1. O formulário usa a variável somente na conversa de teste. Não há reserva, inscrição ou escrita em serviço externo.

O editor reconhece o formato exportado `jrc-broker-flows/1` com `flow.name` e `flow.graph`. Também prepara um grafo nativo avulso com `nodes` e `edges`, ou com `name` e `graph`. Cada nó usa `id`, `type`, `label`, `position` e `data`. Cada ligação usa `id`, `source`, `target` e `port`. O tipo identifica o contrato. O nome é livre. Os IDs JRC abaixo são referências do inventário e não substituem o campo `type`.

O limite da interface é 2 MB. Por diagrama, o contrato aceita até 150 nós, 300 ligações e o limite de tamanho de FlowGraphSchema. O editor verifica estrutura, um início, duplicatas, tipos conhecidos, conexões sem destino e chaves de segredo reconhecidas. As validações não identificam toda informação sensível em textos livres. Não inclua dados pessoais nem segredos nos exemplos.

A prévia lista nomes e tipos. Somente a confirmação cria rascunho. Confira cada configuração e valide antes de publicar. Os conversores antigos continuam no servidor. Os mapas R2 usam **Revisar mapa da Ligo (R2)**. Um JSON de qualquer outra plataforma pode exigir conversão. Um nó pendente de revisão não pode ser tratado como executável.

## Como ler o inventário de 17/12/2026

A comparação autenticada da biblioteca de chatbot confirmou a sequência dos 82 nomes e das 12 categorias. O levantamento visual dos formulários internos continua em [observações](frontend/LIGO_AUTENTICADA.md). O quadro abaixo separa o que pode ser inserido pelo editor das verificações operacionais da [matriz de paridade](MATRIZ_PARIDADE.md).

- **18 configuráveis** representam atalhos para tipos existentes ou adaptações JRC. Vários usam o mesmo contrato com rótulos ou valores iniciais distintos. A equivalência completa de propriedades, conectores e efeitos externos continua pendente.
- **1 prévia** depende do contexto do editor com empresa. **63 consultas** estão visíveis e não inserem nós. A aba URA permite consultar 60 itens de voz em dez categorias separadas do chatbot.
- **Mais blocos JRC** completa a biblioteca com 26 opções no catálogo verificado. Entre elas estão Encerrar, Definir variável, Decidir por vários valores, Ler JSON, transformação de dados, Horário e IA. O início existente não pode ser repetido. O servidor, a função na empresa e os limites de capacidade determinam o que pode ser criado.

| Referência | Categoria | Bloco padrão | Editor | Tipo JRC | Alcance ou pendência |
|---|---|---|---|---|---|
| JRC-001 | TEXTO E MENU | Texto | Configurável | `message` | Mensagem e variáveis. Salvar resposta muda a instância para input preservando o identificador. |
| JRC-002 | TEXTO E MENU | Menu | Configurável | `menu` | Opções numéricas com rotas próprias, tentativas, erro, escolha e prazo opcionais. Até 30 no editor atual. |
| JRC-003 | TEXTO E MENU | Menu IA | Consulta | — | Confirmar confiança, escape, temporizador e intenção. |
| JRC-004 | TEXTO E MENU | Formulário | Configurável | `input` | Até 15 perguntas por formulário novo, com captura, validação e prazo individuais. |
| JRC-005 | TEXTO E MENU | Carrossel | Consulta | — | Faltam cartões múltiplos e retornos por item. |
| JRC-006 | TEXTO E MENU | Pesquisa | Consulta | — | Depende de questionários. Avaliação de 1 a 5 fica em Mais blocos JRC. |
| JRC-007 | TEXTO E MENU | Temporizador | Configurável | `delay` | Espera em segundos e mensagens opcionais de entrada, nova interação e conclusão. |
| JRC-008 | TEXTO E MENU | Card | Consulta | — | Faltam configuração do cartão, ações e retorno do canal. |
| JRC-009 | MÍDIA E ANEXO | Mídia dinâmica | Consulta | — | Falta seleção dinâmica da mídia com controle de acesso. |
| JRC-010 | MÍDIA E ANEXO | Coleta | Configurável | `input` | Entrada de documento ou imagem. Guarda a referência da conversa. |
| JRC-011 | MÍDIA E ANEXO | Imagem | Configurável | `media` | Mídia privada da caixa. O tipo efetivo depende do arquivo selecionado. |
| JRC-012 | MÍDIA E ANEXO | Vídeo | Configurável | `media` | Mídia privada da caixa. O tipo efetivo depende do arquivo selecionado. |
| JRC-013 | MÍDIA E ANEXO | Áudio | Configurável | `media` | Mídia privada da caixa. O tipo efetivo depende do arquivo selecionado. |
| JRC-014 | MÍDIA E ANEXO | Documento | Configurável | `media` | Mídia privada da caixa. O tipo efetivo depende do arquivo selecionado. |
| JRC-015 | INTELIGÊNCIA ARTIFICIAL | Execução de IA | Consulta | — | Depende de intenções do bot. Geração de texto fica em Mais blocos JRC. |
| JRC-016 | INTELIGÊNCIA ARTIFICIAL | ChatGPT | Configurável | `ai-generate` | Gerador do Broker. Verificar modelo e fornecedor disponíveis. |
| JRC-017 | INTELIGÊNCIA ARTIFICIAL | Arquivos | Consulta | — | Pendente origem, leitura, escopo e retenção. |
| JRC-018 | INTELIGÊNCIA ARTIFICIAL | Assistente | Consulta | — | O catálogo bloqueia a criação de agente genérico. |
| JRC-019 | CANAIS | SMS | Consulta | — | Falta provedor autorizado, envio e retorno. |
| JRC-020 | CANAIS | E-mail | Consulta | — | Faltam remetente, políticas e rastreabilidade. |
| JRC-021 | CANAIS | Humano | Configurável | `handoff` | Handoff para destino autorizado. Exige configuração por caixa. |
| JRC-022 | CANAIS | Identificador Webchat | Consulta | — | Canal adiado. |
| JRC-023 | CANAIS | WebView | Consulta | — | Faltam contrato, domínio e retorno. |
| JRC-024 | CANAIS | WhatsApp Flow | Prévia | `whatsapp-flow` | Editor e Playground. Publicação bloqueada até homologação Meta. |
| JRC-025 | CANAIS | Transferência externa | Consulta | — | Falta confirmar sessão e contrato de entrega. Sytel adiada. |
| JRC-026 | CANAIS | Identificador WhatsApp | Consulta | — | Validar dados oficiais e escopo da conversa. |
| JRC-027 | PROGRAMAÇÃO | API | Configurável | `http` | Consulta HTTPS delimitada, com credencial local. |
| JRC-028 | PROGRAMAÇÃO | API v2 | Configurável | `http` | HTTP configurável com método, destino, parâmetros, corpo e rotas. |
| JRC-029 | PROGRAMAÇÃO | Script | Configurável | `variable` | Transformação declarativa scriptV1 e variável de saída. Sem JavaScript livre. |
| JRC-030 | PROGRAMAÇÃO | Mensagem Customizada | Consulta | — | Faltam política de conteúdo e entrega por canal. |
| JRC-031 | ORGANIZAÇÃO | Direcionador | Configurável | `redirect` | Destino pelo nome. Ligação lógica obrigatória sem seta de saída no mapa. |
| JRC-032 | ORGANIZAÇÃO | Transfer de bot | Consulta | — | Confirmar transferência de sessão e variáveis. |
| JRC-033 | ORGANIZAÇÃO | Grupo | Configurável | `subflow` | Subfluxo versionado com retorno. Sem cópia do diagrama de outro bot. |
| JRC-034 | ORGANIZAÇÃO | Condicional | Configurável | `condition` | Comparação numérica, igualdade, conteúdo ou lista. Adicionar regra preserva o caminho alternativo. |
| JRC-035 | ORGANIZAÇÃO | Anotação | Configurável | `annotation` | Texto, cor e referência visual opcional. Sem saída executável. |
| JRC-036 | VTEX | Adicionar ao carrinho | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-037 | VTEX | Remover item do carrinho | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-038 | VTEX | Listar categorias | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-039 | VTEX | Atualizar carrinho | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-040 | VTEX | Buscar produtos do carrinho | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-041 | VTEX | Listar catálogo | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-042 | VTEX | Checkout | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-043 | VTEX | Buscar produto | Consulta | — | Conector de comércio sem contrato validado para esta operação. |
| JRC-044 | ZENDESK | Novo ticket | Consulta | — | Integração adiada. |
| JRC-045 | ZENDESK | Listar tickets | Consulta | — | Integração adiada. |
| JRC-046 | ZENDESK | Checar ticket | Consulta | — | Integração adiada. |
| JRC-047 | ZENDESK | Listar comentários | Consulta | — | Integração adiada. |
| JRC-048 | ZENDESK | Inserir comentários | Consulta | — | Integração adiada. |
| JRC-049 | ZENDESK | Anexar arquivo | Consulta | — | Integração adiada. |
| JRC-050 | ZENDESK | Finalizar ticket | Consulta | — | Integração adiada. |
| JRC-051 | JIRA | Criar novo ticket | Consulta | — | Sem conector homologado para esta ação. |
| JRC-052 | JIRA | Listar projetos | Consulta | — | Sem conector homologado para esta ação. |
| JRC-053 | JIRA | Tipos de tickets | Consulta | — | Sem conector homologado para esta ação. |
| JRC-054 | JIRA | Listar status de ticket | Consulta | — | Sem conector homologado para esta ação. |
| JRC-055 | JIRA | Listar tickets | Consulta | — | Sem conector homologado para esta ação. |
| JRC-056 | JIRA | Checar ticket | Consulta | — | Sem conector homologado para esta ação. |
| JRC-057 | JIRA | Listar prioridades | Consulta | — | Sem conector homologado para esta ação. |
| JRC-058 | JIRA | Listar comentários | Consulta | — | Sem conector homologado para esta ação. |
| JRC-059 | JIRA | Inserir comentário | Consulta | — | Sem conector homologado para esta ação. |
| JRC-060 | JIRA | Anexar arquivo | Consulta | — | Sem conector homologado para esta ação. |
| JRC-061 | JIRA | Finalizar ticket | Consulta | — | Sem conector homologado para esta ação. |
| JRC-062 | RD STATION | Preparar dados do lead | Consulta | — | Exige mapeamento da conversão e das credenciais da empresa. |
| JRC-063 | RD STATION | Criador de lead | Consulta | — | Exige mapeamento da conversão e das credenciais da empresa. |
| JRC-064 | GLPI | Criar ticket | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-065 | GLPI | Listar tickets | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-066 | GLPI | Checar ticket | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-067 | GLPI | Listar comentários | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-068 | GLPI | Inserir comentários | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-069 | GLPI | Anexar arquivo | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-070 | GLPI | Listar grupos | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-071 | GLPI | Finalizar ticket | Consulta | — | Integração específica da Branef. Fora do catálogo executável compartilhado. |
| JRC-072 | TOPDESK | Criar ticket | Consulta | — | Sem conector homologado para esta ação. |
| JRC-073 | TOPDESK | Checar ticket | Consulta | — | Sem conector homologado para esta ação. |
| JRC-074 | TOPDESK | Listar tickets | Consulta | — | Sem conector homologado para esta ação. |
| JRC-075 | TOPDESK | Listar categorias | Consulta | — | Sem conector homologado para esta ação. |
| JRC-076 | TOPDESK | Listar grupos de operadores | Consulta | — | Sem conector homologado para esta ação. |
| JRC-077 | TOPDESK | Inserir pedido | Consulta | — | Sem conector homologado para esta ação. |
| JRC-078 | TOPDESK | Inserir anexo | Consulta | — | Sem conector homologado para esta ação. |
| JRC-079 | TOPDESK | Listar interações do ticket | Consulta | — | Sem conector homologado para esta ação. |
| JRC-080 | TOPDESK | Listar anexos | Consulta | — | Sem conector homologado para esta ação. |
| JRC-081 | TOPDESK | Atualizar status | Consulta | — | Sem conector homologado para esta ação. |
| JRC-082 | TOPDESK | Validação solicitante | Consulta | — | Sem conector homologado para esta ação. |

## Mais blocos JRC e seus tipos JSON

A categoria adicional usa os nomes do catálogo nativo. As 26 opções abaixo incluem o início já existente, a avaliação numérica e tipos também usados pelos atalhos para Script, mídia e geração de texto. Ao todo, a versão conferida do catálogo disponibiliza 35 tipos nativos distintos. Ações com efeitos externos dependem de configuração e validação por empresa e canal.

| Nome na biblioteca | Campo `type` | Uso |
|---|---|---|
| Mensagem recebida | `start` | Representa o Início, que já vem no mapa vazio. Cada mapa tem um único início. |
| Atendentes da caixa | `directory-menu` | Oferece atendentes da rota da caixa. A disponibilidade depende da configuração dessa caixa. |
| Decidir por vários valores | `switch` | Avalia uma variável com vários caminhos e uma saída padrão. |
| Definir variável | `variable` | Define uma variável com valor ou transformação. A opção Script também usa esse tipo. |
| Definir dado | `data-set` | Guarda um valor na variável escolhida. |
| Renomear dado | `data-rename` | Muda o nome de um campo. |
| Selecionar campos | `data-pick` | Escolhe os campos de interesse de um objeto. |
| Mesclar objetos | `data-merge` | Combina objetos. |
| Mapear lista | `data-map` | Extrai um campo dos itens de uma lista. |
| Filtrar lista | `data-filter` | Seleciona os itens que atendem ao critério. |
| Ler JSON | `json-parse` | Converte texto em um valor JSON durante a conversa. A criação de um bot por arquivo fica em Criar bot. |
| Gerar JSON | `json-stringify` | Converte um valor em texto JSON durante a conversa. |
| Expressão segura | `expression` | Aplica operações permitidas a valores da conversa. |
| Avaliação de 1 a 5 | `menu` | Avaliação simples com cinco opções e destinos independentes. |
| IA: gerar | `ai-generate` | Gera texto com o modelo disponível à empresa. |
| IA: classificar | `ai-classify` | Escolhe uma categoria. Requer configuração de IA da empresa. |
| IA: extrair | `ai-extract` | Obtém campos estruturados. Requer configuração de IA da empresa. |
| IA: resumir | `ai-summarize` | Produz um resumo. Requer configuração de IA da empresa. |
| Encerrar | `end` | Termina a execução do bot. |
| Enviar mídia | `media` | Entrega uma mídia autorizada. Os atalhos de imagem, vídeo, áudio e documento usam esse mesmo tipo. |
| Horário | `schedule` | Escolhe a saída para expediente aberto ou fechado. |
| Adicionar etiqueta | `tag` | Adiciona uma etiqueta à conversa. |
| Definir atributo | `attribute` | Define um atributo da conversa. |
| Nota interna | `note` | Registra uma nota na conversa. Para um lembrete no mapa, use Anotação. |
| Resolver e encerrar | `resolve` | Solicita a resolução da conversa e o fim da execução. |
| CRM: lead, tarefa ou reunião | `domain` | Solicita uma operação do CRM habilitada para a empresa. |

## Rastreamento do incremento

| Jornada | React | Contrato e serviço | Persistência e execução | Evidência |
|---|---|---|---|---|
| Do zero | NewAutomationPage, NativeNewFlow | POST /v1/automations com grafo novo | automation_definitions por empresa. Sem ativação. | NewAutomation.idempotency e native-flow/blank-bot |
| Escolher e nomear | BlockLibrary, FlowCanvas, StudioBar | GET /v1/automation-nodes e definições v1. PUT /v1/automations/:id com revisão ao salvar | Mesmo rascunho e histórico. A inserção não dispara worker. | FlowCanvas.library, FlowCanvas.ligo, DiagramStudio |
| Prévia e importação | prepareBotJson, ImportReview | POST /v1/automation-imports/preview, confirmação da Console em POST /v1/automation-imports e criação do rascunho | Console usa automation_import_artifacts e automation_definitions. O editor embarcado usa o transporte delegado e cria a partir da prévia. | bot-json, automation-importer, automation-import-action-remapping, automation-import-credential-remapping |
| Exemplo executável | ScriptDesk e editor de mensagem | convertAutomationArtifact, validateAutomationGraph, executeAutomation | Motor em processo com dados sintéticos. Sem canal e sem provedor. | automation-library-example |
