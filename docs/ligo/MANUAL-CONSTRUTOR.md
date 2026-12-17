# Construção de bots e URAs no Flow JRC

Atualização de 17/12/2026. O estado informado aqui distingue um nome no catálogo, um bloco que gera configuração executável e uma entrega real pelo canal.

## Monte um chatbot com seus próprios nomes

1. No painel da empresa, abra **Flows e automações → Criar bot → Do zero**. Dê um nome e escolha **Criar e abrir editor**. O único elemento necessário no início é **Início**. Use **Importar JSON** para uma jornada existente e revise o mapa antes de confirmar.
2. Em **Blocos → Chatbot**, use **Recolher categorias**. Abra a categoria, procure um termo sem acentos ou use **Só disponíveis**. O botão **?** abre o Manual do Flow JRC sem sair do mapa. Em modo de leitura a criação está bloqueada.
3. Adicione **Texto**, nomeie a instância e escreva a pergunta. Se quiser guardar o que o usuário digitar, marque **Salvar resposta**, dê um nome à variável e escolha **Validar resposta por tipo**. Teste por exemplo uma data brasileira. Sem captura o fluxo continua imediatamente.
4. Ligue o caminho de sucesso. Em caso de resposta inválida, ajuste as tentativas e o aviso. Em **Escape**, escolha um destino ou gere uma mensagem final seguida de encerramento. **Ociosidade** aceita 0,5 a 360 minutos em passos de 0,1. O valor inicial no texto e no menu é de 30 minutos. Ligue o tempo limite ou escolha encerrar. Prazos antigos fora dessa grade continuam em segundos.
5. Em **Menu**, configure as opções e conecte uma saída por escolha. Ative **Limitar respostas inválidas** para definir o erro e qual informação salvar. O prazo só começa quando você liga o temporizador na configuração. Para retirar um prazo com destino, primeiro desconecte a saída de ociosidade. Em **Formulário**, use **Adicionar pergunta**. Em **Condicional**, configure a comparação, ligue Sim e Não, use **Adicionar regra** para avaliar outra condição em caso de falha.
6. Use **Direcionador** para indicar o bloco seguinte pelo nome sem cruzar o diagrama com uma seta. Use **Anotação** para um lembrete com cor e uma referência visual opcional. Os dois blocos têm efeitos distintos.
7. Salve o rascunho, reabra, valide e teste no simulador antes de considerar uma publicação. As permissões, a caixa e as dependências da empresa são verificações separadas. Não envie credenciais pelo arquivo.

## Exemplo para testar sem conectar número

Importe [Visita](exemplo-visita.json), no formato `jrc-broker-flows/1`. São 10 nós e 9 ligações. O exemplo só valida uma data. Não há agenda nem serviço externo. Reinicie para repetir cada caminho.

| Mensagens e tempo | Resultado esperado |
|---|---|
| Oi, 09-10-2027, uma mensagem antes de 8 segundos, depois avance até 8 segundos | Normaliza para 09/10/2027, apresenta o aviso de espera e entrega o resumo |
| Oi, 31/02/2027, 09.10.2027 | Recusa a primeira data e segue com a segunda |
| Oi, duas datas inexistentes | Mensagem de escape e fim |
| Oi, uma resposta inválida e avanço até 90 segundos desde a pergunta | Saída por ociosidade. O erro mantém o vencimento original |

Outros arquivos de teste estão em [Clube de leitura](exemplo-clube-leitura.json) e [exemplo de Script](../../apps/web/public/exemplo-bot-jrc.json).

## Criar, guardar e testar uma variável

Em Texto, pergunte o nome e marque **Salvar resposta**. Use `nome` como variável. Durante a conversa o próximo texto recebido preenche a variável. Conecte a um Script e depois a outro Texto. Para ler a saída no último Texto, escreva `{{saudacao}}`. Se o valor não aparecer, verifique se todos os caminhos que entram no Script passaram pela pergunta.

### Configurar o Script

