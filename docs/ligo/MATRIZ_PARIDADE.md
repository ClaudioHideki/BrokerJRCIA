# Matriz funcional • 15/12/2026

**17/12 · Manual do Flow JRC no editor.** Acesso contextual por bloco e pesquisa interna, inclusive para Leitor. Script tem edição por campos ou JSON de quatro operações e teste com dados fictícios. API v2 tem inserção de variáveis e prévia tipada do corpo sem rede. Testes de contrato, motor e interface não homologam chamadas externas. A cobertura de execução dos 142 itens permanece separada da cobertura documental. [Guia de configuração](MANUAL-CONSTRUTOR.md).

**17/12 · Revisão pelo [manual do criador](MANUAL-CONSTRUTOR.md).** JRC-031 e 035 ganham configuração e suporte nativo. JRC-006 e 015 voltam a consulta por exigirem questionários e intenções. Permanecem 18 atalhos, uma prévia, 63 consultas e 60 referências de voz. JRC-001, 002, 004, 007 e 034 têm configurações e validações ampliadas. Os 35 tipos nativos do Broker não medem a paridade de ponta a ponta.

**17/12 · Biblioteca de criação (JRC-001 a JRC-082).** [Quadro de cada bloco](BIBLIOTECA-BLOCOS.md) com 82 nomes em 12 categorias, 18 atalhos de configuração, uma prévia e 63 itens de consulta. A cobertura de inserção e a cobertura do motor são medidas separadamente. Os estados de homologação anteriores permanecem válidos.

**17/12 · Ensaio complementar de Canais (JRC-175).** A simulação local a partir de um bot selecionado usa caixas QR e Meta fictícias. O vínculo operacional continua separado da simulação. A verificação por API criou e reabriu o bot do LAB. Mantido o estado do catálogo até haver aceitação física. [Verificação por etapa](PRONTIDAO-CANAIS.md).

[Dados e evidências](matriz.json) · [Painel local](dashboard/index.html)

Cada linha mede um cenário. A presença de um candidato não confirma equivalência. Os testes da importação cobrem apenas o comportamento descrito.

