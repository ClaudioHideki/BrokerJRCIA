# Ligo no Broker JRC · 14/12/2026

## Uso desta entrega

Na console web, com permissão para criar automações, abra /automations/new e escolha **Revisar mapa da Ligo (R2)**. Selecione o mapa.json de um único bot da captura R2, escolha o diagrama e revise a prévia local. A seleção de textos é opcional. Verifique cada texto antes de confirmar. O filtro de padrões é limitado e não garante anonimização. O arquivo original permanece no navegador. Apenas o grafo escolhido e o nome seguem pelo fluxo normal de criação de rascunho. Cada diagrama é independente.

Em Próximos passos, confira a numeração das opções e associe cada ligação ao destino correto. Substitua blocos pendentes manualmente. Remover referência apaga a ligação sem apagar o bloco. Não há publicação, ativação, chamada externa ou vínculo com caixa nesta entrega. Reabrir o arquivo e salvar novamente pode gerar outro rascunho. O mecanismo de idempotência da criação protege a repetição imediata na mesma tela, sem deduplicar revisões entre sessões.

## Evidências e limites

A captura da paleta da Ligo registrou 82 entradas de chatbot em 12 categorias e 60 de URA em 10 categorias. Os nomes são os exibidos no editor, inclusive repetições entre grupos. Um candidato indica um contrato encontrado em packages/contracts/src/automation-node-definitions.ts. A equivalência funcional exige testes. O bloco code consta no contrato, mas está indisponível para criação. A coluna de telefonia fica em levantamento, sem integração Sytel.

No ambiente parcial de teste, 35 diagramas preservaram 524 nós e 516 ligações. Com textos habilitados, 35 inícios, 93 mensagens e 40 menus foram convertidos. Os outros 356 nós exigem revisão. Os 35 grafos geraram diagnósticos impeditivos em validateAutomationGraph. A contagem não confirma equivalência de mensagens, pois a captura pode abreviar textos. Validar os fluxos antes de publicar.

Testes locais com Vitest e contratos da base 02981859, mais conferência dos mapas privados fora do Git. Pendentes a suíte completa, a gravação no PostgreSQL de teste e a abertura do editor integrado. Para repetir os testes sintéticos, execute npm test -- apps/web/src/automations/ligo.test.ts apps/web/src/automations/LigoReview.test.tsx.

## Próximas entregas

1. Testar salvar e reabrir com isolamento de empresas. Persistir a origem e a revisão com deduplicação entre sessões. Conectar grupos a subfluxos versionados.
2. Mapear a ordem de menus e as saídas padrão. Resolver sete destinos entre 65 comparações. Reimplementar 124 scripts por operações permitidas e revisar os 33 blocos de API, com segredos por referência e testes simulados. Adiar integrações Sytel.
3. Conferir 41 regras globais, interrupções, tags, expediente e temporizadores persistentes, com recuperação após reinício. Validar mídias, IA, canais e conectores por cenário.
4. Comparar criação por modelo e por ID, clonagem, versões, personalização do editor e consulta de sessões. A documentação de sessão distingue Webchat, WhatsApp, Messenger, Instagram, Custom, RCS e Google Chat. Para Custom há recebimento de mensagens, status e retorno opcional de encerramento.
5. Validar relatórios por bot, empresa e URA. A tela de bot inclui status em tempo real, histórico, erros, log do criador, central e modelos. O dashboard oferece 25 indicadores entre mensagens, conversas, tempos e tags. Empresa tem dados, mensagens, conversas, consumo e auditoria. URA inclui chamadas, agente de IA, erros, log do criador, template e central.
6. Testar com dados sintéticos e só então comparar jornadas com a Ligo. A presença de um menu não confirma contratação, ativação ou uso.

## Matriz da paleta