1. Clique em **Editar script**. Informe `saudacao` em **Salvar resultado em**. Selecione **Compor texto com variáveis** e use **Adicionar variáveis** no modelo.
2. Para configurar diretamente a regra do bloco, abra **Editar JSON** e informe o objeto abaixo. Esse formato descreve uma operação do motor JRC. Não é necessário escrever um programa.
3. Preencha **Teste · nome** com Ana. Confira `Olá, Ana!`. Use **Voltar aos campos** para conferir o resultado da conversão ou **Aplicar ao bloco** para gravar a configuração no mapa. Salve o rascunho antes de sair.

```json
{"op":"template","variable":"saudacao","template":"Olá, {{nome}}!","transform":"none"}
```

| Operação | Quando usar | Como verificar |
|---|---|---|
| Compor texto com variáveis | Inserir valores da conversa e transformar o texto | Teste uma frase, espaços e acentos |
| Valor fixo | Guardar um valor independente da resposta | Verifique o nome da variável de saída e o valor no bloco seguinte |
| Traduzir opção | Associar a mensagem recebida a uma das alternativas configuradas | Cadastre de 1 a 50 itens. Teste o primeiro, o último e um número fora da lista |
| Montar contexto | Reunir `destino` e `contact` em texto JSON | Defina os dois valores antes do bloco e confira a prévia |

O motor não executa JavaScript livre. As integrações externas usam o bloco API v2. Nunca coloque autenticação no código ou no corpo do pedido.

### Enviar um corpo JSON no bloco API v2

1. Capture `pedido` em uma pergunta anterior. Selecione **Programação → API v2** e dê um nome ao bloco.
2. Escolha uma credencial da empresa e um endereço HTTPS de origem permitida. GET usa parâmetros de consulta. Para corpo JSON escolha POST, PUT ou PATCH. Só use um método de gravação quando o contrato do serviço permitir.
3. Em **Corpo JSON**, cole o exemplo ou posicione o cursor no valor desejado e use **Variável do corpo → Inserir variável**. Informe o nome sem chaves. O corpo deve ser um objeto de até 32 KiB.
4. Abra **Testar corpo JSON**, preencha **Valores fictícios em JSON** com `{"pedido":42}` e escolha **Visualizar payload**. A prévia é local e os valores de teste ficam fora do rascunho.

```json
{"id":"{{pedido}}","descricao":"Pedido {{pedido}}"}
```

Confira se `id` é o número 42 e `descricao` é o texto Pedido 42. Uma referência sozinha conserva o tipo. Uma referência dentro de uma frase compõe texto. Um nome com ponto deve ser informado por inteiro nos dados de teste.

5. Escolha o conteúdo da resposta, a variável de destino, o prazo e o limite de resposta. Conecte sucesso, erro do cliente, erro do servidor, tempo excedido e resultado desconhecido. Teste no Playground com respostas fictícias.
6. A prévia não faz chamada externa. Verifique a autorização, a resposta do destino e o comportamento de falha em homologação. Para uma gravação com resultado desconhecido, reconcilie no serviço antes de tentar novamente.

## Catálogo do Flow JRC

Abra **?** ao lado de qualquer item, procure pelo nome e confira o estado. A consulta não insere nenhum bloco. O editor mostra 18 atalhos configuráveis, uma prévia e 63 referências, além dos controles próprios do Broker. O rótulo Configurável indica que existe um formulário no editor, com as limitações listadas. Consulte a [biblioteca do Flow](BIBLIOTECA-BLOCOS.md) para os tipos nativos.

### TEXTO E MENU

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-001 | Texto | Configurável | Envie texto com variáveis. Ative Salvar resposta para aguardar a próxima entrada, validar e indicar saídas. |
| JRC-002 | Menu | Configurável | Configure opções numeradas e um destino por opção. Aceita até 30 no editor atual, com limite de tentativas opcional. Faltam sugestões, sinônimos e legendas. |
| JRC-003 | Menu IA | Consulta | Direcione por intenções desta empresa restritas ao menu. Falta o cadastro das intenções e o desvio por confiança. |
| JRC-004 | Formulário | Configurável | Faça até 15 perguntas no mesmo formulário. Cada resposta válida preenche sua variável. O JRC encadeia nós independentes. |
| JRC-005 | Carrossel | Consulta | Monte itens deslizantes com ações. Faltam edição de itens, compatibilidade e retorno por canal. |
| JRC-006 | Pesquisa | Consulta | Selecione uma pesquisa cadastrada. Faltam o catálogo de questionários, respostas persistidas e relatório por pesquisa. |
| JRC-007 | Temporizador | Configurável | Defina a espera e as mensagens ao entrar, durante a espera e ao terminar. Um novo texto aceito durante a espera mantém o vencimento. |
| JRC-008 | Card | Consulta | Apresente conteúdo com ações clicáveis. Falta entrega e identificação da ação por canal. |

