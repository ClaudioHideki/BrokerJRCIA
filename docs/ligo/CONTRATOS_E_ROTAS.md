# APIs, scripts e condições de HOYA e Samaritano · 14/12/2026

Complemento do [inventário dos 17 diagramas](FLUXOS_HOYA_SAMARITANO.md). Na sessão de leitura em Bots → Opções → Editar fluxo, os cartões foram confrontados por diagrama, tipo e posição na lista. O editor virtualiza elementos ao alterar zoom e seleção. A conferência exigiu reenquadramento e verificação da seleção antes de atribuir propriedades. O levantamento foi feito pelos controles renderizados. Nenhum código, segredo, endereço ou conteúdo de atendimento foi incorporado. O texto de comparação das rotas fica apenas no pacote local por bot.

## O que foi observado

| Cadastro | APIs v2 | Scripts | Consulta ou validação | Contexto adiado | Adaptações de script | Condições revistas |
|---|---:|---:|---:|---:|---:|---:|
| Lens | 23 | 55 | 7 | 16 | 21 | 4 |
| Ativa | 2 | 4 | 0 | 2 | 0 | 0 |
| Medical | 2 | 4 | 0 | 2 | 0 | 0 |
| Financeiro | 16 | 33 | 1 | 15 | 1 | 4 |
| Samaritano | 5 | 11 | 0 | 5 | 1 | 1 |
| Total | 48 | 107 | 8 | 40 | 23 | 9 |

Todas as 48 ocorrências exibiam POST. São 32 painéis com timeout de 10 segundos, 6 com 20 e 10 sem valor visível. Ausência de valor não significa tempo zero. Os 40 registros de contexto ficaram bloqueados, inclusive os 10 sem tempo visível. Não atribuir endpoint, ativação, credencial ou fila a partir de um título.

| Família de script | Ocorrências | Tratamento |
|---|---:|---|
| Preparação de JSON | 42 | Adiada junto da integração de atendimento. Preservar distinção entre contexto completo e reduzido antes da implementação |
| Definição de destino | 42 | Manter a escolha da fila por organização, aguardando confirmação humana em laboratório |
| Marcação de escolha | 10 | Gravar uma variável de escolha, confirmar como alimentar relatórios |
| Preparação de consulta | 6 | Dois percursos para cada modalidade, recentes, em aberto e OS. Preparar variável e porta de sucesso para a API de mesma finalidade |
| Tratamento de resultado | 2 | Resumo de até 40 pedidos. Mensagem final e exceções da origem pendentes |
| Telefone | 2 | Expressão nativa de normalização nacional |
| Documento | 2 | Formatação local de onze dígitos. Conferência cadastral fica separada |
| Protocolo | 1 | Composição com data e hora do evento. Fuso de São Paulo escolhido para o ensaio, sem garantia de unicidade por segundo |

## Conferência das rotas

- Lens e Financeiro têm quatro conexões desenhadas para seis respostas exatas de cobrança em cada cópia. Boleto, negociação e atendimento levam respectivamente às referências 5, 30 e 60. Três recusas convergem na mesma finalização. O Broker cria seis portas distintas no switch e deixa a saída padrão pendente. Cada ensaio do motor acrescenta uma saída padrão fictícia para testar entrada desconhecida. A unidade dos rótulos permanece sem confirmação.
- As seis condições de horário mostram comparações com global.hour maior que 09h00 e menor que 18h00. Ambas apontam à mesma fila de atendimento por faixa. O escape aponta à fila fora de horário e nem sempre aparece como aresta. O ensaio JRC usa intervalo aberto, testado nos dois limites e no minuto interno adjacente. A origem não esclarece a combinação das regras. Não criar uma agenda automática nem presumir dias úteis.
- O Samaritano compara global.workingNow com verdadeiro, segue à saudação e usa a saída de fora de horário como alternativa. A tradução usa em_expediente e requer que o fluxo forneça esse valor. No grupo Número da guia, o script de destino e o bloco humano indicam revalidação. A associação exata da opção ao grupo continua pendente. A posição das curvas não determina a ordem das portas.
- Em Ativa e Medical a entrada das campanhas continua sem ligação a partir do início principal. Não conectar os grupos por proximidade. Os cinco subfluxos do Samaritano mantêm contexto e transferência inativos.
- Os 65 painéis de chatbot ainda sem exemplar identificado continuam pendentes. As 155 ocorrências revistas pertencem a dois tipos já contabilizados no [catálogo](frontend/BLOCOS.md). Para avançar, obter exemplos existentes, documentação dos formulários ou laboratório separado. Não arrastar blocos novos para bots reais.

