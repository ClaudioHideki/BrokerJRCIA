# URA no Flow · mapa das 60 opções de voz

A [matriz de aceite](flow-142-aceite.csv) descreve os resultados esperados para cada operação. Este mapa mostra o que se pode conferir na **prévia local** do editor e o que ainda depende de implementação ou ensaio autorizado. Os 60 blocos conservam o formato de rascunho `VoiceDraft`, com `trial.op` igual a `blocked`. A prévia funciona sem discagem, microfone, reprodução de mídia, consulta a provedores ou envio de mensagens.

## Como conferir um trecho

1. Na biblioteca **URA**, procure o código e configure o bloco com dados fictícios. Conecte cada saída a um destino único. Para observar o caminho, dê nomes distintos aos blocos finais.
2. Selecione **Testar este trecho da URA** no primeiro bloco. Para testar uma condição, comece na atribuição ou captura que fornece seu valor. Cada nova simulação inicia sem variáveis, agenda ou recibos anteriores.
3. Escolha a resposta do cenário ou digite a amostra solicitada. Confira **Percurso** e o tempo virtual. **Simular desligamento** encerra a prévia. Os dados do ensaio são descartados ao usar **Reiniciar simulação**, fechar o painel ou editar o mapa.
4. Confira o resultado com um bloco de condição se necessário. **Salvar resultado em** indica uma variável da sessão. As respostas digitadas no simulador ficam fora do rascunho. Use nomes de referência e dados sintéticos também nos rótulos, pois o percurso mostra o nome de cada etapa.

Os campos em **negrito** precisam de preenchimento para iniciar a ação principal. Um campo opcional ainda pode ter regras de formato. As amostras de resposta são informadas durante o teste e têm limite de 500 caracteres. Os campos do rascunho seguem os [validadores do editor](../../apps/web/src/automations/voice-draft-fields.ts).

As saídas usam os nomes do painel. **Continuar** corresponde a `next`, **Sucesso** a `success`, **Erro** a `error` e **Tempo limite** a `timeout`. A decisão usa `yes` e `no`, o horário usa `open` e `closed`, e cada tecla usa `dtmf-<id>`. A prévia para se a saída não tiver destino, se tiver mais de um ou se o percurso chegar a 60 passos. Avisos de preenchimento, nova tentativa e encerramento local não são saídas do grafo.

Nas escritas simuladas, **Prazo esgotado antes do envio** permite seguir por **Tempo limite**. **Sem confirmação após o envio** interrompe o trecho para revisão. Uma repetição bloqueada também interrompe o percurso. Essas proteções só valem na sessão aberta. Não há comprovação de entrega, permissão, assinatura, isolamento entre empresas ou tratamento de concorrência no servidor.

