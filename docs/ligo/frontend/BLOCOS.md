# Biblioteca de blocos e portas do Broker

Nomes e ordem das duas paletas conferidos na [sessão autenticada](LIGO_AUTENTICADA.md) de 14/12/2026. Foram inspecionados 17 painéis de chatbot. Restam 65 de chatbot e 60 de URA. O vínculo é candidato. Os rótulos, a permissão de criação e as portas abaixo vêm do contrato nativo JRC v1, com configuração vazia. Menus, esperas e outros blocos podem ganhar saídas ao configurar. A ausência de porta na amostra não prova que o bloco é terminal. O roteiro é uma proposta de teste e não uma afirmação sobre o fornecedor.

Após compilar os contratos, executar node docs/ligo/catalogo.mjs. Ver também a [matriz de implementação](../MATRIZ_FRONT_BACK.md).

## Chatbot · 82

| ID | Categoria | Bloco | Painel visto | Controle JRC e criação | Saídas da amostra JRC | Verificação pendente |
|---|---|---|---|---|---|---|
| JRC-001 | TEXTO E MENU | Texto | Sim | Enviar texto (disponível) | message → next | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-002 | TEXTO E MENU | Menu | Sim | Menu textual (disponível) | menu → sem saída na amostra | Conferir ordem, opção inválida, repetição e destino ausente |
| JRC-003 | TEXTO E MENU | Menu IA | Sim | IA: classificar (disponível) + Menu textual (disponível) | ai-classify → success, error · menu → sem saída na amostra | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-004 | TEXTO E MENU | Formulário | Sim | Capturar resposta (disponível) | input → next | Verificar tipo, valor inválido, escopo, repetição e expiração |
| JRC-005 | TEXTO E MENU | Carrossel | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-006 | TEXTO E MENU | Pesquisa | Sim | Menu textual (disponível) + Capturar resposta (disponível) | menu → sem saída na amostra · input → next | Conferir ordem, opção inválida, repetição e destino ausente |
| JRC-007 | TEXTO E MENU | Temporizador | Pendente | Aguardar (disponível) | delay → next | Conferir unidade, cancelamento e retomada única após reinício |
| JRC-008 | TEXTO E MENU | Card | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-009 | MÍDIA E ANEXO | Mídia dinâmica | Pendente | Enviar mídia (disponível) | media → success, error | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-010 | MÍDIA E ANEXO | Coleta | Pendente | Capturar resposta (disponível) | input → next | Verificar tipo, valor inválido, escopo, repetição e expiração |
| JRC-011 | MÍDIA E ANEXO | Imagem | Sim | Enviar mídia (disponível) | media → success, error | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-012 | MÍDIA E ANEXO | Vídeo | Sim | Enviar mídia (disponível) | media → success, error | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-013 | MÍDIA E ANEXO | Áudio | Pendente | Enviar mídia (disponível) | media → success, error | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-014 | MÍDIA E ANEXO | Documento | Pendente | Enviar mídia (disponível) | media → success, error | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-015 | INTELIGÊNCIA ARTIFICIAL | Execução de IA | Pendente | IA: gerar (disponível) | ai-generate → success, error | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-016 | INTELIGÊNCIA ARTIFICIAL | ChatGPT | Pendente | IA: gerar (disponível) | ai-generate → success, error | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-017 | INTELIGÊNCIA ARTIFICIAL | Arquivos | Pendente | Sem candidato | — | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-018 | INTELIGÊNCIA ARTIFICIAL | Assistente | Pendente | Agente de IA (criação bloqueada) | ai-agent → success, error | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-019 | CANAIS | SMS | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-020 | CANAIS | E-mail | Sim | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-021 | CANAIS | Humano | Sim | Atendimento humano (disponível) | handoff → sem saída na amostra | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-022 | CANAIS | Identificador Webchat | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-023 | CANAIS | WebView | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-024 | CANAIS | WhatsApp Flow | Pendente | WhatsApp Flow (somente prévia, execução bloqueada) | whatsapp-flow → completed, timeout, error | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-025 | CANAIS | Transferência externa | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-026 | CANAIS | Identificador WhatsApp | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-027 | PROGRAMAÇÃO | API | Pendente | Consulta HTTPS (disponível) | http → success, client_error, server_error, timeout, unknown | Revisar entradas, respostas, tempo limite e tratamento de erro sem executar a origem |
| JRC-028 | PROGRAMAÇÃO | API v2 | Sim | Consulta HTTPS (disponível) | http → success, client_error, server_error, timeout, unknown | Revisar entradas, respostas, tempo limite e tratamento de erro sem executar a origem |
| JRC-029 | PROGRAMAÇÃO | Script | Sim | JavaScript isolado (criação bloqueada) | code → success, error | Revisar entradas, respostas, tempo limite e tratamento de erro sem executar a origem |
| JRC-030 | PROGRAMAÇÃO | Mensagem Customizada | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-031 | ORGANIZAÇÃO | Direcionador | Sim | Sem candidato | — | Conferir ordem, opção inválida, repetição e destino ausente |
| JRC-032 | ORGANIZAÇÃO | Transfer de bot | Sim | Subflow versionado (disponível) | subflow → next | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-033 | ORGANIZAÇÃO | Grupo | Sim | Subflow versionado (disponível) | subflow → next | Distinguir ID local, versão do filho, retorno e ciclo |
| JRC-034 | ORGANIZAÇÃO | Condicional | Sim | Condição (disponível) + Decidir por vários valores (disponível) | condition → yes, no · switch → default | Comparar tipos, acentos, variável ausente, precedência e escape |
| JRC-035 | ORGANIZAÇÃO | Anotação | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-036 | VTEX | Adicionar ao carrinho | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-037 | VTEX | Remover item do carrinho | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-038 | VTEX | Listar categorias | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-039 | VTEX | Atualizar carrinho | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-040 | VTEX | Buscar produtos do carrinho | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-041 | VTEX | Listar catálogo | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-042 | VTEX | Checkout | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-043 | VTEX | Buscar produto | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-044 | ZENDESK | Novo ticket | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-045 | ZENDESK | Listar tickets | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-046 | ZENDESK | Checar ticket | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-047 | ZENDESK | Listar comentários | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-048 | ZENDESK | Inserir comentários | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-049 | ZENDESK | Anexar arquivo | Pendente | Sem candidato | — | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-050 | ZENDESK | Finalizar ticket | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-051 | JIRA | Criar novo ticket | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-052 | JIRA | Listar projetos | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-053 | JIRA | Tipos de tickets | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-054 | JIRA | Listar status de ticket | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-055 | JIRA | Listar tickets | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-056 | JIRA | Checar ticket | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-057 | JIRA | Listar prioridades | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-058 | JIRA | Listar comentários | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-059 | JIRA | Inserir comentário | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-060 | JIRA | Anexar arquivo | Pendente | Sem candidato | — | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-061 | JIRA | Finalizar ticket | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-062 | RD STATION | Preparar dados do lead | Sim | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-063 | RD STATION | Criador de lead | Sim | CRM: lead, tarefa ou reunião (disponível) | domain → success, error | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-064 | GLPI | Criar ticket | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-065 | GLPI | Listar tickets | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-066 | GLPI | Checar ticket | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-067 | GLPI | Listar comentários | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-068 | GLPI | Inserir comentários | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-069 | GLPI | Anexar arquivo | Pendente | Sem candidato | — | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-070 | GLPI | Listar grupos | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-071 | GLPI | Finalizar ticket | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-072 | TOPDESK | Criar ticket | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-073 | TOPDESK | Checar ticket | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-074 | TOPDESK | Listar tickets | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-075 | TOPDESK | Listar categorias | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-076 | TOPDESK | Listar grupos de operadores | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-077 | TOPDESK | Inserir pedido | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-078 | TOPDESK | Inserir anexo | Pendente | Sem candidato | — | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-079 | TOPDESK | Listar interações do ticket | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-080 | TOPDESK | Listar anexos | Pendente | Sem candidato | — | Usar mídia sintética, verificar tamanho, tipo e indisponibilidade |
| JRC-081 | TOPDESK | Atualizar status | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-082 | TOPDESK | Validação solicitante | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |

## URA · 60

| ID | Categoria | Bloco | Painel visto | Controle JRC e criação | Saídas da amostra JRC | Verificação pendente |
|---|---|---|---|---|---|---|
| JRC-083 | FUNÇÃO | Áudio | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-084 | FUNÇÃO | Áudio TTS | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-085 | FUNÇÃO | Atribuição de variável | Pendente | Sem candidato | — | Verificar tipo, valor inválido, escopo, repetição e expiração |
| JRC-086 | FUNÇÃO | Condicional | Pendente | Sem candidato | — | Comparar tipos, acentos, variável ausente, precedência e escape |
| JRC-087 | FUNÇÃO | Condicional variável | Pendente | Sem candidato | — | Comparar tipos, acentos, variável ausente, precedência e escape |
| JRC-088 | FUNÇÃO | Condicional de tempo | Pendente | Sem candidato | — | Comparar tipos, acentos, variável ausente, precedência e escape |
| JRC-089 | FUNÇÃO | Direcionador | Pendente | Sem candidato | — | Conferir ordem, opção inválida, repetição e destino ausente |
| JRC-090 | FUNÇÃO | Desligar chamada | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-091 | FUNÇÃO | Grupo | Pendente | Sem candidato | — | Distinguir ID local, versão do filho, retorno e ciclo |
| JRC-092 | FUNÇÃO | Log | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-093 | FUNÇÃO | Anotação | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-094 | FUNÇÃO | Realizar Chamada | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-095 | FUNÇÃO | Manipulação de lista | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-096 | FUNÇÃO | Alterar centro de custo | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-097 | FUNÇÃO | Sleep | Pendente | Sem candidato | — | Conferir unidade, cancelamento e retomada única após reinício |
| JRC-098 | FUNÇÃO | Ativar Redial Customizado | Pendente | Sem candidato | — | Conferir unidade, cancelamento e retomada única após reinício |
| JRC-099 | FUNÇÃO | Buscar Redial Customizado | Pendente | Sem candidato | — | Conferir unidade, cancelamento e retomada única após reinício |
| JRC-100 | INTEGRAÇÃO | API | Pendente | Sem candidato | — | Revisar entradas, respostas, tempo limite e tratamento de erro sem executar a origem |
| JRC-101 | INTEGRAÇÃO | Webhook - final atendimento | Pendente | Sem candidato | — | Revisar entradas, respostas, tempo limite e tratamento de erro sem executar a origem |
| JRC-102 | INTEGRAÇÃO | SMS | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-103 | INTEGRAÇÃO | WhatsApp HSM | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-104 | INTEGRAÇÃO | Callback WhatsApp HSM – abandono do atendimento | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-105 | INTEGRAÇÃO | ChatGPT | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-106 | INTEGRAÇÃO | Voz para Digital Omni - HSM | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-107 | INTEGRAÇÃO | Voz para Digital Omni - SMS | Pendente | Sem candidato | — | Testar interpolação, limites, caracteres especiais e canal incompatível |
| JRC-108 | INTEGRAÇÃO | Gemini | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-109 | RECONHECIMENTO DE DTMF | Menu - Áudio | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-110 | RECONHECIMENTO DE DTMF | Menu - TTS | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-111 | RECONHECIMENTO DE DTMF | Captura váriavel - Áudio | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-112 | RECONHECIMENTO DE DTMF | Captura váriavel - TTS | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-113 | RECONHECIMENTO DE VOZ | Transcrição de voz - Áudio | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-114 | RECONHECIMENTO DE VOZ | Transcrição de voz - TTS | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-115 | COGNITIVO DE VOZ | Cognitivo Bedrock - Áudio | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-116 | COGNITIVO DE VOZ | Cognitivo Bedrock - TTS | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-117 | COGNITIVO DE VOZ | Cognitivo ChatGPT - Áudio | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-118 | COGNITIVO DE VOZ | Cognitivo ChatGPT - TTS | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-119 | COGNITIVO DE VOZ | Cognitivo Nama | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-120 | COGNITIVO DE VOZ | Cognitivo Lira | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-121 | COGNITIVO DE VOZ | Cognitivo Gemini - Áudio | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-122 | COGNITIVO DE VOZ | Cognitivo Gemini - TTS | Pendente | Sem candidato | — | Comparar formato, duração, silêncio, idioma e entrada inválida |
| JRC-123 | AGENTE DE IA | Agente de IA | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-124 | AGENTE DE IA | Retorno agente de IA | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-125 | AGENTE DE IA | Resumo da conversação | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-126 | AGENTE DE IA PRO | Agente de IA Pro | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-127 | AGENTE DE IA PRO | Retorno agente de IA | Pendente | Sem candidato | — | Usar provedor simulado, testar resposta vazia, limite e indisponibilidade |
| JRC-128 | AGENTE DE IA PRO | Resumo da conversação | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-129 | TRANSFERÊNCIA | Derivar para fila | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-130 | TRANSFERÊNCIA | Derivar fila DS | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-131 | TRANSFERÊNCIA | Dados Fila DS | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-132 | TRANSFERÊNCIA | Derivar Serviço Omni | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-133 | TRANSFERÊNCIA | Dados Serviço Omni | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-134 | TRANSFERÊNCIA | Transfer. Chamada | Pendente | Sem candidato | — | Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real |
| JRC-135 | TRANSFERÊNCIA | Transf. entre URA's | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-136 | TRANSFERÊNCIA | Transf. SIP REFER. | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-137 | TOPDESK | Consultar chamado | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-138 | TOPDESK | Criar chamado | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
| JRC-139 | TOPDESK | Grupo de operadores | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-140 | TOPDESK | Validação solicitante | Pendente | Sem candidato | — | Registrar propriedades, validação, cancelamento e estado após reabertura |
| JRC-141 | ZENDESK | Consultar ticket | Pendente | Sem candidato | — | Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos |
| JRC-142 | ZENDESK | Criar ticket | Pendente | Sem candidato | — | Simular repetição, resultado incerto e falha sem duplicar o efeito |