## Como reproduzir o pacote inicial de contratos

1. Extrair o pacote local de contratos. Em contratos.html escolher o bot e o diagrama, filtrar por tipo e abrir cada bloco. Na organização de laboratório correspondente, abrir Flow → Novo bot → Revisar mapa da Ligo. Selecionar mapa.json e, em Plano de revisão, o revisao.json da mesma pasta.
2. O plano usa identificadores sintéticos. A leitura rejeita outro bot, tipo ou diagrama, duplicidade, omissão de API ou script, propriedade adicional, tempo inválido e destinos incompatíveis. O plano não é uma autorização de execução. Conferir os textos de comparação. Marcar Aplicar adaptações revisadas e usar nova revisão, por exemplo contracts1. A opção aplica a todos os diagramas do lote. Ao escolher outro mapa, a seleção é limpa.
3. Em uma das oito consultas escolher Criar ensaio de API. O grafo separado prepara POST sem repetição automática, URL e credencial vazias, resposta em modo corpo, leitura JSON, seleção e saídas de erro. Para pedido, testar uma lista com numeroPedido, os, status e linkDetalhePedido. Para validação, testar objeto com nome. Não incluir dados reais. O ensaio não implementa confirmação cadastral nem autenticação do provedor.
4. As portas HTTP separam sucesso, erro de cliente, erro de servidor, tempo esgotado e resultado desconhecido. Corpo inválido, ausência de campo e lista vazia saem para revisão. Manter o resultado desconhecido para conciliação. O motor não repete o POST. A seleção dos campos não remove as variáveis intermediárias. Não registrar payloads reais nas evidências.
5. Os testes isolados usam credencial fictícia e domínio reservado somente no simulador. Os arquivos entregues permanecem sem ativação. O plano preserva blocos de revisão, saídas não comprovadas, campos de configuração vazios e bloqueio de publicação de grafos incompletos.

## Retomada

Confirmar entradas de campanha, cabeçalhos e corpos por contrato autorizado, múltiplos pedidos, ausência de cadastro e mensagem de erro. Conferir a origem das variáveis telefone, cpf e em_expediente, a leitura das marcações pelos relatórios, protocolo concorrente e políticas de horário. Validar Meta oficial e os retornos no JRConversa em laboratório antes do IMBridge. O próximo passo da Sytel exige confirmar registro, roteamento, fila e aceite do agente separadamente.

## Perguntas e pedidos · revisão consultas4

Os números abaixo começam em 1, como os cartões do revisor JRC. O plano usa os identificadores sintéticos de cada mapa. O conversor não usa números de posição para deduzir vínculos. Há 178 itens de revisão, dos quais 14 são formulários com 19 perguntas.

### Lens · Consulta Pedido

| Objetivo | Pergunta → modalidade → POST → resumo → texto | Opção |
|---|---|---|
| Recentes | 19 → 18 → 17 → 16 → 15 e 33 → 29 → 35 → 39 → 45 | 1 |
| Abertos | 22 → 13 → 12 → 16 → 15 e 32 → 30 → 34 → 39 → 45 | 2 |
| Por OS | 20 → 11 → 10 → 16 → 15 e 31 → 28 → 40 → 39 → 45 | 3 |
| Outra OS | 27 → 28 → 40 → 39 → 45. O formulário 7 não tem saída desenhada | 3 |