| Editor | Categoria | Bloco | Candidato no Broker | Verificação |
|---|---|---|---|---|
| Chatbot | TEXTO E MENU | Texto | message | Comparar comportamento |
| Chatbot | TEXTO E MENU | Menu | menu | Comparar comportamento |
| Chatbot | TEXTO E MENU | Menu IA | ai-classify + menu | Comparar comportamento |
| Chatbot | TEXTO E MENU | Formulário | input | Comparar comportamento |
| Chatbot | TEXTO E MENU | Carrossel | — | Sem correspondência direta |
| Chatbot | TEXTO E MENU | Pesquisa | menu + input | Comparar comportamento |
| Chatbot | TEXTO E MENU | Temporizador | delay | Comparar comportamento |
| Chatbot | TEXTO E MENU | Card | — | Sem correspondência direta |
| Chatbot | MÍDIA E ANEXO | Mídia dinâmica | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Coleta | input | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Imagem | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Vídeo | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Áudio | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Documento | media | Comparar comportamento |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | Execução de IA | ai-generate | Comparar comportamento |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | ChatGPT | ai-generate | Comparar comportamento |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | Arquivos | — | Sem correspondência direta |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | Assistente | ai-agent | Comparar comportamento |
| Chatbot | CANAIS | SMS | — | Sem correspondência direta |
| Chatbot | CANAIS | E-mail | — | Sem correspondência direta |
| Chatbot | CANAIS | Humano | handoff | Comparar comportamento |
| Chatbot | CANAIS | Identificador Webchat | — | Sem correspondência direta |
| Chatbot | CANAIS | WebView | — | Sem correspondência direta |
| Chatbot | CANAIS | WhatsApp Flow | — | Sem correspondência direta |
| Chatbot | CANAIS | Transferência externa | — | Sem correspondência direta |
| Chatbot | CANAIS | Identificador WhatsApp | — | Sem correspondência direta |
| Chatbot | PROGRAMAÇÃO | API | http | Comparar comportamento |
| Chatbot | PROGRAMAÇÃO | API v2 | http | Comparar comportamento |
| Chatbot | PROGRAMAÇÃO | Script | code | Criação indisponível |
| Chatbot | PROGRAMAÇÃO | Mensagem Customizada | — | Sem correspondência direta |
| Chatbot | ORGANIZAÇÃO | Direcionador | — | Sem correspondência direta |
| Chatbot | ORGANIZAÇÃO | Transfer de bot | subflow | Comparar comportamento |
| Chatbot | ORGANIZAÇÃO | Grupo | subflow | Comparar comportamento |
| Chatbot | ORGANIZAÇÃO | Condicional | condition + switch | Comparar comportamento |
| Chatbot | ORGANIZAÇÃO | Anotação | — | Sem correspondência direta |
| Chatbot | VTEX | Adicionar ao carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Remover item do carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Listar categorias | — | Sem correspondência direta |
| Chatbot | VTEX | Atualizar carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Buscar produtos do carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Listar catálogo | — | Sem correspondência direta |
| Chatbot | VTEX | Checkout | — | Sem correspondência direta |
| Chatbot | VTEX | Buscar produto | — | Sem correspondência direta |
| Chatbot | ZENDESK | Novo ticket | — | Sem correspondência direta |
| Chatbot | ZENDESK | Listar tickets | — | Sem correspondência direta |
| Chatbot | ZENDESK | Checar ticket | — | Sem correspondência direta |
| Chatbot | ZENDESK | Listar comentários | — | Sem correspondência direta |
| Chatbot | ZENDESK | Inserir comentários | — | Sem correspondência direta |
| Chatbot | ZENDESK | Anexar arquivo | — | Sem correspondência direta |
| Chatbot | ZENDESK | Finalizar ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Criar novo ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Listar projetos | — | Sem correspondência direta |
| Chatbot | JIRA | Tipos de tickets | — | Sem correspondência direta |
| Chatbot | JIRA | Listar status de ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Listar tickets | — | Sem correspondência direta |
| Chatbot | JIRA | Checar ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Listar prioridades | — | Sem correspondência direta |
| Chatbot | JIRA | Listar comentários | — | Sem correspondência direta |
| Chatbot | JIRA | Inserir comentário | — | Sem correspondência direta |
| Chatbot | JIRA | Anexar arquivo | — | Sem correspondência direta |
| Chatbot | JIRA | Finalizar ticket | — | Sem correspondência direta |
| Chatbot | RD STATION | Preparar dados do lead | — | Sem correspondência direta |
| Chatbot | RD STATION | Criador de lead | domain | Comparar comportamento |
| Chatbot | GLPI | Criar ticket | — | Sem correspondência direta |
| Chatbot | GLPI | Listar tickets | — | Sem correspondência direta |
| Chatbot | GLPI | Checar ticket | — | Sem correspondência direta |
| Chatbot | GLPI | Listar comentários | — | Sem correspondência direta |
| Chatbot | GLPI | Inserir comentários | — | Sem correspondência direta |
| Chatbot | GLPI | Anexar arquivo | — | Sem correspondência direta |
| Chatbot | GLPI | Listar grupos | — | Sem correspondência direta |
| Chatbot | GLPI | Finalizar ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Criar ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Checar ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar tickets | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar categorias | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar grupos de operadores | — | Sem correspondência direta |
| Chatbot | TOPDESK | Inserir pedido | — | Sem correspondência direta |
| Chatbot | TOPDESK | Inserir anexo | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar interações do ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar anexos | — | Sem correspondência direta |
| Chatbot | TOPDESK | Atualizar status | — | Sem correspondência direta |
| Chatbot | TOPDESK | Validação solicitante | — | Sem correspondência direta |
| URA | FUNÇÃO | Áudio | — | Validar telefonia |
| URA | FUNÇÃO | Áudio TTS | — | Validar telefonia |
| URA | FUNÇÃO | Atribuição de variável | — | Validar telefonia |
| URA | FUNÇÃO | Condicional | — | Validar telefonia |
| URA | FUNÇÃO | Condicional variável | — | Validar telefonia |
| URA | FUNÇÃO | Condicional de tempo | — | Validar telefonia |
| URA | FUNÇÃO | Direcionador | — | Validar telefonia |
| URA | FUNÇÃO | Desligar chamada | — | Validar telefonia |
| URA | FUNÇÃO | Grupo | — | Validar telefonia |
| URA | FUNÇÃO | Log | — | Validar telefonia |
| URA | FUNÇÃO | Anotação | — | Validar telefonia |
| URA | FUNÇÃO | Realizar Chamada | — | Validar telefonia |
| URA | FUNÇÃO | Manipulação de lista | — | Validar telefonia |
| URA | FUNÇÃO | Alterar centro de custo | — | Validar telefonia |
| URA | FUNÇÃO | Sleep | — | Validar telefonia |
| URA | FUNÇÃO | Ativar Redial Customizado | — | Validar telefonia |
| URA | FUNÇÃO | Buscar Redial Customizado | — | Validar telefonia |
| URA | INTEGRAÇÃO | API | — | Validar telefonia |
| URA | INTEGRAÇÃO | Webhook - final atendimento | — | Validar telefonia |
| URA | INTEGRAÇÃO | SMS | — | Validar telefonia |
| URA | INTEGRAÇÃO | WhatsApp HSM | — | Validar telefonia |
| URA | INTEGRAÇÃO | Callback WhatsApp HSM – abandono do atendimento | — | Validar telefonia |
| URA | INTEGRAÇÃO | ChatGPT | — | Validar telefonia |
| URA | INTEGRAÇÃO | Voz para Digital Omni - HSM | — | Validar telefonia |
| URA | INTEGRAÇÃO | Voz para Digital Omni - SMS | — | Validar telefonia |
| URA | INTEGRAÇÃO | Gemini | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Menu - Áudio | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Menu - TTS | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Captura váriavel - Áudio | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Captura váriavel - TTS | — | Validar telefonia |
| URA | RECONHECIMENTO DE VOZ | Transcrição de voz - Áudio | — | Validar telefonia |
| URA | RECONHECIMENTO DE VOZ | Transcrição de voz - TTS | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Bedrock - Áudio | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Bedrock - TTS | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo ChatGPT - Áudio | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo ChatGPT - TTS | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Nama | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Lira | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Gemini - Áudio | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Gemini - TTS | — | Validar telefonia |
| URA | AGENTE DE IA | Agente de IA | — | Validar telefonia |
| URA | AGENTE DE IA | Retorno agente de IA | — | Validar telefonia |
| URA | AGENTE DE IA | Resumo da conversação | — | Validar telefonia |
| URA | AGENTE DE IA PRO | Agente de IA Pro | — | Validar telefonia |
| URA | AGENTE DE IA PRO | Retorno agente de IA | — | Validar telefonia |
| URA | AGENTE DE IA PRO | Resumo da conversação | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Derivar para fila | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Derivar fila DS | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Dados Fila DS | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Derivar Serviço Omni | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Dados Serviço Omni | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Transfer. Chamada | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Transf. entre URA's | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Transf. SIP REFER. | — | Validar telefonia |
| URA | TOPDESK | Consultar chamado | — | Validar telefonia |
| URA | TOPDESK | Criar chamado | — | Validar telefonia |
| URA | TOPDESK | Grupo de operadores | — | Validar telefonia |
| URA | TOPDESK | Validação solicitante | — | Validar telefonia |
| URA | ZENDESK | Consultar ticket | — | Validar telefonia |
| URA | ZENDESK | Criar ticket | — | Validar telefonia |