| ID | Módulo | Categoria | Recurso | Candidato | Estado | Aceite |
|---|---|---|---|---|---|---|
| JRC-001 | Chatbot | TEXTO E MENU | Texto | message | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Texto |
| JRC-002 | Chatbot | TEXTO E MENU | Menu | menu | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Menu |
| JRC-003 | Chatbot | TEXTO E MENU | Menu IA | ai-classify + menu | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Menu IA |
| JRC-004 | Chatbot | TEXTO E MENU | Formulário | input | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Formulário |
| JRC-005 | Chatbot | TEXTO E MENU | Carrossel | — | IDENTIFICADO | Sem correspondência direta de Carrossel |
| JRC-006 | Chatbot | TEXTO E MENU | Pesquisa | menu + input | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Pesquisa |
| JRC-007 | Chatbot | TEXTO E MENU | Temporizador | delay | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Temporizador |
| JRC-008 | Chatbot | TEXTO E MENU | Card | — | IDENTIFICADO | Sem correspondência direta de Card |
| JRC-009 | Chatbot | MÍDIA E ANEXO | Mídia dinâmica | media | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Mídia dinâmica |
| JRC-010 | Chatbot | MÍDIA E ANEXO | Coleta | input | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Coleta |
| JRC-011 | Chatbot | MÍDIA E ANEXO | Imagem | media | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Imagem |
| JRC-012 | Chatbot | MÍDIA E ANEXO | Vídeo | media | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Vídeo |
| JRC-013 | Chatbot | MÍDIA E ANEXO | Áudio | media | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Áudio |
| JRC-014 | Chatbot | MÍDIA E ANEXO | Documento | media | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Documento |
| JRC-015 | Chatbot | INTELIGÊNCIA ARTIFICIAL | Execução de IA | ai-generate | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Execução de IA |
| JRC-016 | Chatbot | INTELIGÊNCIA ARTIFICIAL | ChatGPT | ai-generate | EXISTENTE_NAO_VALIDADO | Comparar comportamento de ChatGPT |
| JRC-017 | Chatbot | INTELIGÊNCIA ARTIFICIAL | Arquivos | — | IDENTIFICADO | Sem correspondência direta de Arquivos |
| JRC-018 | Chatbot | INTELIGÊNCIA ARTIFICIAL | Assistente | ai-agent | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Assistente |
| JRC-019 | Chatbot | CANAIS | SMS | — | IDENTIFICADO | Sem correspondência direta de SMS |
| JRC-020 | Chatbot | CANAIS | E-mail | — | IDENTIFICADO | Sem correspondência direta de E-mail |
| JRC-021 | Chatbot | CANAIS | Humano | handoff | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Humano |
| JRC-022 | Chatbot | CANAIS | Identificador Webchat | — | IDENTIFICADO | Sem correspondência direta de Identificador Webchat |
| JRC-023 | Chatbot | CANAIS | WebView | — | IDENTIFICADO | Sem correspondência direta de WebView |
| JRC-024 | Chatbot | CANAIS | WhatsApp Flow | whatsapp-flow | EXISTENTE_NAO_VALIDADO | Preparar prévia por conexão oficial e validar o ciclo de execução em homologação |
| JRC-025 | Chatbot | CANAIS | Transferência externa | — | IDENTIFICADO | Sem correspondência direta de Transferência externa |
| JRC-026 | Chatbot | CANAIS | Identificador WhatsApp | — | IDENTIFICADO | Sem correspondência direta de Identificador WhatsApp |
| JRC-027 | Chatbot | PROGRAMAÇÃO | API | http | EXISTENTE_NAO_VALIDADO | Comparar comportamento de API |
| JRC-028 | Chatbot | PROGRAMAÇÃO | API v2 | http | EXISTENTE_NAO_VALIDADO | Comparar comportamento de API v2 |
| JRC-029 | Chatbot | PROGRAMAÇÃO | Script | code | EXISTENTE_NAO_VALIDADO | Criação indisponível de Script |
| JRC-030 | Chatbot | PROGRAMAÇÃO | Mensagem Customizada | — | IDENTIFICADO | Sem correspondência direta de Mensagem Customizada |
| JRC-031 | Chatbot | ORGANIZAÇÃO | Direcionador | — | IDENTIFICADO | Sem correspondência direta de Direcionador |
| JRC-032 | Chatbot | ORGANIZAÇÃO | Transfer de bot | subflow | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Transfer de bot |
| JRC-033 | Chatbot | ORGANIZAÇÃO | Grupo | subflow | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Grupo |
| JRC-034 | Chatbot | ORGANIZAÇÃO | Condicional | condition + switch | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Condicional |
| JRC-035 | Chatbot | ORGANIZAÇÃO | Anotação | — | IDENTIFICADO | Sem correspondência direta de Anotação |
| JRC-036 | Chatbot | VTEX | Adicionar ao carrinho | — | IDENTIFICADO | Sem correspondência direta de Adicionar ao carrinho |
| JRC-037 | Chatbot | VTEX | Remover item do carrinho | — | IDENTIFICADO | Sem correspondência direta de Remover item do carrinho |
| JRC-038 | Chatbot | VTEX | Listar categorias | — | IDENTIFICADO | Sem correspondência direta de Listar categorias |
| JRC-039 | Chatbot | VTEX | Atualizar carrinho | — | IDENTIFICADO | Sem correspondência direta de Atualizar carrinho |
| JRC-040 | Chatbot | VTEX | Buscar produtos do carrinho | — | IDENTIFICADO | Sem correspondência direta de Buscar produtos do carrinho |
| JRC-041 | Chatbot | VTEX | Listar catálogo | — | IDENTIFICADO | Sem correspondência direta de Listar catálogo |
| JRC-042 | Chatbot | VTEX | Checkout | — | IDENTIFICADO | Sem correspondência direta de Checkout |
| JRC-043 | Chatbot | VTEX | Buscar produto | — | IDENTIFICADO | Sem correspondência direta de Buscar produto |
| JRC-044 | Chatbot | ZENDESK | Novo ticket | — | IDENTIFICADO | Sem correspondência direta de Novo ticket |
| JRC-045 | Chatbot | ZENDESK | Listar tickets | — | IDENTIFICADO | Sem correspondência direta de Listar tickets |
| JRC-046 | Chatbot | ZENDESK | Checar ticket | — | IDENTIFICADO | Sem correspondência direta de Checar ticket |
| JRC-047 | Chatbot | ZENDESK | Listar comentários | — | IDENTIFICADO | Sem correspondência direta de Listar comentários |
| JRC-048 | Chatbot | ZENDESK | Inserir comentários | — | IDENTIFICADO | Sem correspondência direta de Inserir comentários |
| JRC-049 | Chatbot | ZENDESK | Anexar arquivo | — | IDENTIFICADO | Sem correspondência direta de Anexar arquivo |
| JRC-050 | Chatbot | ZENDESK | Finalizar ticket | — | IDENTIFICADO | Sem correspondência direta de Finalizar ticket |
| JRC-051 | Chatbot | JIRA | Criar novo ticket | — | IDENTIFICADO | Sem correspondência direta de Criar novo ticket |
| JRC-052 | Chatbot | JIRA | Listar projetos | — | IDENTIFICADO | Sem correspondência direta de Listar projetos |
| JRC-053 | Chatbot | JIRA | Tipos de tickets | — | IDENTIFICADO | Sem correspondência direta de Tipos de tickets |
| JRC-054 | Chatbot | JIRA | Listar status de ticket | — | IDENTIFICADO | Sem correspondência direta de Listar status de ticket |
| JRC-055 | Chatbot | JIRA | Listar tickets | — | IDENTIFICADO | Sem correspondência direta de Listar tickets |
| JRC-056 | Chatbot | JIRA | Checar ticket | — | IDENTIFICADO | Sem correspondência direta de Checar ticket |
| JRC-057 | Chatbot | JIRA | Listar prioridades | — | IDENTIFICADO | Sem correspondência direta de Listar prioridades |
| JRC-058 | Chatbot | JIRA | Listar comentários | — | IDENTIFICADO | Sem correspondência direta de Listar comentários |
| JRC-059 | Chatbot | JIRA | Inserir comentário | — | IDENTIFICADO | Sem correspondência direta de Inserir comentário |
| JRC-060 | Chatbot | JIRA | Anexar arquivo | — | IDENTIFICADO | Sem correspondência direta de Anexar arquivo |
| JRC-061 | Chatbot | JIRA | Finalizar ticket | — | IDENTIFICADO | Sem correspondência direta de Finalizar ticket |
| JRC-062 | Chatbot | RD STATION | Preparar dados do lead | — | IDENTIFICADO | Sem correspondência direta de Preparar dados do lead |
| JRC-063 | Chatbot | RD STATION | Criador de lead | domain | EXISTENTE_NAO_VALIDADO | Comparar comportamento de Criador de lead |
| JRC-064 | Chatbot | GLPI | Criar ticket | — | IDENTIFICADO | Sem correspondência direta de Criar ticket |
| JRC-065 | Chatbot | GLPI | Listar tickets | — | IDENTIFICADO | Sem correspondência direta de Listar tickets |
| JRC-066 | Chatbot | GLPI | Checar ticket | — | IDENTIFICADO | Sem correspondência direta de Checar ticket |
| JRC-067 | Chatbot | GLPI | Listar comentários | — | IDENTIFICADO | Sem correspondência direta de Listar comentários |
| JRC-068 | Chatbot | GLPI | Inserir comentários | — | IDENTIFICADO | Sem correspondência direta de Inserir comentários |
| JRC-069 | Chatbot | GLPI | Anexar arquivo | — | IDENTIFICADO | Sem correspondência direta de Anexar arquivo |
| JRC-070 | Chatbot | GLPI | Listar grupos | — | IDENTIFICADO | Sem correspondência direta de Listar grupos |
| JRC-071 | Chatbot | GLPI | Finalizar ticket | — | IDENTIFICADO | Sem correspondência direta de Finalizar ticket |
| JRC-072 | Chatbot | TOPDESK | Criar ticket | — | IDENTIFICADO | Sem correspondência direta de Criar ticket |
| JRC-073 | Chatbot | TOPDESK | Checar ticket | — | IDENTIFICADO | Sem correspondência direta de Checar ticket |
| JRC-074 | Chatbot | TOPDESK | Listar tickets | — | IDENTIFICADO | Sem correspondência direta de Listar tickets |
| JRC-075 | Chatbot | TOPDESK | Listar categorias | — | IDENTIFICADO | Sem correspondência direta de Listar categorias |
| JRC-076 | Chatbot | TOPDESK | Listar grupos de operadores | — | IDENTIFICADO | Sem correspondência direta de Listar grupos de operadores |
| JRC-077 | Chatbot | TOPDESK | Inserir pedido | — | IDENTIFICADO | Sem correspondência direta de Inserir pedido |
| JRC-078 | Chatbot | TOPDESK | Inserir anexo | — | IDENTIFICADO | Sem correspondência direta de Inserir anexo |
| JRC-079 | Chatbot | TOPDESK | Listar interações do ticket | — | IDENTIFICADO | Sem correspondência direta de Listar interações do ticket |
| JRC-080 | Chatbot | TOPDESK | Listar anexos | — | IDENTIFICADO | Sem correspondência direta de Listar anexos |
| JRC-081 | Chatbot | TOPDESK | Atualizar status | — | IDENTIFICADO | Sem correspondência direta de Atualizar status |
| JRC-082 | Chatbot | TOPDESK | Validação solicitante | — | IDENTIFICADO | Sem correspondência direta de Validação solicitante |
| JRC-083 | URA | FUNÇÃO | Áudio | — | ADIADO | Validar telefonia de Áudio |
| JRC-084 | URA | FUNÇÃO | Áudio TTS | — | ADIADO | Validar telefonia de Áudio TTS |
| JRC-085 | URA | FUNÇÃO | Atribuição de variável | — | ADIADO | Validar telefonia de Atribuição de variável |
| JRC-086 | URA | FUNÇÃO | Condicional | — | ADIADO | Validar telefonia de Condicional |
| JRC-087 | URA | FUNÇÃO | Condicional variável | — | ADIADO | Validar telefonia de Condicional variável |
| JRC-088 | URA | FUNÇÃO | Condicional de tempo | — | ADIADO | Validar telefonia de Condicional de tempo |
| JRC-089 | URA | FUNÇÃO | Direcionador | — | ADIADO | Validar telefonia de Direcionador |
| JRC-090 | URA | FUNÇÃO | Desligar chamada | — | ADIADO | Validar telefonia de Desligar chamada |
| JRC-091 | URA | FUNÇÃO | Grupo | — | ADIADO | Validar telefonia de Grupo |
| JRC-092 | URA | FUNÇÃO | Log | — | ADIADO | Validar telefonia de Log |
| JRC-093 | URA | FUNÇÃO | Anotação | — | ADIADO | Validar telefonia de Anotação |
| JRC-094 | URA | FUNÇÃO | Realizar Chamada | — | ADIADO | Validar telefonia de Realizar Chamada |
| JRC-095 | URA | FUNÇÃO | Manipulação de lista | — | ADIADO | Validar telefonia de Manipulação de lista |
| JRC-096 | URA | FUNÇÃO | Alterar centro de custo | — | ADIADO | Validar telefonia de Alterar centro de custo |
| JRC-097 | URA | FUNÇÃO | Sleep | — | ADIADO | Validar telefonia de Sleep |
| JRC-098 | URA | FUNÇÃO | Ativar Redial Customizado | — | ADIADO | Validar telefonia de Ativar Redial Customizado |
| JRC-099 | URA | FUNÇÃO | Buscar Redial Customizado | — | ADIADO | Validar telefonia de Buscar Redial Customizado |
| JRC-100 | URA | INTEGRAÇÃO | API | — | ADIADO | Validar telefonia de API |
| JRC-101 | URA | INTEGRAÇÃO | Webhook - final atendimento | — | ADIADO | Validar telefonia de Webhook - final atendimento |
| JRC-102 | URA | INTEGRAÇÃO | SMS | — | ADIADO | Validar telefonia de SMS |
| JRC-103 | URA | INTEGRAÇÃO | WhatsApp HSM | — | ADIADO | Validar telefonia de WhatsApp HSM |
| JRC-104 | URA | INTEGRAÇÃO | Callback WhatsApp HSM – abandono do atendimento | — | ADIADO | Validar telefonia de Callback WhatsApp HSM – abandono do atendimento |
| JRC-105 | URA | INTEGRAÇÃO | ChatGPT | — | ADIADO | Validar telefonia de ChatGPT |
| JRC-106 | URA | INTEGRAÇÃO | Voz para Digital Omni - HSM | — | ADIADO | Validar telefonia de Voz para Digital Omni - HSM |
| JRC-107 | URA | INTEGRAÇÃO | Voz para Digital Omni - SMS | — | ADIADO | Validar telefonia de Voz para Digital Omni - SMS |
| JRC-108 | URA | INTEGRAÇÃO | Gemini | — | ADIADO | Validar telefonia de Gemini |
| JRC-109 | URA | RECONHECIMENTO DE DTMF | Menu - Áudio | — | ADIADO | Validar telefonia de Menu - Áudio |
| JRC-110 | URA | RECONHECIMENTO DE DTMF | Menu - TTS | — | ADIADO | Validar telefonia de Menu - TTS |
| JRC-111 | URA | RECONHECIMENTO DE DTMF | Captura váriavel - Áudio | — | ADIADO | Validar telefonia de Captura váriavel - Áudio |
| JRC-112 | URA | RECONHECIMENTO DE DTMF | Captura váriavel - TTS | — | ADIADO | Validar telefonia de Captura váriavel - TTS |
| JRC-113 | URA | RECONHECIMENTO DE VOZ | Transcrição de voz - Áudio | — | ADIADO | Validar telefonia de Transcrição de voz - Áudio |
| JRC-114 | URA | RECONHECIMENTO DE VOZ | Transcrição de voz - TTS | — | ADIADO | Validar telefonia de Transcrição de voz - TTS |
| JRC-115 | URA | COGNITIVO DE VOZ | Cognitivo Bedrock - Áudio | — | ADIADO | Validar telefonia de Cognitivo Bedrock - Áudio |
| JRC-116 | URA | COGNITIVO DE VOZ | Cognitivo Bedrock - TTS | — | ADIADO | Validar telefonia de Cognitivo Bedrock - TTS |
| JRC-117 | URA | COGNITIVO DE VOZ | Cognitivo ChatGPT - Áudio | — | ADIADO | Validar telefonia de Cognitivo ChatGPT - Áudio |
| JRC-118 | URA | COGNITIVO DE VOZ | Cognitivo ChatGPT - TTS | — | ADIADO | Validar telefonia de Cognitivo ChatGPT - TTS |
| JRC-119 | URA | COGNITIVO DE VOZ | Cognitivo Nama | — | ADIADO | Validar telefonia de Cognitivo Nama |
| JRC-120 | URA | COGNITIVO DE VOZ | Cognitivo Lira | — | ADIADO | Validar telefonia de Cognitivo Lira |
| JRC-121 | URA | COGNITIVO DE VOZ | Cognitivo Gemini - Áudio | — | ADIADO | Validar telefonia de Cognitivo Gemini - Áudio |
| JRC-122 | URA | COGNITIVO DE VOZ | Cognitivo Gemini - TTS | — | ADIADO | Validar telefonia de Cognitivo Gemini - TTS |
| JRC-123 | URA | AGENTE DE IA | Agente de IA | — | ADIADO | Validar telefonia de Agente de IA |
| JRC-124 | URA | AGENTE DE IA | Retorno agente de IA | — | ADIADO | Validar telefonia de Retorno agente de IA |
| JRC-125 | URA | AGENTE DE IA | Resumo da conversação | — | ADIADO | Validar telefonia de Resumo da conversação |
| JRC-126 | URA | AGENTE DE IA PRO | Agente de IA Pro | — | ADIADO | Validar telefonia de Agente de IA Pro |
| JRC-127 | URA | AGENTE DE IA PRO | Retorno agente de IA | — | ADIADO | Validar telefonia de Retorno agente de IA |
| JRC-128 | URA | AGENTE DE IA PRO | Resumo da conversação | — | ADIADO | Validar telefonia de Resumo da conversação |
| JRC-129 | URA | TRANSFERÊNCIA | Derivar para fila | — | ADIADO | Validar telefonia de Derivar para fila |
| JRC-130 | URA | TRANSFERÊNCIA | Derivar fila DS | — | ADIADO | Validar telefonia de Derivar fila DS |
| JRC-131 | URA | TRANSFERÊNCIA | Dados Fila DS | — | ADIADO | Validar telefonia de Dados Fila DS |
| JRC-132 | URA | TRANSFERÊNCIA | Derivar Serviço Omni | — | ADIADO | Validar telefonia de Derivar Serviço Omni |
| JRC-133 | URA | TRANSFERÊNCIA | Dados Serviço Omni | — | ADIADO | Validar telefonia de Dados Serviço Omni |
| JRC-134 | URA | TRANSFERÊNCIA | Transfer. Chamada | — | ADIADO | Validar telefonia de Transfer. Chamada |
| JRC-135 | URA | TRANSFERÊNCIA | Transf. entre URA's | — | ADIADO | Validar telefonia de Transf. entre URA's |
| JRC-136 | URA | TRANSFERÊNCIA | Transf. SIP REFER. | — | ADIADO | Validar telefonia de Transf. SIP REFER. |
| JRC-137 | URA | TOPDESK | Consultar chamado | — | ADIADO | Validar telefonia de Consultar chamado |
| JRC-138 | URA | TOPDESK | Criar chamado | — | ADIADO | Validar telefonia de Criar chamado |
| JRC-139 | URA | TOPDESK | Grupo de operadores | — | ADIADO | Validar telefonia de Grupo de operadores |
| JRC-140 | URA | TOPDESK | Validação solicitante | — | ADIADO | Validar telefonia de Validação solicitante |
| JRC-141 | URA | ZENDESK | Consultar ticket | — | ADIADO | Validar telefonia de Consultar ticket |
| JRC-142 | URA | ZENDESK | Criar ticket | — | ADIADO | Validar telefonia de Criar ticket |
| JRC-143 | Relatórios | Indicadores | E-mails enviados | — | IDENTIFICADO | Conferir E-mails enviados contra eventos por empresa e período |
| JRC-144 | Relatórios | Indicadores | SMS enviados | — | IDENTIFICADO | Conferir SMS enviados contra eventos por empresa e período |
| JRC-145 | Relatórios | Indicadores | Total de mensagens | — | IDENTIFICADO | Conferir Total de mensagens contra eventos por empresa e período |
| JRC-146 | Relatórios | Indicadores | Recebidas | — | IDENTIFICADO | Conferir Recebidas contra eventos por empresa e período |
| JRC-147 | Relatórios | Indicadores | Enviadas | — | IDENTIFICADO | Conferir Enviadas contra eventos por empresa e período |
| JRC-148 | Relatórios | Indicadores | Gráfico de mensagens | — | IDENTIFICADO | Conferir Gráfico de mensagens contra eventos por empresa e período |
| JRC-149 | Relatórios | Indicadores | Total Webchat | — | IDENTIFICADO | Conferir Total Webchat contra eventos por empresa e período |
| JRC-150 | Relatórios | Indicadores | Total WhatsApp | — | IDENTIFICADO | Conferir Total WhatsApp contra eventos por empresa e período |
| JRC-151 | Relatórios | Indicadores | Total RCS | — | IDENTIFICADO | Conferir Total RCS contra eventos por empresa e período |
| JRC-152 | Relatórios | Indicadores | Total Messenger | — | IDENTIFICADO | Conferir Total Messenger contra eventos por empresa e período |
| JRC-153 | Relatórios | Indicadores | Total Instagram | — | IDENTIFICADO | Conferir Total Instagram contra eventos por empresa e período |
| JRC-154 | Relatórios | Indicadores | Total Mobile | — | IDENTIFICADO | Conferir Total Mobile contra eventos por empresa e período |
| JRC-155 | Relatórios | Indicadores | Total Google Chat | — | IDENTIFICADO | Conferir Total Google Chat contra eventos por empresa e período |
| JRC-156 | Relatórios | Indicadores | Total Custom | — | IDENTIFICADO | Conferir Total Custom contra eventos por empresa e período |
| JRC-157 | Relatórios | Indicadores | Total Preview | — | IDENTIFICADO | Conferir Total Preview contra eventos por empresa e período |
| JRC-158 | Relatórios | Indicadores | Gráfico de mensagens por canal | — | IDENTIFICADO | Conferir Gráfico de mensagens por canal contra eventos por empresa e período |
| JRC-159 | Relatórios | Indicadores | Total de conversas | — | IDENTIFICADO | Conferir Total de conversas contra eventos por empresa e período |
| JRC-160 | Relatórios | Indicadores | Contabilizadas | — | IDENTIFICADO | Conferir Contabilizadas contra eventos por empresa e período |
| JRC-161 | Relatórios | Indicadores | Abandonadas | — | IDENTIFICADO | Conferir Abandonadas contra eventos por empresa e período |
| JRC-162 | Relatórios | Indicadores | Gráfico de conversas | — | IDENTIFICADO | Conferir Gráfico de conversas contra eventos por empresa e período |
| JRC-163 | Relatórios | Indicadores | Tempo de atendimento por bot | — | IDENTIFICADO | Conferir Tempo de atendimento por bot contra eventos por empresa e período |
| JRC-164 | Relatórios | Indicadores | Tempo de atendimento por humano | — | IDENTIFICADO | Conferir Tempo de atendimento por humano contra eventos por empresa e período |
| JRC-165 | Relatórios | Indicadores | Tempo em fila | — | IDENTIFICADO | Conferir Tempo em fila contra eventos por empresa e período |
| JRC-166 | Relatórios | Indicadores | Gráfico de tempo médio de atendimento | — | IDENTIFICADO | Conferir Gráfico de tempo médio de atendimento contra eventos por empresa e período |
| JRC-167 | Relatórios | Indicadores | Frequência de tags | — | IDENTIFICADO | Conferir Frequência de tags contra eventos por empresa e período |
| JRC-168 | Importação | R2 | Rascunho por diagrama | Automações | TESTADO | Reabrir sem duplicar nem sobrescrever edição |
| JRC-169 | Importação | R2 | Importação por bot | Automações | TESTADO | Reverter todo o lote se um grupo conflitar |
| JRC-170 | Importação | R2 | Histórico | Automações | TESTADO | Abrir edição a partir de uma referência local |
| JRC-171 | Importação | R2 | Isolamento | Automações | TESTADO | Recusar leitura de rascunho de outra empresa |
| JRC-172 | Importação | R2 | Impedimento de publicação | Automações | TESTADO | Rejeitar diagrama com pendência sem gravar versão |
| JRC-173 | Importação | R2 | Grupo versionado | Automações | TESTADO | Manter ID e posição ao preparar a seleção manual de versão |
| JRC-174 | Plataforma | Operação | Empresas e papéis | organizations | IDENTIFICADO | Impedir acesso cruzado em criação, edição e desativação |
| JRC-175 | Plataforma | Operação | Canais | channels | IDENTIFICADO | Vincular uma única rota ativa por caixa |
| JRC-176 | Plataforma | Operação | Sessões | automations | IDENTIFICADO | Retomar a versão selecionada sem duplicar resposta |
| JRC-177 | Plataforma | Operação | Atendimento humano | attendance | IDENTIFICADO | Distinguir fila local de atribuição confirmada e pausa |
| JRC-178 | Plataforma | Operação | Campanhas | integrations | IDENTIFICADO | Deduplicar destinatário e validar consentimento |
| JRC-179 | Plataforma | Operação | Mídia | media-custody | IDENTIFICADO | Revalidar acesso, tipo e disponibilidade |
| JRC-180 | Plataforma | Operação | Auditoria | audit | IDENTIFICADO | Rastrear decisões sem registrar dados pessoais |
| JRC-181 | Plataforma | Operação | Regras globais | automations | IDENTIFICADO | Interromper coleta e resolver conflito explícito |
| JRC-182 | Plataforma | Operação | Temporizadores | automations | IDENTIFICADO | Cancelar geração anterior após resposta |
| JRC-183 | Plataforma | Operação | Calendário | automations | IDENTIFICADO | Aplicar fuso, feriados e múltiplos turnos |
| JRC-184 | Plataforma | Operação | IA | automations | IDENTIFICADO | Limitar orçamento e conferir fallback |
| JRC-185 | Plataforma | Operação | APIs | automation-integrations | IDENTIFICADO | Restringir destinos e proteger segredos |
| JRC-186 | Plataforma | Operação | Sytel e IMBridge | — | ADIADO | Manter inativos até a fase final |
| JRC-187 | Importação | R2 | Condições isoladas | Automações | TESTADO | Avaliar quatro operadores sem inventar precedência ou escape |
| JRC-188 | Importação | R2 | Revisão de regras | Automações | TESTADO | Ler 41 regras e separar 13 temporizadores de palavras e restrições |
| JRC-189 | Importação | R2 | Substituição assistida | Automações | TESTADO | Manter posição, ID e referência até a escolha da saída |
| JRC-190 | Importação | R2 | Recepção com inatividade | Automações | TESTADO | Simular avisos em 5, 10 e 15 minutos e encerramento aos 16 |
| JRC-191 | Importação | R2 | Recuperação da coleta | Automações | TESTADO | Cancelar espera anterior em MENU e deduplicar o evento após reinício |
| JRC-192 | Importação | R2 | Jornada no Chromium | Automações | TESTADO | Reabrir o rascunho editado sem enviar o script de origem |
| JRC-193 | Bots | Jornada local | Listagem de bots | BotWorkspace | TESTADO | Busca por nome, ID e estado com cursor isolado por organização |
| JRC-194 | Bots | Jornada local | Cadastro de bot | NewAutomationPage | TESTADO | Criar modelo nativo sem ativar um canal |
| JRC-195 | Bots | Jornada local | Identidade | BotSettings | TESTADO | Salvar o nome e recusar revisão obsoleta de outra aba |
| JRC-196 | Bots | Jornada local | Editor visual | FlowCanvas | TESTADO | Reabrir rascunho, procurar um bloco e selecioná-lo no inspetor |
| JRC-197 | Bots | Jornada local | Simulador | AutomationEditorPage | TESTADO | Executar expediente, coleta e resposta em horário controlado |
| JRC-198 | Bots | Jornada local | Opções do cartão | BotOptions | TESTADO | Ocultar resultados anteriores durante a busca, abrir ações permitidas e fechar com Escape ou clique externo |
| JRC-199 | Importação | R2 | Condição binária revisada | condition | TESTADO | Confirmar a ligação alternativa, adaptar igualdade ou diferença e reabrir sem literais do inventário |
| JRC-200 | Bots | Jornada local | Identidade do bot | BotDescription | TESTADO | Criar, editar e reabrir descrição de até 150 caracteres |
| JRC-201 | Bots | Jornada local | Descrição por empresa | BotSettings | TESTADO | Preservar em PUT antigo, recusar outra empresa e evitar perda por conflito |
| JRC-202 | Bots | Jornada local | Rotas de fuga | LigoRules | TESTADO | Ignorar acento e caixa apenas na prévia de gatilhos e detectar ambiguidades |
| JRC-203 | Bots | Observação autenticada | Por ID | — | IDENTIFICADO | Validar origem, autorização, versão e isolamento antes de clonar |
| JRC-204 | Bots | Observação autenticada | Clonar | — | IDENTIFICADO | Gerar cópia independente sem sessões, segredos ou vínculos |
| JRC-205 | Bots | Observação autenticada | Identidade e privacidade | — | IDENTIFICADO | Verificar descarte no histórico e eventos sem perder rastreabilidade técnica |
| JRC-206 | Bots | Observação autenticada | Dias de folga | — | IDENTIFICADO | Definir período, recorrência anual, fuso e destino em feriado |
| JRC-207 | Bots | Observação autenticada | Variáveis | — | IDENTIFICADO | Provar descarte, criptografia e escopo por execução ou bot |
| JRC-208 | Bots | Observação autenticada | Forks | — | IDENTIFICADO | Validar isolamento, divergência e retorno ao grafo |
| JRC-209 | Bots | Observação autenticada | Estado do bot | — | IDENTIFICADO | Distinguir estado operacional, versão e conectividade |
| JRC-210 | Bots | Editor | Biblioteca de referência | — | TESTADO | Filtrar 82 ou 60 referências por origem, nome, ID e categoria. Restringir criação ao catálogo nativo permitido. |
| JRC-211 | Bots | Editor | Escolha do Menu V2 | menu | TESTADO | Reabrir, simular e gravar o texto ou omitir a atribuição, sem acesso entre empresas |
| JRC-212 | Bots | Editor | Número oficial e Flow | — | TESTADO | Pesquisar por ID ou WABA e voltar ao Flow pelo ID público sem ativar |
| JRC-213 | Bots | Editor | Revisar caminhos | — | TESTADO | Localizar blocos fora do caminho, ligações inválidas e portas sem destino |
| JRC-214 | Bots | Editor | Perguntas em sequência | — | TESTADO | Inserir na saída next, salvar e reabrir. Simular respostas e expiração |
| JRC-215 | Bots | Editor | Atalhos de chatbot | — | TESTADO | Conferir as 142 linhas e restringir inserção a 12 atalhos de chatbot |
| JRC-216 | Bots | Editor | Prévia de WhatsApp Flow | whatsapp-flow | TESTADO | Conferir dados locais, remover seleção e reabrir rascunho sem envio |
| JRC-217 | Bots | Editor | Isolamento da conexão do Flow | whatsapp-flow | TESTADO | Recusar conexão revogada, alheia ou interna e publicação. Permitir simulação isolada com conta válida. |
| JRC-218 | Bots | Atendimento | Respostas no Playground | automations/simulation | TESTADO | Validar resposta, falha e expiração sem envio |
| JRC-219 | Bots | Atendimento | Caixas oficiais | meta-onboarding/service | TESTADO | Criar e reabrir três caixas sem número |
| JRC-220 | Bots | Atendimento | Vínculo do número | meta-onboarding/service | TESTADO | Isolar empresa, impedir reutilização e liberar após remoção |
| JRC-221 | Bots | Atendimento | Correlação de Flow | messaging/meta-flow-store | TESTADO | Validar tela, separar remetentes por empresa, reverter falha e consumir uma vez |
| JRC-222 | Bots | Atendimento | Atendimento personalizado | messaging/omnichannel | TESTADO | Isolar fila, agente, texto, recibo e finalização em dois canais |
| JRC-223 | Bots | Editor | API v2 no editor | http-effect | TESTADO | Método, cabeçalhos controlados e corpo JSON com valores de variáveis, sem repetição de escritas |
| JRC-224 | Bots | Editor | Inventário API v2 | service | TESTADO | Associar 30 POST e 3 GET por ID, sem transportar o conteúdo |
| JRC-225 | Bots | Editor | API e resumo por IA | engine | TESTADO | Encaminhar o corpo à IA e tratar timeout e resultado desconhecido |
| JRC-226 | Bots | Editor | Visão geral do Flow | service | TESTADO | Filtrar lista, contar bots com API, IA e formulário e acessar atalhos |
| JRC-227 | Bots | Editor | Revisão de caminhos de um mapa | review | TESTADO | Navegar pelas conexões, separar componentes sem alcance local e identificar ciclos |
| JRC-228 | Bots | Editor | Lotes visuais isolados | service | TESTADO | Reabrir 17 diagramas de cinco bots sem duplicação, com 445 nós, 396 ligações e leitura cruzada negada |
| JRC-229 | Bots | Editor | Ensaio independente de menu | service | TESTADO | Selecionar textos explicitamente e reabrir um ensaio independente sem importar destinos |
| JRC-230 | Bots | Editor | Respostas de menu em laboratório | menu | TESTADO | Exercitar 65 opções, erro repetido e expiração em 20 menus no motor local |
| JRC-231 | Bots | Editor | Pesquisa local de atendimento | menu | TESTADO | Preparar uma pesquisa de cinco notas e armazenar cada resposta no motor |
| JRC-232 | Bots | Editor | Adaptação manual de API v2 | review | TESTADO | Escolher GET, POST, PUT ou PATCH sem importar credencial, URL ou saída |
| JRC-233 | Bots | Editor | Plano de revisão por bot | review | TESTADO | Recusar plano incompleto, de outro bot, com propriedades extras ou API incompatível |
| JRC-234 | Bots | Editor | Importação de rotas e consultas | service | TESTADO | Persistir e reabrir 17 mapas adaptados e oito ensaios sem acesso cruzado entre organizações |
| JRC-235 | Bots | Editor | Configuração de API por plano | service | TESTADO | Reabrir a configuração sem URL ou credencial depois da seleção expressa em desktop e celular |
| JRC-236 | Bots | Editor | Seleção de campos da resposta | engine | TESTADO | Simular JSON válido, inválido, lista vazia e quatro saídas de falha ou incerteza sem rede |
| JRC-237 | Bots | Editor | Transformações de cadastro | engine | TESTADO | Formatar documento, normalizar telefone, selecionar primeiro registro e gerar protocolo do evento |
| JRC-238 | Bots | Editor | Modalidades de consulta | review | TESTADO | Preparar as seis ligações de modalidade com a API de mesma finalidade |
| JRC-239 | Bots | Editor | Rotas exatas e horários | engine | TESTADO | Testar duas cópias com seis respostas e alternativa, seis janelas no ensaio e associação das duas saídas de expediente |
| JRC-240 | Bots | Editor | Marcação de escolha | review | TESTADO | Gravar dez escolhas em variáveis distintas e percorrer uma saída de sucesso em cada caso |
| JRC-241 | Bots | Editor | Consultas por modalidade | review | TESTADO | Montar seis POST com opção numérica e OS somente na terceira modalidade |
| JRC-242 | Bots | Editor | Validação do corpo de consulta | engine | TESTADO | Validar tipos e combinações antes da credencial e do transporte |
| JRC-243 | Bots | Editor | Resumo de pedidos | engine | TESTADO | Tratar dois destinos, listas, recusa, vazio e até 40 itens sem expor campos adicionais |
| JRC-244 | Bots | Editor | Saídas do ensaio de pedidos | engine | TESTADO | Distinguir resposta válida, vazia, erro de negócio e corpo inválido nas três modalidades |
| JRC-245 | Bots | Editor | Perguntas em sequência | review | TESTADO | Converter 14 formulários em 19 entradas e preservar o destino ou a falta de saída |
| JRC-246 | Bots | Editor | Tentativas no formulário | engine | TESTADO | Validar CPF e e-mail com retomada e esgotamento na terceira falha |
| JRC-247 | Bots | Editor | Rascunho de formulário | service | TESTADO | Reabrir 14 ensaios isolados e negar leitura a outra empresa |
| JRC-248 | Bots | Editor | Ensaio de consulta a partir da coleta | engine | TESTADO | Validar captura, máscara ou telefone, tentativas e resposta nas quatro modalidades |
| JRC-249 | Bots | Editor | Filtro de contratos por diagrama | review | TESTADO | Filtrar APIs e scripts mantendo o escopo das adaptações |
| JRC-250 | Bots | Editor | Prévia de perguntas no Flow | service | TESTADO | Inspecionar perguntas e reabrir o ensaio em desktop e celular |
| JRC-251 | Bots | Editor | Enquadramento do editor | FlowCanvas | TESTADO | Enquadrar 150 blocos após redimensionar sem gravar coordenadas |
| JRC-252 | Bots | Editor | Configurações por assunto | BotDraftNavigation | TESTADO | Abrir a consulta API v2 pelo cartão do bot sem alterar o rascunho. Impedir navegação com identidade pendente |
| JRC-253 | Importação | Jornadas R05 | Saídas de menu antes de salvar | LigoReview | TESTADO | Escolher destinos em ordem inversa, impedir porta duplicada, desfazer e reabrir o rascunho. |
| JRC-254 | Bots | Jornadas R05 | Rascunhos R05 por empresa | Playground | TESTADO | Salvar revisão 2, rejeitar gravação obsoleta, reabrir três rascunhos e simular nove caminhos sem cruzar empresas. |
| JRC-255 | Importação | Jornadas R05 | Menus da Construtora | prepareMenuRoute | TESTADO | Exercitar 68 escolhas, 22 limites de tentativas e 22 expirações com rótulos sintéticos. |