## Funções

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-083 · Áudio | **Nome do áudio** | Continuar, Erro | Mostra o nome da gravação. Escolha entre prosseguir sem áudio e simular falha. | Localizar o arquivo, reproduzir e interromper ao desligar. |
| JRC-084 · Áudio TTS | **Texto falado**, Voz, Idioma, Orientação alternativa | Continuar, Erro | Mostra texto, voz, idioma e orientação alternativa. A falha segue por Erro. | Gerar a fala e reproduzir a alternativa sem silêncio. |
| JRC-085 · Atribuição de variável | **Salvar resultado em**, **Valor** | Continuar | Atribui texto, número, booleano, nulo, lista simples de até 64 itens ou valor de outra variável. | Confirmar isolamento entre ligações simultâneas. |
| JRC-086 · Condicional | **Variável de entrada**, **Comparar**, **Valor** | Sim, Não | Compara com um valor. Ausência ou nulo segue por Não. Aspas preservam texto numérico. | Validar os formatos recebidos na chamada. |
| JRC-087 · Condicional variável | **Variável de entrada**, **Comparar**, **Outra variável** | Sim, Não | Compara variáveis sem conversão de tipo. Maior e Menor exigem números. Nulo segue por Não. | Conferir tipos e valores ausentes entregues pelo provedor. |
| JRC-088 · Condicional de tempo | **Fuso horário**, **Dias da semana**, **Hora inicial**, **Hora final** | Dentro do horário, Fora do horário | Converte uma data UTC de teste ao fuso escolhido. Inclui o início e exclui o fim. Aceita turno noturno e fechamento manual. | Integrar o calendário e as exceções da empresa. |
| JRC-089 · Direcionador | Descrição | Continuar | Segue o destino conectado. A descrição é informativa. O limite do percurso interrompe ciclos. | Verificar ciclos e sobreposição de locuções no atendimento. |
| JRC-090 · Desligar chamada | Motivo de encerramento | Sem saída | Exibe o motivo, quando informado, e encerra o trecho. | Confirmar desligamento e cancelamento de ações pendentes. |
| JRC-091 · Grupo | **Grupo de destino**, Variáveis de entrada, Salvar resultado em | Sucesso, Erro, Tempo limite | Confere nomes de entrada separados por vírgulas. Conserva a sessão de origem e aceita um retorno digitado. | Executar a sub-URA e verificar o conjunto de variáveis efetivamente repassado. |
| JRC-092 · Log | Descrição, Valor | Continuar | Acrescenta a etapa e a duração virtual ao percurso. Descrição e valor não são enviados a um log. | Validar correlação da ligação e proteção de dados nos registros. |
| JRC-093 · Anotação | Descrição | Sem saída | Guarda a descrição no desenho. A revisão termina sem locução ou continuação. | Conferir que a anotação não interfere na execução do fluxo. |
| JRC-094 · Realizar Chamada | **Linha de origem**, **Destino ou variável**, Tempo em segundos, Salvar resultado em | Sucesso, Erro, Tempo limite | Simula permissão e reserva o destino para IA ou atendente uma vez. Sem resposta usa o prazo virtual. Sem confirmação interrompe o teste. | Verificar consentimento, disputa simultânea, discagem única e recibo. |
| JRC-095 · Manipulação de lista | **Entrada**, **Operação na lista**, Valor, Salvar resultado em | Sucesso, Erro, Tempo limite | Adiciona, conta, busca ou remove em lista de até 64 itens. Valor é obrigatório, exceto para Contar. A primeira posição é 1. O prazo simulado antecede a operação. | Conferir isolamento da lista entre sessões. |
| JRC-096 · Alterar centro de custo | **Centro de custo** | Continuar, Erro | Aplica o centro à sessão se autorizado no cenário. Centro de outra empresa segue por Erro. | Validar vínculo da empresa e registro no provedor. |
| JRC-097 · Sleep | **Tempo em segundos** | Continuar | Avança o relógio virtual no clique. O desligamento encerra a espera. | Testar agendamento persistente, consumo de recursos e cancelamento. |
| JRC-098 · Ativar Redial Customizado | **Fila**, Identificador ou variável, **Tentativas**, **Tempo em segundos** | Sucesso, Erro, Tempo limite | Registra por fila e referência. Agendada ou concluída na primeira tentativa segue por Sucesso. Revogada segue por Erro e esgotada por Tempo limite. | Executar a agenda, interromper tentativas e revalidar consentimento. |
| JRC-099 · Buscar Redial Customizado | **Fila**, Identificador ou variável, Salvar resultado em | Sucesso, Erro, Tempo limite | Lê a agenda desta sessão pela mesma fila e referência. Distingue agendada, concluída, cancelada e esgotada. Ausência segue por Erro. | Consultar a agenda externa sem criar outra rediscagem. |