### MÍDIA E ANEXO

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-009 | Mídia dinâmica | Consulta | Resolva mídia por endereço durante a conversa. Falta busca dinâmica com política de origem e tamanho. |
| JRC-010 | Coleta | Configurável | Receba imagem ou documento e guarde a referência. O Broker não realiza a guarda externa no Google. |
| JRC-011 | Imagem | Configurável | Escolha mídia de imagem disponível na caixa. Verifique formato e envio no canal. |
| JRC-012 | Vídeo | Configurável | Escolha vídeo disponível na caixa. Verifique formato e envio no canal. |
| JRC-013 | Áudio | Configurável | Escolha áudio disponível na caixa. Verifique formato e envio no canal. |
| JRC-014 | Documento | Configurável | Selecione um arquivo da caixa e valide o tipo de documento no canal. |

### INTELIGÊNCIA ARTIFICIAL

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-015 | Execução de IA | Consulta | Ative as intenções configuradas para o bot. Falta controle desse estado durante a sessão. |
| JRC-016 | ChatGPT | Configurável | Configure geração de resposta, modelo e credencial disponíveis à empresa. O fornecedor depende da configuração. |
| JRC-017 | Arquivos | Consulta | Consulte o conteúdo de arquivos pela Lira. Falta a coleção da empresa e a busca por assunto. |
| JRC-018 | Assistente | Consulta | Use um assistente selecionado na integração do provedor. Falta a sessão específica do assistente. |

### CANAIS

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-019 | SMS | Consulta | Informe destinatário e texto. Faltam provedor e retorno de envio. |
| JRC-020 | E-mail | Consulta | Indique destinatário e conteúdo. Falta transporte de e-mail com os dados da empresa. |
| JRC-021 | Humano | Configurável | Direcione para um destino humano habilitado por caixa. Testar recebimento na fila e encerramento. |
| JRC-022 | Identificador Webchat | Consulta | Utilize a identificação da sessão web. Integração adiada. |
| JRC-023 | WebView | Consulta | Apresente uma página dentro do chat. Integração web adiada. |
| JRC-024 | WhatsApp Flow | Prévia | Escolha o Flow da Meta e simule a resposta no Playground. A publicação continua bloqueada. |
| JRC-025 | Transferência externa | Consulta | Transfira a sessão a um serviço externo. Falta acordo de transferência, retorno e expiração. |
| JRC-026 | Identificador WhatsApp | Consulta | Solicite o número quando o canal não fornece identidade suficiente. Falta essa regra de canal. |

### PROGRAMAÇÃO

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-027 | API | Configurável | Defina método e destino HTTPS autorizados. O HTTP do Broker não implementa todos os formatos antigos de resposta. |
| JRC-028 | API v2 | Configurável | Configure a chamada, mapeie retorno e conecte as saídas. Validar contratos e autenticação de cada integração. |
| JRC-029 | Script | Configurável | Use uma expressão ou transformação JRC e escolha onde salvar. Programas JavaScript de terceiros precisam de adaptação. |
| JRC-030 | Mensagem Customizada | Consulta | Construa uma mensagem programática. Falta contrato de renderização e efeitos. |

### ORGANIZAÇÃO

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-031 | Direcionador | Configurável | Escolha o destino pelo nome. O motor segue a ligação sem mostrar uma seta de saída no mapa. |
| JRC-032 | Transfer de bot | Consulta | Mude de bot na mesma conta. Falta transferência de propriedade da sessão entre bots. |
| JRC-033 | Grupo | Configurável | Organize outra etapa e retorne ao ponto de chamada. O Broker referencia uma versão publicada de subfluxo. |
| JRC-034 | Condicional | Configurável | Compare a entrada ou variável em ordem. Outra regra encadeia no Não e mantém o destino anterior como alternativa final. |
| JRC-035 | Anotação | Configurável | Adicione texto, cor e uma referência visual opcional. A anotação nunca recebe tráfego da conversa. |

