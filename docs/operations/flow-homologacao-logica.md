# Homologação lógica do Flow

Rodada de 23/12/2026. O objetivo é testar o motor e os limites entre canais, agentes e filas sem iniciar atendimento em empresa real. O laboratório não registra rotas públicas, não acessa a base de clientes e não publica bots.

## Como repetir

Execute os testes do operador na raiz do repositório com Node da versão do projeto.

```sh
npm test -- tests/flow-provider-lab.test.mjs tests/flow-connector-lab.test.mjs tests/flow-transfer-lab.test.mjs tests/flow-local-exercise.test.mjs tests/flow-callback-lab.test.mjs tests/flow-operations-review.test.mjs --maxWorkers=1 --testTimeout=30000
```

- `buildProviderLab()` cria 28 gráficos com parâmetros renderizados, 30 pedidos de ação e um workflow Webhook → Code inativo, sem credenciais. Cada geração usa uma nova correlação e um caminho de teste diferente. A variante Indexar do JRC-017 explica o pedido adicional.
- `exercise()` recebe o motor, o dispatcher HTTP, um repositório de recibos e o transporte do lote. O teste local usa memória. O ensaio do Zero usa o [SQL exclusivo de laboratório](flow-connector-lab.sql) em PostgreSQL descartável e a imagem da API em um contêiner separado. Não executar esse SQL no Broker de produção.
- Para conferir o n8n, associar o workflow ao mesmo pacote de exemplos. Usar uma única execução manual com a [URL de teste do Webhook](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/), resposta do último nó, sem repetição nem redirecionamento. Não ativar o workflow nem configurar esse endereço em um canal. Um resultado fora de ordem ou alterado invalida o lote.
- `exerciseLocal()` verifica os quatro blocos locais e as duas transferências. Os menus são textuais. A coleta do RD Station termina no Flow. Nenhum lead, contato ou conversa é criado.
- `exerciseOperations()` verifica cinco entradas de agente e duas de retorno, com dados fictícios. Suporte exige identidade e uma resposta conclusiva sobre duplicidade. Financeiro exige confirmação de titularidade. A elegibilidade tem caminhos distintos para aceite, recusa e falha. As funções usam contratos internos propostos, sem reproduzir os modelos de IA ou executar serviços do cliente.

## Limites dos exemplos

O ensaio usa projeções mínimas de respostas. Para consultas reais, ainda é preciso validar campos obrigatórios, paginação, escopos, formato de erro e compatibilidade da versão com cada instalação. Há referências para [tickets Zendesk](https://developer.zendesk.com/api-reference/ticketing/tickets/tickets/), [Jira Cloud](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/), [GLPI](https://github.com/glpi-project/glpi/blob/10.0/bugfixes/apirest.md) e [carrinho VTEX](https://developers.vtex.com/docs/guides/get-cart-information-by-id). O recebimento de um recibo sintético comprova o tratamento no laboratório. Cada fornecedor ainda precisa confirmar a operação e o identificador correspondente.

## Atendimento humano por perfil

As seis configurações consultadas na Ligo exibiram cinco campos preenchidos e o encerramento sem endereço. Os [endpoints do cliente](https://docs.bots.digitalcontact.cloud/#/endpoint-cliente) separam filas, disponibilidade, início, mensagens e status. O [caminho de retorno](https://docs.bots.digitalcontact.cloud/#/endpoint-boteria) prevê mensagem, status e finalização. O fechamento da sessão pelo atendente é distinto do campo de encerramento por expiração.

O ensaio do JRC-025 passa por `createN8nFlowReview`, `createHandoffStatusReview` e `createOmnichannelSession` com transporte fictício. A sequência é GET de filas, GET de disponibilidade, POST de início com histórico, POST de mensagem e PUT de status. O perfil vincula empresa, caixa e destino. O estado de fila e um HTTP 200 isolado não transferem a conversa ao humano. Respostas desconhecidas ficam para conciliação.

O ensaio de retorno só aceita eventos normalizados após autenticação, identificação da sessão e retirada do segredo pelo servidor. Rejeita dados de outra empresa, caixa, sessão ou solicitação. Bloqueia repetições, impede regressão de status, separa falha de entrega confirmada e permite uma única retomada. Essa memória vale para a instância do ensaio. Antes de receber eventos reais, implementar persistência transacional dos vínculos e eventos, política de mídia e janela do canal, reconciliação e verificação do protocolo da instalação. O JRC-032 exige bot publicado, entrada válida, escopo comum e proteção contra ciclos.

## Evidência e limites do aceite

No Zero, o lote manual retornou HTTP 200 com 11.294 bytes. Foram verificadas 28 retomadas, 140 retornos de falha e 30 confirmações simuladas. Houve 30 pedidos pendentes protegidos, 30 recibos reaproveitados, 30 tentativas de outro escopo bloqueadas e 30 recibos inválidos retidos como incertos. Não houve repetição de chamada. As verificações locais adicionais cobriram 19 caminhos e 16 cenários de transferência. Os resultados não autorizam trocar a origem do WhatsApp nem desativar a Ligo.

A comparação da cópia de referência com os 46 diagramas confirmou os identificadores de 785 blocos e os 749 pares de origem e destino, preservando repetições. Portas, regras, credenciais e execução continuam sujeitos a validação. Dos 63 blocos APIV2 encontrados nos diagramas, 42 dependem do IMBridge, 3 preparam contexto de fila, 7 correspondem ao n8n, 10 usam consultas fictícias e 1 depende do contrato de elegibilidade. Essas 63 ocorrências são distintas dos 63 tipos da biblioteca.

Antes de testar números próprios, usar uma caixa de homologação sem clientes e um único emissor. Conferir assinatura, vínculo WABA e número, entrada única, resposta no aparelho e ausência de envio pela Ligo. Por último, validar o IMBridge com a equipe da Sytel, incluindo a fila autorizada, associação de sessão, retorno ao Broker, falha e encerramento. Não migrar a rota dos clientes durante o teste.