## Integrações

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-100 · API | **Nome da integração**, **Método**, **Caminho relativo**, Dados da operação, Campo da resposta JSON, Salvar resultado em, Mensagem de espera, Tempo em segundos | Sucesso, Erro, Tempo limite | Exibe a espera e mapeia um valor simples de JSON, direto ou por caminho. GET admite prazo. POST, PUT e PATCH distinguem prazo de confirmação incerta. Descarta resposta tardia. | Testar HTTPS, autenticação, prazo e cancelamento com o serviço. |
| JRC-101 · Webhook - final atendimento | **Nome da integração**, **Caminho relativo**, Dados da operação, Tempo em segundos | Sucesso, Erro, Tempo limite | Simula conclusão ou abandono autenticado, valida variáveis e rejeita assinatura inválida. Aceita um evento por sessão. | Correlacionar causa, autenticar a entrega e tratar notificações simultâneas. |
| JRC-102 · SMS | **Nome da integração**, **Destino ou variável**, **Mensagem**, Salvar resultado em | Sucesso, Erro, Tempo limite | Aceite autorizado devolve verdadeiro. Permissão negada ou falha segue por Erro. | Conferir destinatário, consentimento, envio de SMS e recusa. |
| JRC-103 · WhatsApp HSM | **Nome da integração**, **Destino ou variável**, **Modelo de mensagem**, **Idioma**, Dados da operação, Salvar resultado em | Sucesso, Erro, Tempo limite | Simula modelo autorizado, pausa e idioma divergente. Referências ausentes nos dados impedem o aceite. | Consultar modelo aprovado, idioma e variáveis obrigatórias no provedor. |
| JRC-104 · Callback WhatsApp HSM – abandono do atendimento | **Nome da integração**, **Modelo de mensagem**, **Idioma**, Dados da operação, Salvar resultado em | Sucesso, Erro, Tempo limite | Simula um abandono elegível. Já atendido ou conclusão via webhook bloqueiam o abandono posterior, inclusive se o desenho voltar ao bloco. | Confirmar elegibilidade e evitar duplicidade entre notificações reais. |
| JRC-105 · ChatGPT | **Nome da integração**, **Modelo**, **Instruções**, **Entrada**, Salvar resultado em, Tempo em segundos | Sucesso, Erro, Tempo limite | Usa a resposta textual digitada. Simula falha, tempo esgotado e descarte após desligamento. | Conferir interpretação, contexto e prazo do modelo. |
| JRC-106 · Voz para Digital Omni - HSM | **Nome da integração**, **Fila**, **Modelo de mensagem**, **Idioma**, Dados da operação, Salvar resultado em | Sucesso, Erro, Tempo limite | Simula o HSM e exige uma referência de conversa para confirmar vínculo com a fila. Pode recusar idioma, modelo, permissão ou vínculo. | Correlacionar o modelo entregue, a conversa e a fila no Omni. |
| JRC-107 · Voz para Digital Omni - SMS | **Nome da integração**, **Fila**, **Mensagem**, Salvar resultado em | Sucesso, Erro, Tempo limite | Exige referência da conversa fictícia e permite simular falta de permissão ou de vínculo. | Confirmar SMS, vínculo da fila e conteúdo permitido. |
| JRC-108 · Gemini | **Nome da integração**, **Modelo**, **Instruções**, **Entrada**, Salvar resultado em, Tempo em segundos | Sucesso, Erro, Tempo limite | Extrai texto não vazio do campo JSON `resposta`. Formato inválido e indisponibilidade seguem por Erro. | Validar o contrato do modelo e a alternativa de atendimento. |

## Reconhecimento de DTMF

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-109 · Menu - Áudio | **Nome do áudio**, Tempo em segundos, Tentativas, Salvar resultado em, **Tecla** e Descrição por opção | Uma por tecla, Erro, Tempo limite | O teclado escolhe uma saída estável e guarda a tecla como texto. Entrada inválida consome tentativa. Silêncio usa o prazo virtual. | Confirmar detecção DTMF durante o áudio e interrupção da gravação. |
| JRC-110 · Menu - TTS | **Texto falado**, Voz, Idioma, Tempo em segundos, Tentativas, Salvar resultado em, **Tecla** e Descrição por opção | Uma por tecla, Erro, Tempo limite | Mostra a locução e aceita uma tecla por etapa. Teclas repetidas ou menus vazios impedem o teste. | Confirmar a voz sintetizada e o cancelamento ao digitar. |
| JRC-111 · Captura váriavel - Áudio | **Nome do áudio**, **Quantidade de dígitos**, Tecla de término, Tempo em segundos, Tentativas, Salvar resultado em | Sucesso, Erro, Tempo limite | Coleta de 1 a 64 dígitos como texto e preserva zeros. Mostra só a contagem. Silêncio descarta entrada parcial e resultado anterior. | Conferir captura durante a gravação e proteção de dígitos nos diagnósticos. |
| JRC-112 · Captura váriavel - TTS | **Texto falado**, Voz, Idioma, **Quantidade de dígitos**, Tecla de término, Tempo em segundos, Tentativas, Salvar resultado em | Sucesso, Erro, Tempo limite | Conclui ao atingir a quantidade ou usar a tecla de término depois de um dígito. Entrada inválida e silêncio têm saídas distintas. | Verificar síntese, tempo de coleta e tecla de término na ligação. |

## Reconhecimento de voz

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-113 · Transcrição de voz - Áudio | **Nome do áudio**, **Idioma**, Tempo em segundos, Tentativas, Salvar resultado em | Sucesso, Erro, Tempo limite | Aceita a fala digitada. Ruído ou silêncio permitem nova tentativa, duas por padrão. Ao esgotar, ruído segue por Erro e silêncio por Tempo limite. | Reproduzir a instrução e medir reconhecimento com ruído e silêncio. |
| JRC-114 · Transcrição de voz - TTS | **Texto falado**, Voz, **Idioma**, Tempo em segundos, Tentativas, Salvar resultado em | Sucesso, Erro, Tempo limite | Mostra a instrução e guarda somente a fala de teste. Admite ruído, silêncio, nova tentativa e descarte de resposta tardia. | Verificar interrupção e impedir transcrição da própria síntese. |