- As seis perguntas iniciais coletam código numérico em até duas tentativas. Na opção 3, a segunda pergunta recebe texto para preservar zeros da OS, também em duas tentativas. Os dois pedidos de outra OS têm limite de três e dependem do código já conhecido. A origem do telefone precisa ser o remetente autorizado. Só o ensaio separado pede um telefone fictício.
- Os POST usam codigoCliente numérico, telefone nacional textual e opcaoConsulta numérica. Apenas a opção 3 envia os. O perfil JRC exige código inteiro positivo e telefone com 10 ou 11 dígitos. Essas restrições são locais e precisam ser comparadas com o provedor em laboratório.
- A saída de sucesso das seis consultas alimenta pedidos_retorno. A operação ORDER_SUMMARY gera pedidos_resultado. O ensaio distingue OK, EMPTY, BUSINESS_ERROR e erro de leitura. A lista pode ser direta, estar em data ou em pedidos. A forma data.pedidos é aceita pelo Broker. Projeta até 40 itens e informa total e truncated. Exige numeroPedido e status, preserva os e dataPrevistaExpedicao quando presentes. Links, campos extras e mensagens brutas de erro não entram no resumo. O corpo original pode permanecer na sessão. Usar apenas dados sintéticos em testes.
- Revisar a composição final da mensagem e a política de links. Os escapes da consulta por OS citam falhas distintas. As demais consultas repetem títulos de tratamento. As portas de falha dos mapas permanecem abertas. No ensaio separado, há saídas próprias para cada classe de erro HTTP, inclusive resultado desconhecido.
- No principal, os blocos 2 a 11 gravam a escolha em dez variáveis distintas. Financeiro, coleta, SAC, hiperprêmios e consulta de OS ou expedição têm variações por rota. Nenhum incremento aritmético foi observado. Os nomes das variáveis JRC são locais. Não inferir horário pelo nome de um bloco nem somar uma ocorrência analítica sem confirmar a regra.

### Cadastro por documento

Em Lens, 57 → 38 → 63. Em Financeiro, 29 → 12 → 3. As perguntas validam CPF em até três tentativas. A transformação aplica a máscara antes da consulta. O corpo preparado contém cpf. Os valores de usuario e TenantId não foram transportados. O perfil DOCUMENT exige os dois antes do transporte. Confirmar o contrato de identidade e autenticação por organização. O ensaio local injeta somente uma resposta sintética com nome.

### Samaritano · Principal

| Formulário | Perguntas na ordem | Saída visível |
|---|---|---|
| 30 | CPF do beneficiário com três tentativas e nome livre | Menu 26 |
| 15 | Assunto em texto livre | Texto 14 |
| 17 | Cidade e especialidade, ambas livres | Texto 16 |
| 20 | E-mail com três tentativas e CNPJ livre para pessoa jurídica | Texto 19 |

O pedido de CNPJ é textual. O Broker sugere responder “não se aplica” para pessoa física. Essa alternativa é redação JRC e não representa uma condição automática observada. Perguntas sem limite confirmado usam a captura livre. Uma nova pergunta gera um nó input adicional e a última recebe a saída original. Esgotamento no ensaio encerra com resposta neutra. No mapa a saída precisa ser revisada.

### Uso no Flow

Em Contratos e rotas, filtre os itens do diagrama por tipo. A seleção altera apenas a visualização. Para exercitar uma pergunta ou consulta use o botão de ensaio do cartão. A habilitação das adaptações afeta o lote inteiro, inclusive as perguntas reescritas. Use a revisão consultas4 em laboratório, com o par mapa.json e revisao.json da mesma pasta. Mantenha separados os planos dos cinco bots. A ausência dos campos opcionais preserva o comportamento do pacote original de contratos.