## 16/12 · [Ensaio do Flow](ENSAIO-FLOW-1612.md)

- [x] Testar no simulador 35 regras de script, 6 contratos POST e 176 saídas da captura.
- [x] Conferir as 38 opções de menus individuais na interface de origem.
- [ ] Completar os grupos sem ligações antes de habilitar execução externa.

## 16/12 · [Prévia no servidor e motor nativo](EXECUCAO-GRUPOS.md)

TrialPanel usa grouped-preview com revisão e escopo de empresa. O motor suporta as três regras de script e o worker HTTP v2 valida o perfil de encaminhamento. Conferidas as 176 saídas. Pendem ligações ausentes na origem e homologação do atendimento externo.


### 16/12 · Atendimento humano e reservas

| Função | Evidência e estado |
|---|---|
| Entrada de atendimento imediato | Sequência e condição confirmadas. Gatilho de origem não localizado. Teste a partir da primeira pergunta |
| Presença do atendente | Dois painéis verificados. Desvio condicional em prévia, presença real pendente |
| Formulário | Três perguntas, validação e escape para pesquisa. Limites de formato e atendimento externo pendentes |
| Grupos de reserva | Dois inícios sem continuação confirmados. O editor alerta e o servidor não avança |

Não somar estas verificações a uma contagem de tipos inteiramente implementados. [Detalhes](EXECUCAO-GRUPOS.md).


## 16/12 · Painel do bot e scripts

[Mapa das nove abas, editor, contrato, evidência REA e pendências](PAINEL-SCRIPTS.md). Paridade parcial. O sexto POST depende da condição de horário após captura e a entrada de #78 permanece sem vínculo comprovado. Testes em BotConsole, ScriptDesk, DiagramStudio e grouped-flow.

### Revisão da biblioteca e da entrada do Flow

[Mapa do portal e limites dos atalhos](PAINEL-SCRIPTS.md). JRC-006 agora oferece uma adaptação local com menu 1 a 5. Nenhuma nova paridade integral ou homologação de NPS externo atribuída.