## Cognitivo de voz

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-115 · Cognitivo Bedrock - Áudio | **Nome da integração**, **Modelo**, **Instruções**, **Nome do áudio**, **Idioma**, Salvar resultado em | Sucesso, Erro, Tempo limite | Lê a intenção do JSON local. Ambiguidade ou gravação ausente segue por Erro. | Validar intenções e áudio com Bedrock. |
| JRC-116 · Cognitivo Bedrock - TTS | **Nome da integração**, **Modelo**, **Instruções**, **Texto falado**, Voz, **Idioma**, Salvar resultado em | Sucesso, Erro, Tempo limite | Mostra voz e texto. Exige intenção e resposta. Permite falha de síntese e resposta após transferência. | Verificar fala, idioma e cancelamento no Bedrock. |
| JRC-117 · Cognitivo ChatGPT - Áudio | **Nome da integração**, **Modelo**, **Instruções**, **Nome do áudio**, **Idioma**, Salvar resultado em | Sucesso, Erro, Tempo limite | Valida intenção e rejeita ação diferente de `responder`. Nenhuma ação é executada. | Conferir instrução, resposta estruturada e ações autorizadas do ChatGPT. |
| JRC-118 · Cognitivo ChatGPT - TTS | **Nome da integração**, **Modelo**, **Instruções**, **Texto falado**, Voz, **Idioma**, Salvar resultado em | Sucesso, Erro, Tempo limite | Exige intenção e resposta em texto. Simula falha de síntese e descarte após transferência. | Conferir idioma e interrupção da fala na tomada humana. |
| JRC-119 · Cognitivo Nama | **Nome da integração**, **Agente**, **Entrada**, **Identificador ou variável**, Salvar resultado em | Sucesso, Erro, Tempo limite | Compara `referencia` com o identificador de turno resolvido. Rejeita divergência e intenção ausente. | Conferir o contrato e a correlação de turnos da Nama. |
| JRC-120 · Cognitivo Lira | **Nome da integração**, **Agente**, **Entrada**, **Identificador ou variável**, Salvar resultado em | Sucesso, Erro, Tempo limite | Compara `referencia` com a referência da sessão resolvida. Descarta resposta marcada como tardia. | Conferir continuidade de sessão e transferência com a Lira. |
| JRC-121 · Cognitivo Gemini - Áudio | **Nome da integração**, **Modelo**, **Instruções**, **Nome do áudio**, **Idioma**, Salvar resultado em | Sucesso, Erro, Tempo limite | Verifica a intenção e simula áudio ausente, formato inválido ou classificação ambígua. | Testar a gravação e o classificador Gemini. |
| JRC-122 · Cognitivo Gemini - TTS | **Nome da integração**, **Modelo**, **Instruções**, **Texto falado**, Voz, **Idioma**, Salvar resultado em | Sucesso, Erro, Tempo limite | Verifica intenção e resposta digitadas. Mostra texto, voz e idioma, com opção de falha de síntese. | Conferir fala do Gemini e cancelamento ao encerrar. |

## Agente de IA

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-123 · Agente de IA | **Nome da integração**, **Agente**, **Instruções**, **Entrada**, Salvar resultado em | Sucesso, Erro, Tempo limite | Usa a resposta textual de teste na sessão atual. Uma nova pergunta interrompe a etapa e permite repetir. | Testar duas ligações simultâneas e a interrupção de fala. |
| JRC-124 · Retorno agente de IA | **Identificador ou variável**, **Entrada**, Salvar resultado em | Sucesso, Erro, Tempo limite | Aceita `resolvido` ou `transferido` uma vez por referência. `falha` segue por Erro. Para separar os motivos de sucesso, use uma condição. | Correlacionar o evento e validar retomada única. |
| JRC-125 · Resumo da conversação | **Identificador ou variável**, **Instruções**, Salvar resultado em | Sucesso, Erro, Tempo limite | Aceita uma nota digitada por referência. Permite recusar equipe sem autorização. | Gerar e verificar a fidelidade do resumo e a entrega privada. |