### VTEX

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-036 | Adicionar ao carrinho | Consulta | Inclua produto e quantidade no carrinho da sessão. |
| JRC-037 | Remover item do carrinho | Consulta | Retire um item identificado do carrinho. |
| JRC-038 | Listar categorias | Consulta | Consulte as categorias da loja. |
| JRC-039 | Atualizar carrinho | Consulta | Altere a composição do carrinho existente. |
| JRC-040 | Buscar produtos do carrinho | Consulta | Recupere os produtos já adicionados à compra. |
| JRC-041 | Listar catálogo | Consulta | Consulte as opções do catálogo de produtos. |
| JRC-042 | Checkout | Consulta | Prossiga para a conclusão da compra. |
| JRC-043 | Buscar produto | Consulta | Localize um produto na integração da loja. |

### ZENDESK

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-044 | Novo ticket | Consulta | Integração adiada. |
| JRC-045 | Listar tickets | Consulta | Integração adiada. |
| JRC-046 | Checar ticket | Consulta | Integração adiada. |
| JRC-047 | Listar comentários | Consulta | Integração adiada. |
| JRC-048 | Inserir comentários | Consulta | Integração adiada. |
| JRC-049 | Anexar arquivo | Consulta | Integração adiada. |
| JRC-050 | Finalizar ticket | Consulta | Integração adiada. |

### JIRA

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-051 | Criar novo ticket | Consulta | Faltam contrato autorizado e conector. |
| JRC-052 | Listar projetos | Consulta | Faltam contrato autorizado e conector. |
| JRC-053 | Tipos de tickets | Consulta | Faltam contrato autorizado e conector. |
| JRC-054 | Listar status de ticket | Consulta | Faltam contrato autorizado e conector. |
| JRC-055 | Listar tickets | Consulta | Faltam contrato autorizado e conector. |
| JRC-056 | Checar ticket | Consulta | Faltam contrato autorizado e conector. |
| JRC-057 | Listar prioridades | Consulta | Faltam contrato autorizado e conector. |
| JRC-058 | Listar comentários | Consulta | Faltam contrato autorizado e conector. |
| JRC-059 | Inserir comentário | Consulta | Faltam contrato autorizado e conector. |
| JRC-060 | Anexar arquivo | Consulta | Faltam contrato autorizado e conector. |
| JRC-061 | Finalizar ticket | Consulta | Faltam contrato autorizado e conector. |

### RD STATION

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-062 | Preparar dados do lead | Consulta | Prepare os dados do lead com o mapeamento da integração. |
| JRC-063 | Criador de lead | Consulta | Use os dados já preparados para converter o lead no RD Station. |

### GLPI

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-064 | Criar ticket | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |
| JRC-065 | Listar tickets | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |
| JRC-066 | Checar ticket | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |
| JRC-067 | Listar comentários | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |
| JRC-068 | Inserir comentários | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |
| JRC-069 | Anexar arquivo | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |
| JRC-070 | Listar grupos | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |
| JRC-071 | Finalizar ticket | Consulta | Extensão exclusiva da Branef. Não disponibilizar ao grupo. |

### TOPDESK

| ID | Bloco | Broker | Configuração e disponibilidade |
|---|---|---|---|
| JRC-072 | Criar ticket | Consulta | Crie o chamado a partir dos campos e do solicitante. |
| JRC-073 | Checar ticket | Consulta | Consulte os dados de um chamado identificado. |
| JRC-074 | Listar tickets | Consulta | Liste chamados aplicando os filtros da conta. |
| JRC-075 | Listar categorias | Consulta | Busque categorias disponíveis. |
| JRC-076 | Listar grupos de operadores | Consulta | Busque grupos de operadores. |
| JRC-077 | Inserir pedido | Consulta | Acrescente um pedido a um chamado. |
| JRC-078 | Inserir anexo | Consulta | Vincule um arquivo a um chamado existente. |
| JRC-079 | Listar interações do ticket | Consulta | Liste o histórico de interações do chamado. |
| JRC-080 | Listar anexos | Consulta | Liste os anexos do chamado. |
| JRC-081 | Atualizar status | Consulta | Altere o estado de um chamado. |
| JRC-082 | Validação solicitante | Consulta | Localize o identificador de solicitante pelo campo de pesquisa. |

