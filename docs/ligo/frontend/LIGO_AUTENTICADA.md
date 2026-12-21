# Inventário autenticado da Ligo · 14/12/2026

**17/12/2026 · Referências do criador.** Confirmados pelo navegador os campos de Menu e Formulário em mapas existentes, sem editar a origem. O portal de APIs com plural e o manual do criador no singular são distintos. Ver [catálogo com links e limites](../MANUAL-CONSTRUTOR.md). Há artigo específico relacionado a 56 dos 82 itens. Isso não significa que todos os painéis tenham sido abertos ou implementados. Os 60 nomes de voz têm aba própria de consulta.

Acesso pelo navegador do Codex a [Bots](https://bots.digitalcontact.cloud/bots) após mudar o diretório inicial para o projeto local. Leitura das telas e controles, abertura e cancelamento de formulários vazios. Nenhum cadastro, clonagem, exclusão, alteração de bot, integração, restauração, teste de canal ou publicação realizado. Dados dos clientes, ativos gráficos, valores de credenciais e conteúdo de conversas ficam fora do catálogo.

## Estrutura observada

| Área | Hierarquia, interação e estados | Diferença ou pendência JRC |
|---|---|---|
| Navegação | Barra lateral com perfil, empresa, setor, plano, novidades, Bots, URAs, três relatórios e documentação | Manter organização e permissões do shell JRC |
| Bots | Nome, descrição opcional, ícone, estado Ligado ou Desligado e Opções. Ações Editar fluxo, Canais, Clonar e Excluir | Editar permanece direto. A configuração do canal passa pela caixa. Arquivar tem semântica distinta de excluir. Não derivar conexão da publicação |
| Criar bot | Menu com Chatbot, Modelos e Por ID | Broker já oferece modelos e importação R2. ID de clonagem continua pendente, sem conversão automática de ID externo |
| Chatbot | Modal Novo bot com nome até 26, descrição até 150 com contador e ações Cancelar e Criar | Broker preserva nomes até 120 para compatibilidade e usa descrição até 150 |
| Por ID | Modal com Clone ID até 36, nome até 26 e descrição até 650. Cancelar ou Criar por ID | Não houve submissão. Validar autoridade e origem antes de admitir clonagem |
| Modelos | [Catálogo](https://bots.digitalcontact.cloud/bots/templates) com busca, ilustração, título e resumo por finalidade | Modelos próprios do Broker, sem uso dos ativos originais |
| Bot selecionado | Cabeçalho com nome, descrição, Desligar, Testar, Editar fluxo e Publicado. Nove abas abaixo | Estado operacional separado da versão. A ação Desligar não foi exercitada |
| Resumo | Ver relatórios, três contagens no mês e lista de canais | Validar denominadores, período e autorização |
| Identidade | Foto, nome 26, descrição 150, fuso, Accounts, Salvar e privacidade com opção de não armazenar mensagens do usuário no histórico | Descrição e nome no diálogo JRC. Fuso de blocos não comprova configuração global. Política de retenção pendente |
| Canais | WebChat, WhatsApp, RCS, Messenger, Instagram, Mobile, Google Chat e Custom. Barra de canais, pop-up, acesso rápido, configurações de canal e segurança | Comparar cada recurso com as capacidades por caixa, sem vincular canais |
| Atendimento humano | Seleção de plataforma, endpoint de encerramento e Salvar | Verificar retorno, idempotência e correlação com a fila humana |
| Comportamento | Duração da sessão, rotas de fuga, horário de atendimento, dias de folga e pesquisas | A duração usa campo de tempo e Salvar. Horário refere-se ao transbordo humano. Dias de folga incluem aviso. Não inferir duração universal |
| Rotas de fuga | Ativadores Tempo, Gatilho, Mídia e Emoji. Entrada por Enter, ação Mensagem ou Bloco, seletor de destino e exclusão. Texto de ajuda indica equivalência de acentos e caixa | Prévia local normaliza palavras, preserva rótulos e sinaliza conflitos. Ordem e interrupção efetiva continuam sem prova |
| Integrações | SMS, Email, transferência externa, TOPdesk, Zendesk, Jira, GLPi, Google Storage, VTex, ChatGPT e Lira | Apenas catálogo observado. GLPI da Branef permanece exclusivo. Configurações privadas não foram abertas |
| Inteligência artificial | NLU e Lira | Validar parâmetros e fallback com provedor simulado |
| Fraseologia | Busca, Procurar, Salvo, textos editáveis e campos de rotas de fuga | Não copiar textos de clientes. Verificar escopo de substituição e estados de edição |
| Forks | Busca, Criar fork e estado vazio com chamada para o primeiro fork | Divergência, conflito e retorno ainda sem prova |
| Editor | Breadcrumb, grupos navegáveis, conexões, início, ajuste à tela, zoom percentual, busca, personalização, Salvo e Testar | O Broker dispõe de localizador e inspetor. Painel de personalização e teste original não validados |
| Variáveis | Nome obrigatório, valor padrão e opções Padrão, Não Armazenar, Criptografar e Bot. Criar ou cancelar | Exigir prova de escopo, criptografia e descarte antes de oferecer modos equivalentes |
| Tags e versões | Nome e Criar tag. Versões anteriores com ação Restaurar por entrada | Não houve criação ou restauração. Confirmar quais elementos uma restauração inclui |
| URAs | Números, horários, busca e Criar URA. Cartão com Editar fluxo, Clonar e Excluir. Modal com nome até 26 e descrição até 650 | Não executar telefonia. Sytel e IMBridge adiados |
| Relatórios de bots | Bot, período, início e fim com hora, Filtrar e Acessar o bot. Dashboard vazio com Adicionar indicador. Status real-time, histórico de mensagens, log de erros, log criador, central e modelos | Abas observadas sem extrair mensagens ou logs. Validar 25 indicadores individualmente |
| Relatórios de URA | Dashboard, chamadas, agente de IA, erros, log criador, template e central. Mais filtros, Filtrar, Criar e seleção de dashboard | Mapear métricas antes da fase de telefonia |
| Relatórios da empresa | Dashboard, dados, mensagens, conversas, consumo, auditoria, período e filtros | Restringir consultas à empresa ativa |
| Administração | Empresa com Geral, Setores, Usuários, Plano, Plano URA, Voicebot e URA Cloud. Consumo e histórico de alterações | Permissões e limites por setor pendentes. Nenhuma mudança de plano |

Os limites foram lidos nos controles renderizados. Não comprovam validação do servidor do fornecedor. Não houve inspeção individual dos 142 formulários nem verificação móvel de todas as telas originais. A [galeria](galeria.html) é exclusivamente do Broker com dados sintéticos.

### Subtelas de comportamento

- Horário de atendimento humano apresenta tabela de nome, períodos e ações, com novo horário, edição e exclusão. Nenhuma ação de escrita exercitada.
- Dias de folga oferece busca, importação de feriados do Brasil e inclusão manual. A tabela exibe feriado, tipo, início, fim e ações. A interface informa atualização anual. A seção de ação permite selecionar item do fluxo, editar horário de atendimento e salvar. A execução anual e os critérios de sobreposição não foram observados.
- Pesquisas apresenta o botão Criar pesquisa e estado de lista vazia. Questionários e transmissão de respostas pendem de evidência.

## Paletas e propriedades conferidas em 14/12/2026

Na biblioteca recolhível no canto superior esquerdo, conferi os nomes e a ordem dos [142 itens](BLOCOS.md). Os grupos abrem por título. A busca apresenta resultados de várias categorias, incluindo nomes repetidos. No chatbot, `formulario` encontra Formulário e `ticket` traz 18 resultados. Na URA, `audio` traz oito. O editor de voz exibia apenas o início no fluxo consultado, estado salvo, banco de áudio, variáveis, tags e versões. Nenhum item foi arrastado ou gravado.

| Biblioteca | Categorias e quantidades |
|---|---|
| Chatbot · 82 | Texto e menu 8, mídia e anexo 6, IA 4, canais 8, programação 4, organização 5, VTEX 8, Zendesk 7, Jira 11, RD Station 2, GLPI 8, Topdesk 11 |
| URA · 60 | Função 17, integração 9, reconhecimento DTMF 4, reconhecimento de voz 2, cognitivo de voz 8, agente de IA 3, agente de IA Pro 3, transferência 8, Topdesk 4, Zendesk 2 |

Inspeção em blocos existentes, sem alterar valores. Os painéis mostraram acesso rápido, checkpoint, tags, tempo de digitação em segundos, descrição do evento e exclusão. Os limites abaixo são indicadores da interface. Falta testar as rejeições pelo servidor, os valores padrão e a reabertura em ambiente de ensaio.

| ID | Controles observados | Verificação pendente |
|---|---|---|
| JRC-001 Texto | IA, mensagem com contador até 1000, alternativa, omissão da mensagem do bot no histórico e gravação da resposta em variável | Seleção de alternativa, escopo, privacidade e momento da captura |
| JRC-002 Menu | IA, enunciado até 1000 e alternativa, resposta e opção escolhida, opções numéricas, botões de sugestão, título, legenda, erro até 1000, tentativas, destino de inatividade, ignorar regras de escape, saída de escape sem condição aceita e último checkpoint | Valor gravado, precedência entre falha, inatividade e escape, concorrência com resposta |
| JRC-011 Imagem | Arrastar arquivo ou informar URL, título e texto alternativo | Tipos, tamanho, falha de download, autorização e persistência por canal |

Restam 79 painéis de chatbot e 60 de URA por examinar nesta série. Para avançar, usar blocos já presentes ou um ambiente de ensaio descartável. A ausência de correspondência nunca habilita um conector. Não foram guardados textos de clientes, imagens da conta ou segredos.

## Segunda rodada · nove painéis adicionais de chatbot

Leitura em dois mapas já existentes e nos grupos acessíveis pelo editor. Entrar no grupo e voltar pelo nome do fluxo pai permitiu navegar sem criar nós. Não foram abertos conteúdos de script, cabeçalhos, mensagens ou credenciais para cópia. Nenhuma integração foi acionada. O [índice oficial](https://docs.bots.digitalcontact.cloud/) abriu nesta rodada e apresenta integração humana, transferência externa, relatórios, sessão, variáveis e canal personalizado. Não documenta ali todas as propriedades da paleta.

| ID | Painel observado | Adaptação no Flow JRC | Limite e aceite pendente |
|---|---|---|---|
| JRC-004 | Formulário com chave de temporizador, série de perguntas, adição e rotas de fuga ignoradas | Encadear capturas independentes em next. Cada pergunta tem variável e prazo próprios | Confirmar comportamento do prazo global, edição e exclusão de perguntas e precedência da fuga |
| JRC-020 | E-mail com remetente, destino, assunto e edição da mensagem | Apenas consulta. Exige política de remetente, segredo por empresa e rastreio de entrega | Validar rejeição, reenvio e resultado incerto sem envio real |
| JRC-021 | Humano com fila, exibição do nome do agente e escape | Handoff nativo com destino autorizado na caixa | Confirmar disponibilidade, aceite humano e visibilidade do nome |
| JRC-028 | API v2 com endpoint, método, cabeçalhos, corpo JSON e variáveis | Atalho para consulta HTTP nativa com configuração nova. Não transportar segredos | Conferir os métodos permitidos, extração, erro e timeout por integração |
| JRC-029 | Script com editor e escape | Revisão manual para expressão ou transformação declarativa | Nunca importar ou executar código arbitrário |
| JRC-031 | Direcionador com ativação do último checkpoint | Manter pendente até confirmar destino, retomada e comportamento sem checkpoint | Não converter automaticamente em condição |
| JRC-032 | Transfer de bot com seletor do bot de destino | Consulta. Não pressupor retorno como num subfluxo | Validar escopo de variáveis, versão e transferência da sessão |
| JRC-033 | Grupo com contador de blocos e entrada no mapa filho | Atalho para configurar subfluxo versionado | Conferir retorno, ciclo, permissões e limite de profundidade |
| JRC-034 | Condicional com tipo, variável, comparação, valor, destino e criação de regra. Escape padrão por mensagem ou bloco, com opção de último checkpoint | Condição binária ou seleção múltipla com destinos explícitos | O escape visível não identifica a porta de uma aresta isolada nos arquivos R2 |

Total acumulado de painéis abertos nesta série em 14/12 é 12 de chatbot e nenhum de URA. Restam 70 de chatbot e 60 de URA. Os registros históricos anteriores continuam válidos para a primeira rodada. Observar controles não comprova a execução do servidor de origem.


## Terceira rodada · 14/12/2026

JRC-003 Menu IA aberto em mapa de teste existente. O painel mostra tags, tempo de digitação, taxa de confiança, temporizador de ociosidade com destino, regra para ignorar rotas de fuga, escape com último checkpoint e descrição de evento. Falta comprovar a escala da confiança, o que acontece no limiar, a seleção de intenções e a precedência entre falha, escape e prazo. Não converter em classificador ou menu comum sem validar essas diferenças.

JRC-024 WhatsApp Flow foi localizado na paleta. Não foi encontrado um exemplar inserido nos mapas verificados de homologação WhatsApp, demonstração, chatbot de grupo e teste. A pesquisa incluiu doze grupos do mapa de teste. Nenhuma gravação no editor de origem. O novo formulário JRC é uma prévia independente e não conta como painel Ligo inspecionado.

Acumulado de 13 painéis de chatbot vistos, 69 de chatbot e 60 de voz pendentes. Para continuar, priorizar um mapa de ensaio com WhatsApp Flow configurado, sem modificar bots em uso.

## Rodada de canais e atendimento humano

Em 14/12, consulta de 11 mapas adicionais e 13 grupos de primeiro nível sem outro painel confirmado. As abas de canal e atendimento de HOYA e Plano Hospital Samaritano confirmaram WhatsApp ligado em ambos, WebChat ligado apenas no segundo e cinco destinos IMBridge distintos por empresa. O campo de encerramento não exibia URL. Ver [levantamento sanitizado](../backend/SYTEL_IMBRIDGE.md). Nenhum endpoint chamado manualmente, nenhum dado de atendimento coletado. As abas não contam como painéis de bloco.

## Cinco operações e canais oficiais

Nove cadastros conferidos, sete com WhatsApp ligado. [Tabela por operação e recursos visíveis](../MIGRACAO_WHATSAPP.md). O painel de IA separa NLU de Lira. Em relatórios foram identificadas sete abas, filtro, dashboard vazio com inclusão de indicador e acesso ao bot. Estes registros não comprovam ingestão de documentos ou geração de relatórios.

## Complemento dos painéis de chatbot · 14/12/2026

Leitura dos diagramas da [rodada HOYA e Samaritano](../FLUXOS_HOYA_SAMARITANO.md) e busca de exemplos nos demais mapas disponíveis. A biblioteca mostrava cartões arrastáveis. Não foi encontrado um controle de prévia para inspecionar todas as propriedades sem inserir blocos. Nenhuma inserção, edição, execução, gravação ou alteração de canal realizada na Ligo.

| Referência | Exemplar e controles visíveis | Tratamento no Flow |
|---|---|---|
| JRC-006 Pesquisa | HOYA Ativa. Aviso de configuração pendente e dependência de pesquisa cadastrada. Título, acesso rápido, checkpoint, tags, digitação de 1 s, seletor de pesquisa, 3 tentativas, rota de fuga, ignoradas, mensagem ou bloco, último checkpoint, finalização de até 1000 caracteres e descrição do evento | Importar Nps como referência bloqueada. Escolha explícita de pesquisa JRC de 1 a 5 com nota, limite e tempo de espera. Escala da origem, catálogo, métricas e publicação pendentes |
| JRC-012 Vídeo | Construtora, grupo de lançamento. Acesso rápido, checkpoint, tags, digitação, área de arrastar ou selecionar arquivo, nome e descrição de evento. Estado inicial sem vídeo | Adaptar para mídia com canal e revisão próprios. Sem upload, formatos e limites por conferir |
| JRC-062 Preparar dados do lead | Agência. IA, checkpoint, tags, pergunta até 200 caracteres, campo RD obrigatório, validação de texto, mensagem de erro até 1000, limite, fuga por checkpoint, mensagem ou bloco, finalização até 1000 e descrição do evento | Coleta e validação locais a especificar. Campo externo e integração RD adiados |
| JRC-063 Criador de lead | Agência. Tags, identificador de conversão, último checkpoint, fuga por mensagem ou bloco, finalização até 1000 e descrição do evento | Exige mapeamento de conversão e política de duplicidade. RD adiado |

A contagem passa de 13 para 17 painéis de chatbot. Dos 69 anteriores, 4 foram abertos e 65 seguem sem inspeção individual. A [lista por ID](BLOCOS.md) separa esses casos dos 60 de URA. Para avançar sem alterar a origem, usar exemplares existentes, documentação de propriedades ou um ambiente de edição isolado. Conferir também permissões, validações de gravação e responsividade na origem.

## Revisão de ocorrências de API v2, Script e Condicional

Foram classificados 48 cartões de API e 107 de script e verificadas nove condições nos 17 diagramas de HOYA e Samaritano. O comportamento observável e as diferenças de cobertura estão em [Contratos e rotas](../CONTRATOS_E_ROTAS.md). As operações de script foram classificadas sem executar ou transportar o programa da origem. A leitura de novos exemplares de tipos já inspecionados mantém o total em 17 de 82.

## 14/12 · Cobertura de grupos e perguntas

Inspeção adicional de seis telas principais e 29 grupos, incluindo grupos aninhados, para localizar os tipos ainda sem painel. Os 35 diagramas adicionais não forneceram novos tipos de chatbot. Não somar estes diagramas aos 17 mapas privados nem aos 35 diagramas do kit. A paleta oferecia arrastar o bloco e o histórico oferecia restauração. Nenhuma dessas ações foi acionada. A contagem permanece em 17 de 82. É necessário um exemplo existente ou ambiente de edição isolado para os 65 restantes.

O painel Formulário apresenta perguntas expansíveis, variável, validação, mensagem de falha e número de tentativas. Nas consultas, a primeira OS e a repetição têm limites diferentes. Os quatro formulários do Samaritano e os dez da HOYA estão descritos em [Contratos e rotas](../CONTRATOS_E_ROTAS.md). Os títulos de contagem da HOYA foram confrontados com o efeito observado de atribuição. Não foram capturadas telas de clientes com dados reais.

## Conferência em 15/12/2026

No bot institucional, o cartão leva ao resumo e às abas Identidade, Canais, Atendimento humano, Comportamento, Integrações, Inteligência artificial, Fraseologia e Forks. O menu de criação oferece Chatbot, Modelos e Por ID. Os painéis de tags e variáveis oferecem pesquisa e criação. Versões anteriores apresenta horários e ação de restaurar. A personalização oferece três estilos de atalho. Nenhuma configuração foi salva na referência.

No Broker, o acesso começa no cartão em Opções → Configurações. O índice usa os blocos do próprio rascunho para abrir o inspetor. A configuração de canais Meta é da empresa. A versão em atendimento fica separada do rascunho. O histórico permite comparar versões e copiar para rascunho antes de publicar. A presença de grupos de variáveis ou subfluxos não comprova paridade das bibliotecas globais ou de forks.