## Agente de IA Pro

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-126 · Agente de IA Pro | **Nome da integração**, **Agente**, **Modelo**, **Instruções**, **Entrada**, **Limite em créditos fictícios**, Salvar resultado em | Sucesso, Erro, Tempo limite | Lê `resposta` e `custo` em JSON. Acumula créditos inteiros não negativos na sessão e recusa excesso ou indisponibilidade. Interrupção permite repetir. | Conferir recursos Pro, consumo cobrado e interrupção real. |
| JRC-127 · Retorno agente de IA | **Identificador ou variável**, **Entrada**, Salvar resultado em | Sucesso, Erro, Tempo limite | Usa os motivos de retorno do agente comum com controle próprio de repetição. Resposta após transferência encerra o teste. | Conferir retomada do agente Pro e posse da chamada. |
| JRC-128 · Resumo da conversação | **Identificador ou variável**, **Instruções**, Salvar resultado em | Sucesso, Erro, Tempo limite | Exige textos `confirmado` e `pendente` em JSON. Uma nota simulada por referência, com recusa de equipe sem permissão. | Confirmar conteúdo, privacidade e gravação única da nota Pro. |

## Transferências

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-129 · Derivar para fila | **Fila**, Prioridade, Tempo em segundos, Dados da operação, Salvar resultado em | Sucesso, Erro, Tempo limite | Aceite devolve a fila. Falha e ausência de resposta permitem usar a alternativa. Prioridade não ordena uma fila real. | Conferir disponibilidade e aceite da equipe de destino. |
| JRC-130 · Derivar fila DS | **Fila**, **Nome da integração**, Prioridade, Tempo em segundos, Dados da operação, Salvar resultado em | Sucesso, Erro, Tempo limite | Simula autorização e disponibilidade da fila DS. Um aceite impede nova transferência na sessão. | Validar catálogo DS, prioridade e transferência única. |
| JRC-131 · Dados Fila DS | **Fila**, **Nome da integração**, Salvar resultado em | Sucesso, Erro, Tempo limite | Recebe contagem inteira não negativa. Zero representa fila vazia. Falha do serviço segue por Erro. | Conferir a leitura e disponibilidade da fila DS. |
| JRC-132 · Derivar Serviço Omni | **Nome da integração**, **Fila**, Prioridade, Dados da operação, Tempo em segundos, Salvar resultado em | Sucesso, Erro, Tempo limite | Exige a referência digitada da interação Omni para o aceite. Rejeita destino não autorizado. | Acompanhar a mesma interação até a equipe assumir. |
| JRC-133 · Dados Serviço Omni | **Nome da integração**, **Identificador ou variável**, Salvar resultado em | Sucesso, Erro, Tempo limite | Recebe o estado fictício do serviço. O cenário de outra empresa rejeita a consulta. | Confirmar empresa, serviço e autorização no Omni. |
| JRC-134 · Transfer. Chamada | **Linha de origem**, **Destino ou variável**, Tempo em segundos, Salvar resultado em | Sucesso, Erro, Tempo limite | Simula conclusão, ramal ocupado, recusa, falta de resposta ou queda. A queda encerra o trecho. | Testar o ramal e a transição no PABX. |
| JRC-135 · Transf. entre URA's | **URA de destino**, Variáveis de entrada, Salvar resultado em | Sucesso, Erro, Tempo limite | Mantém apenas as variáveis de entrada indicadas e a saída configurada. Uma segunda entrada no mesmo destino interrompe o teste. | Executar a URA de destino sem ciclos ou locuções simultâneas. |
| JRC-136 · Transf. SIP REFER. | **Destino ou variável**, Dados da operação, Salvar resultado em | Sucesso, Erro, Tempo limite | O aceite de REFER mantém a etapa pendente. Só a confirmação seguinte dá Sucesso. Antes do aceite há prazo. Depois dele, ausência de confirmação interrompe o teste. | Verificar a sinalização SIP e a notificação final positiva ou negativa. |