## Regras na API e evidência de isolamento

O catálogo é consultado em `GET /v1/automation-nodes`. A [matriz de interface e rotas](MATRIZ_FRONT_BACK.md) detalha os contratos. O criador salva o tipo e as propriedades da instância. A variável da pergunta recebe o valor após validação. `next`, `exhausted` e `timeout` indicam sucesso, fim das tentativas e tempo esgotado. A referência da anotação é apenas visual. O mesmo rascunho conserva as ligações ao reabrir.

Ensaio Fastify em processo com os artefatos da imagem da API, PostgreSQL 16 temporário e duas empresas artificiais. O perfil do teste foi injetado no resolvedor de permissões. A autenticação de um usuário real e o envio por canal ficam fora desse ensaio.

| Operação do teste | Resultado |
|---|---|
| Criar com a mesma chave de idempotência duas vezes | HTTP 201, mesmo ID e um só rascunho |
| Mesmo usuário no contexto da empresa B consultando ou simulando o ID da empresa A | HTTP 404 |
| Gravar pela B ou gravar um ID que não existe | HTTP 409 em ambos, revisão e conteúdo originais preservados |
| Editar pela A e reabrir | Revisão 2, texto interno alterado e 9 ligações preservadas |
| Repetir a revisão antiga e depois tentar como Leitor | HTTP 409 e HTTP 403, respectivamente |
| Validar e simular os quatro caminhos da tabela acima | HTTP 200 e estado COMPLETED, sem texto da anotação nas mensagens |
| Versões ativas e saídas para transporte | Zero e zero |

## URA de voz

A aba URA separa os nomes de voz dos blocos de mensagem. O levantamento traz 60 entradas em 10 categorias. O índice consultado para chatbot não comprova os contratos de telefonia. A edição e a execução de uma URA telefônica do zero ainda estão pendentes. Validar em ambiente de voz DTMF, áudio e TTS, silêncio, tempo limite, repetição, reconhecimento, transferência e encerramento. Sytel fica para o final.

| Categoria | Itens | Nomes conforme catálogo |
|---|---:|---|
| FUNÇÃO | 17 | Áudio · Áudio TTS · Atribuição de variável · Condicional · Condicional variável · Condicional de tempo · Direcionador · Desligar chamada · Grupo · Log · Anotação · Realizar Chamada · Manipulação de lista · Alterar centro de custo · Sleep · Ativar Redial Customizado · Buscar Redial Customizado |
| INTEGRAÇÃO | 9 | API · Webhook - final atendimento · SMS · WhatsApp HSM · Callback WhatsApp HSM – abandono do atendimento · ChatGPT · Voz para Digital Omni - HSM · Voz para Digital Omni - SMS · Gemini |
| RECONHECIMENTO DE DTMF | 4 | Menu - Áudio · Menu - TTS · Captura váriavel - Áudio · Captura váriavel - TTS |
| RECONHECIMENTO DE VOZ | 2 | Transcrição de voz - Áudio · Transcrição de voz - TTS |
| COGNITIVO DE VOZ | 8 | Cognitivo Bedrock - Áudio · Cognitivo Bedrock - TTS · Cognitivo ChatGPT - Áudio · Cognitivo ChatGPT - TTS · Cognitivo Nama · Cognitivo Lira · Cognitivo Gemini - Áudio · Cognitivo Gemini - TTS |
| AGENTE DE IA | 3 | Agente de IA · Retorno agente de IA · Resumo da conversação |
| AGENTE DE IA PRO | 3 | Agente de IA Pro · Retorno agente de IA · Resumo da conversação |
| TRANSFERÊNCIA | 8 | Derivar para fila · Derivar fila DS · Dados Fila DS · Derivar Serviço Omni · Dados Serviço Omni · Transfer. Chamada · Transf. entre URA's · Transf. SIP REFER. |
| TOPDESK | 4 | Consultar chamado · Criar chamado · Grupo de operadores · Validação solicitante |
| ZENDESK | 2 | Consultar ticket · Criar ticket |