## TOPdesk

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-137 · Consultar chamado | **Nome da integração**, **Identificador do chamado**, Salvar resultado em | Sucesso, Erro, Tempo limite | Aceita somente o estado digitado no cenário de identidade confirmada. Pode recusar a identificação. | Verificar referência, identidade e status autorizado no TOPdesk. |
| JRC-138 · Criar chamado | **Nome da integração**, **Solicitante**, **Assunto**, **Descrição**, Prioridade, Salvar resultado em | Sucesso, Erro, Tempo limite | Exige protocolo informado. Repetição, queda ou aceite sem protocolo interrompem a simulação. | Conferir criação única no TOPdesk e recuperação após queda. |
| JRC-139 · Grupo de operadores | **Nome da integração**, **Grupo de operadores**, Salvar resultado em | Sucesso, Erro, Tempo limite | Retorna o grupo configurado no cenário habilitado. Grupo desativado ou de outra empresa segue por Erro. | Consultar grupos permitidos e conferir encaminhamento no TOPdesk. |
| JRC-140 · Validação solicitante | **Nome da integração**, **Solicitante**, Salvar resultado em | Sucesso, Erro, Tempo limite | Solicitante único devolve verdadeiro. Ausência ou ambiguidade segue por Erro, sem devolver cadastro. | Validar identidade com os dados mínimos autorizados no TOPdesk. |

## Zendesk

| Código e opção do catálogo | Campos do rascunho | Saídas | O que a prévia faz | O que falta conferir |
| --- | --- | --- | --- | --- |
| JRC-141 · Consultar ticket | **Nome da integração**, **Identificador do chamado**, Salvar resultado em | Sucesso, Erro, Tempo limite | Guarda o estado fictício após a confirmação manual de identidade. Recusa descarta o resultado anterior. | Verificar titularidade e informações autorizadas no Zendesk. |
| JRC-142 · Criar ticket | **Nome da integração**, **Solicitante**, **Assunto**, **Descrição**, Prioridade, Salvar resultado em | Sucesso, Erro, Tempo limite | Aceita um protocolo digitado. Resultado incerto ou segunda criação com a mesma chave interrompe a prévia. | Comprovar criação única e confirmação do protocolo no Zendesk. |

## Pontos de atenção

- Em DTMF, as teclas permitidas são de 0 a 9, asterisco e cerquilha. Os menus aceitam até 12 teclas distintas. A captura aceita asterisco ou cerquilha como término. Na falta de configuração, uma entrada inválida esgota as tentativas. Silêncio segue diretamente por Tempo limite.
- Os blocos cognitivos usam um JSON criado para esta prévia. O campo `intencao` deve ser texto não vazio. Quando houver `acao`, o único valor aceito é `responder`. As versões TTS exigem também `resposta`. A saída guarda a intenção. Nama e Lira exigem a `referencia` de teste como texto.
- A agenda local distingue fila e referência. A correlação de Nama e Lira e a busca da agenda resolvem referências como `{{turno}}`. Isso não implica substituição geral de variáveis em todas as mensagens ou integração com o provedor.
- A reserva de transferência para fila, ramal ou SIP é compartilhada na sessão. A criação de chamados distingue operação, integração, solicitante e assunto. A proteção de repetição local se perde ao reiniciar o teste. Um recibo real exigirá persistência e conciliação.
- Os textos e formatos usados como amostras são escolhas do simulador. A validação manual de autorização, identidade ou empresa não verifica os controles reais. O aceite físico continua separado por integração e por empresa.

## Evidência para revisão

Os títulos vêm do [catálogo](../../apps/web/src/automations/ligo-palette.ts). Os campos e as saídas estão em [VoiceDraftEditor](../../apps/web/src/automations/VoiceDraftEditor.tsx), com os rótulos de saída definidos em [FlowCanvas](../../apps/web/src/flows/FlowCanvas.tsx). Para reproduzir os percursos, consulte o [painel de teste](../../apps/web/src/automations/VoiceTrial.tsx), as [regras de sessão](../../apps/web/src/automations/voice-trial.ts) e as [respostas sintéticas](../../apps/web/src/automations/voice-replies.ts).

A revisão encontrou referências comparadas ao texto literal, um evento de abandono sem validação dos dados obrigatórios e uma volta ao bloco que perdia a conclusão do atendimento. Também havia saídas de prazo sem ação correspondente. A candidata local resolve as referências nos casos descritos, conserva a conclusão, verifica os dados em ambos os eventos finais e diferencia prazo anterior ao envio de resultado incerto.

Os [testes de configuração](../../apps/web/src/automations/VoiceDraftEditor.test.tsx) cobrem a reabertura dos rascunhos. Os [testes de lógica](../../apps/web/src/automations/voice-trial.test.ts) e os [testes de interface](../../apps/web/src/automations/VoiceTrial.test.tsx) exercitam as regras e regressões locais. Este mapa não registra aprovação de CI, imagem, implantação ou homologação externa.
