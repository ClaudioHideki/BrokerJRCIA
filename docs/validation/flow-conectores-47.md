# Conectores do Flow · JRC-036 a JRC-082

**Escopo de desenvolvimento** em 28/12/2026. Dos 47 blocos de chatbot, **25** preparam consultas HTTP API v2, **21** permitem simular uma escrita e **1** captura uma resposta no Flow. Esta matriz registra os contratos do editor e os ensaios locais com dados sintéticos. A homologação com os fornecedores continua pendente. Nenhuma chamada externa foi feita para este levantamento.

| Fornecedor | Consultas HTTP | Escritas simuladas | Captura local | Total |
| --- | ---: | ---: | ---: | ---: |
| VTEX | 4 | 4 | 0 | 8 |
| Zendesk | 3 | 4 | 0 | 7 |
| Jira | 7 | 4 | 0 | 11 |
| RD Station | 0 | 1 | 1 | 2 |
| GLPI | 4 | 4 | 0 | 8 |
| TOPdesk | 7 | 4 | 0 | 11 |
| **Total** | **25** | **21** | **1** | **47** |

## Como conferir uma linha

1. Busque o código em **Chatbot**. Preencha os campos exigidos e a variável de saída `variable`, comum às 47 linhas. Dentro de parênteses, escolha ao menos uma alternativa. As opções salvas em uma instância não configuram a seguinte.
2. Abra **Revisar integração**. Nos 46 blocos com adaptador, confira o corpo em **Dados da requisição**. Um valor como `{{pedido}}` referencia uma variável do fluxo. O corpo usa `inputs` para os campos da operação. A tabela destaca uma sugestão `extra.*` por operação. Inclua esse parâmetro apenas se o adaptador o aceitar. O serviço precisa verificar autorização e vínculo com a empresa mesmo quando o autor preenche todos os filtros.
3. Escolha **Cenário do adaptador**. Confira o exemplo positivo, a falha da linha e **Sem confirmação**. Nas listas, confira também **Sem resultados**. Os códigos de falha são exemplos do adaptador. O fornecedor pode devolver outro código. O exemplo de resposta fica só no painel. Ao adicionar mapeamentos ao rascunho, o editor guarda caminhos e variáveis.
4. Nas consultas, escolha o retorno e revise as saídas antes de **Preparar consulta HTTP** e **Confirmar conversão**. A conversão cria uma edição reversível e depende do catálogo da empresa. O bloco HTTP nasce sem endereço, credencial ou revisão de credencial. Nenhuma dessas ações publica o fluxo ou inicia uma chamada.

### Campos e tipos de ensaio

- `quantity`, `depth`, `page` e `size` usam inteiros positivos. `item` é a posição da linha a partir de zero. Referências numéricas ocupam o campo inteiro. `visibility` aceita **Pública** ou **Interna**. `file` identifica um arquivo, sem buscar seu conteúdo no editor.
- **HTTP · lista** usa `data.reference`, `data.status` lógico e `count`. Uma página vazia deve produzir referência vazia, `false` e `0`. O exemplo resume a página. O serviço ainda precisa filtrar os registros e efetuar a paginação.
- **HTTP · ticket** usa referência preenchida, estado textual ou inteiro e `count` igual a 1. **HTTP · solicitante único** exige também confirmação do autor sobre a regra do adaptador descrita em TOPdesk.
- **Simulação · recibo** compara `receipt.operation` com a operação da linha e exige `receipt.status` igual a `CONFIRMED` e `receipt.reference` preenchido no cenário guiado. Troque a operação ou apague a referência para conferir a rejeição. A escrita permanece bloqueada. Faltam comprovar a idempotência por empresa, conferir a chave e o resumo do pedido no recibo e conciliar resultados incertos sem reenvio automático.
- **Captura local** usa **Resposta fictícia do contato** e **Tentativa simulada**. Não produz requisição HTTP.

As chaves das tabelas vêm do [formulário do rascunho](../../apps/web/src/automations/block-draft.ts), do [contrato de cada operação](../../apps/web/src/automations/connector-contract.ts) e dos [cenários por fornecedor](../../apps/web/src/automations/connector-supplier.ts). Os nomes seguem a [biblioteca](../../apps/web/src/automations/ligo-palette.ts) e os critérios de negócio seguem a [matriz de aceite](flow-142-aceite.csv).

## VTEX

O campo `product` complementa a linha ou o SKU nos blocos 036, 037 e 040. Em 041 e 043, `details` transforma **Sim** e **Não** em valores lógicos. Textos de menu e navegação ficam na prévia e impedem a conversão enquanto estiverem preenchidos. Em 042, `checkout` e `total` nomeiam variáveis para `data.checkout` e `data.total`. O exemplo usa uma referência fictícia sem link de compra.

| Código e função | Operação | Campos exigidos | Opcionais | Adaptação e teste | Pendência de homologação |
| --- | --- | --- | --- | --- | --- |
| JRC-036 · Adicionar ao carrinho | `vtex.cart.add` | `cart`, `sku`, `seller`, `quantity` | `product`, `extra.variant` | Simulação · recibo · 409 item sem estoque | Conferir SKU e quantidade após repetir o evento uma vez. |
| JRC-037 · Remover item do carrinho | `vtex.cart.remove` | `cart`, `item` | `product`, `extra.variant` | Simulação · recibo · 409 linha do carrinho alterada | Remover só a linha indicada e preservar as demais variações. |
| JRC-038 · Listar categorias | `vtex.category.list` | `depth` | `parent`, `menu`, `all`, `back`, `extra.catalog` | HTTP · lista · 404 catálogo indisponível | Validar a hierarquia, a profundidade e o catálogo vazio. |
| JRC-039 · Atualizar carrinho | `vtex.cart.update` | `cart`, `item`, `quantity` | `seller`, `extra.expectedRevision` | Simulação · recibo · 409 quantidade indisponível | Reler a quantidade efetiva e lidar com falta de estoque. |
| JRC-040 · Buscar produtos do carrinho | `vtex.cart.items` | `cart` | `query`, `page`, `size`, `product`, `extra.customer` | HTTP · lista · 403 carrinho de outro cliente | Verificar titularidade e exibir apenas os itens do cliente. |
| JRC-041 · Listar catálogo | `vtex.catalog.list` | (`category` ou `query`) | `page`, `size`, `menu`, `details`, `extra.brand` | HTTP · lista · 404 categoria inexistente | Conferir filtros, segunda página e ausência de produtos. |
| JRC-042 · Checkout | `vtex.cart.checkout` | `cart`, `customer`, `address`, `shipping` | `checkout`, `total`, `extra.expectedRevision` | Simulação · recibo · 410 sessão do carrinho expirada | Conferir carrinho, total e expiração da sessão sem concluir a compra. |
| JRC-043 · Buscar produto | `vtex.product.search` | (`sku` ou `product` ou `query`) | `message`, `heading`, `next`, `back`, `details`, `extra.seller` | HTTP · lista · 422 produto sem apresentação válida | Buscar por código e nome. Pedir escolha entre variações. |

## Zendesk

O adaptador precisa vincular a identidade autorizada ao solicitante antes de devolver tickets ou comentários. Uma nota interna deve ser removida antes que o JSON chegue ao Flow.

| Código e função | Operação | Campos exigidos | Opcionais | Adaptação e teste | Pendência de homologação |
| --- | --- | --- | --- | --- | --- |
| JRC-044 · Novo ticket | `zendesk.ticket.create` | `requester`, `subject`, `description` | `priority`, `team`, `extra.category` | Simulação · recibo · 403 solicitante sem vínculo | Guardar o ID e repetir a entrada sem criar outro ticket. |
| JRC-045 · Listar tickets | `zendesk.ticket.list` | (`requester` ou `query` ou `status`) | `page`, `size`, `extra.since` | HTTP · lista · 403 acesso aos tickets negado | Conferir duas páginas, resposta vazia e acesso negado. |
| JRC-046 · Checar ticket | `zendesk.ticket.get` | `ticket` | `extra.requester` | HTTP · ticket · 403 ticket de outro solicitante | Confrontar o estado do ticket e recusar outro solicitante. |
| JRC-047 · Listar comentários | `zendesk.comment.list` | `ticket` | `page`, `size`, `extra.order` | HTTP · lista · 403 comentários sem acesso público | Preservar a ordem e excluir notas internas. |
| JRC-048 · Inserir comentários | `zendesk.comment.create` | `ticket`, `comment`, `visibility` | `extra.author` | Simulação · recibo · 403 visibilidade não permitida | Comprovar a visibilidade e um registro por evento. |
| JRC-049 · Anexar arquivo | `zendesk.attachment.add` | `ticket`, `file` | `comment`, `extra.fileName` | Simulação · recibo · 413 arquivo acima do limite | Conciliar falha entre o envio do arquivo e o vínculo. |
| JRC-050 · Finalizar ticket | `zendesk.ticket.close` | `ticket`, `resolution`, `status` | `extra.expectedRevision` | Simulação · recibo · 409 ticket já encerrado | Validar a transição final e o caso já encerrado. |

## Jira

Os tipos, estados, prioridades e permissões dependem do projeto. O adaptador precisa restringir consultas, inclusive quando o filtro JQL vier do desenho.

| Código e função | Operação | Campos exigidos | Opcionais | Adaptação e teste | Pendência de homologação |
| --- | --- | --- | --- | --- | --- |
| JRC-051 · Criar novo ticket | `jira.ticket.create` | `project`, `issueType`, `subject`, `description` | `priority`, `extra.requester` | Simulação · recibo · 422 campo obrigatório ausente | Validar projeto, tipo, campos obrigatórios e chave única. |
| JRC-052 · Listar projetos | `jira.project.list` | (`query` ou `page`) | `size`, `extra.category` | HTTP · lista · 403 projeto sem permissão de leitura | Exibir somente projetos liberados para a empresa. |
| JRC-053 · Tipos de tickets | `jira.issue_type.list` | `project` | `extra.query` | HTTP · lista · 404 projeto indisponível | Recarregar os tipos ao trocar de projeto. |
| JRC-054 · Listar status de ticket | `jira.status.list` | `project`, `issueType` | `extra.ticket` | HTTP · lista · 422 tipo incompatível com o projeto | Distinguir o estado atual das transições permitidas. |
| JRC-055 · Listar tickets | `jira.ticket.list` | `project` | `jql`, `page`, `size`, `extra.issueType` | HTTP · lista · 403 projeto restrito | Paginar o filtro sem expor projetos restritos. |
| JRC-056 · Checar ticket | `jira.ticket.get` | `ticket` | `extra.project` | HTTP · ticket · 404 chave inexistente | Resolver a chave no projeto correto e tratar chave ausente. |
| JRC-057 · Listar prioridades | `jira.priority.list` | `project` | `query`, `extra.issueType` | HTTP · lista · 404 prioridade indisponível | Conferir a prioridade no contexto e tratar remoção. |
| JRC-058 · Listar comentários | `jira.comment.list` | `ticket` | `page`, `size`, `extra.project` | HTTP · lista · 403 comentários restritos | Excluir comentários restritos ao usuário. |
| JRC-059 · Inserir comentário | `jira.comment.create` | `ticket`, `comment`, `visibility` | `extra.role` | Simulação · recibo · 422 restrição inválida | Conferir restrição de leitura e evitar comentário duplicado. |
| JRC-060 · Anexar arquivo | `jira.attachment.add` | `ticket`, `file` | `extra.project` | Simulação · recibo · 403 anexos desabilitados no projeto | Testar a associação e a política de anexos do projeto. |
| JRC-061 · Finalizar ticket | `jira.ticket.close` | `ticket`, `transition`, `resolution` | `extra.expectedRevision` | Simulação · recibo · 409 transição indisponível | Recusar transição indisponível e reler o estado final. |

## RD Station

Em 062, `format` aceita `text`, `email`, `phone`, `cpf` ou `cnpj`. O limite é de 1 a 100 tentativas, com 3 por padrão. A captura local usa a pergunta, o formato, a variável, as tentativas e a mensagem de erro. Só há mensagem de erro quando resta outra tentativa. O motor a envia literalmente, sem substituir variáveis. A última resposta inválida segue para **Falha**. O campo `remote` e os campos adicionais ficam fora da conversão. A criação do lead pertence a 063.

| Código e função | Operação | Campos exigidos | Opcionais | Adaptação e teste | Pendência de homologação |
| --- | --- | --- | --- | --- | --- |
| JRC-062 · Preparar dados do lead | `rdstation.lead.prepare` | `prompt`, `format` | `remote`, `attempts`, `error` | Captura local · válida, inválida e limite atingido | Conferir normalização e destino da captura sem cadastro externo. |
| JRC-063 · Criador de lead | `rdstation.lead.create` | `name`, `event`, `consent`, (`email` ou `lead`) | `extra.campaign` | Simulação · recibo · 409 identidade já cadastrada | Verificar consentimento e identidade antes de aceitar o registro. |

## GLPI

Cada operação exige `entity`. A autorização precisa ser verificada pelo serviço para a entidade e o solicitante em questão. Anexos exigem prova de associação ao chamado.

| Código e função | Operação | Campos exigidos | Opcionais | Adaptação e teste | Pendência de homologação |
| --- | --- | --- | --- | --- | --- |
| JRC-064 · Criar ticket | `glpi.ticket.create` | `entity`, `requester`, `subject`, `description` | `category`, `priority`, `team`, `extra.type` | Simulação · recibo · 403 entidade fora do escopo | Isolar os dados por entidade e confirmar o solicitante. |
| JRC-065 · Listar tickets | `glpi.ticket.list` | `entity`, (`requester` ou `status` ou `query`) | `page`, `size`, `extra.since` | HTTP · lista · 403 entidade não autorizada | Paginar por entidade e negar consulta fora do escopo. |
| JRC-066 · Checar ticket | `glpi.ticket.get` | `entity`, `ticket` | `extra.requester` | HTTP · ticket · 403 solicitante sem vínculo com o chamado | Validar o vínculo antes de revelar estado e responsável. |
| JRC-067 · Listar comentários | `glpi.comment.list` | `entity`, `ticket` | `page`, `size`, `extra.order` | HTTP · lista · 403 acompanhamento privado | Ordenar as interações e excluir acompanhamentos privados. |
| JRC-068 · Inserir comentários | `glpi.comment.create` | `entity`, `ticket`, `comment`, `visibility` | `extra.author` | Simulação · recibo · 403 visibilidade não permitida | Comprovar visibilidade e registro único. |
| JRC-069 · Anexar arquivo | `glpi.attachment.add` | `entity`, `ticket`, `file` | `extra.fileName` | Simulação · recibo · 422 documento sem vínculo com o chamado | Reconciliar falha após envio e verificar vínculo do documento. |
| JRC-070 · Listar grupos | `glpi.group.list` | `entity` | `query`, `page`, `size`, `extra.parent` | HTTP · lista · 404 grupo desativado | Excluir grupos inativos e de outra entidade. |
| JRC-071 · Finalizar ticket | `glpi.ticket.close` | `entity`, `ticket`, `resolution`, `status` | `extra.expectedRevision` | Simulação · recibo · 409 solução ainda aguarda aprovação | Validar solução, aprovação pendente e encerramento. |

## TOPdesk

Em 082, o adaptador precisa normalizar a resposta e confirmar a filial, a autorização e exatamente um solicitante antes de devolver sucesso. Ausência, ambiguidade ou acesso negado devem gerar erro 4xx sem dados pessoais. Nos dois formatos de retorno, o painel exige um exemplo com `count` igual a 1, `data.status` igual a `true`, referência preenchida e confirmação explícita dessa regra pelo autor. A projeção do HTTP verifica apenas os campos selecionados. A identidade e a unicidade continuam sob responsabilidade do adaptador.

| Código e função | Operação | Campos exigidos | Opcionais | Adaptação e teste | Pendência de homologação |
| --- | --- | --- | --- | --- | --- |
| JRC-072 · Criar ticket | `topdesk.ticket.create` | `branch`, `requester`, `subject`, `description`, `category` | `team`, `extra.priority` | Simulação · recibo · 422 categoria indisponível | Guardar a referência do serviço e confirmar a filial. |
| JRC-073 · Checar ticket | `topdesk.ticket.get` | `ticket` | `extra.requester` | HTTP · ticket · 403 solicitante sem vínculo com o chamado | Negar leitura sem vínculo com o solicitante. |
| JRC-074 · Listar tickets | `topdesk.ticket.list` | `branch`, (`requester` ou `status` ou `query`) | `page`, `size`, `extra.since` | HTTP · lista · 403 filial fora do escopo | Filtrar a operação permitida e testar página vazia. |
| JRC-075 · Listar categorias | `topdesk.category.list` | (`category` ou `query`) | `page`, `size`, `extra.branch` | HTTP · lista · 404 categoria indisponível | Conferir código, nome e remoção de categoria. |
| JRC-076 · Listar grupos de operadores | `topdesk.group.list` | `branch` | `query`, `page`, `size`, `extra.service` | HTTP · lista · 403 grupo de outra filial | Exibir somente grupos ativos do serviço e da filial. |
| JRC-077 · Inserir pedido | `topdesk.request.add` | `ticket`, `requester`, `request` | `extra.expectedRevision` | Simulação · recibo · 409 chamado alterado antes do pedido | Repetir o evento sem duplicar o pedido. |
| JRC-078 · Inserir anexo | `topdesk.attachment.add` | `ticket`, `file`, `visibility` | `extra.fileName` | Simulação · recibo · 415 tipo de arquivo não permitido | Conferir tipo, acesso e vínculo com o chamado. |
| JRC-079 · Listar interações do ticket | `topdesk.interaction.list` | `ticket` | `page`, `size`, `extra.order` | HTTP · lista · 403 interação de uso interno | Manter a ordem e ocultar notas da operação. |
| JRC-080 · Listar anexos | `topdesk.attachment.list` | `ticket` | `page`, `size`, `extra.requester` | HTTP · lista · 403 anexo sem acesso público | Excluir arquivos sem acesso e links privados. |
| JRC-081 · Atualizar status | `topdesk.ticket.update_status` | `ticket`, `status` | `comment`, `extra.expectedRevision` | Simulação · recibo · 409 estado alterado por outro operador | Revalidar a revisão e o estado após alteração concorrente. |
| JRC-082 · Validação solicitante | `topdesk.requester.validate` | `branch`, (`email` ou `requester`) | `extra.reference` | HTTP · solicitante único · 409 mais de um solicitante encontrado | Recusar zero ou vários resultados sem divulgar referências. |

## Conversão e tratamento de erros

As 25 consultas usam `POST` com `httpConfigVersion` igual a 2 e `retryAttempts` igual a 0. O corpo e a resposta têm limite de 32 KiB. O serviço autenticado deve permitir apenas a operação de leitura autorizada. O autor escolhe o modo e o prazo na revisão. Essas escolhas entram no nó HTTP ao confirmar.

| Retorno da consulta | Dados guardados | Saídas e limites |
| --- | --- | --- |
| **Objeto JSON completo** | Modo inicial. O Flow processa o objeto de sucesso com blocos de dados e admite até 20 mapeamentos, inclusive listas ou objetos. | Revise as saídas antigas, os erros HTTP e o tempo limite. Uma falha de leitura não substitui o resultado anterior. O adaptador deve enviar apenas conteúdo autorizado e devolver sucesso somente com resposta final. |
| **Somente campos selecionados · API v2** | A variável principal recebe o código HTTP. Cada um dos 1 a 16 caminhos distintos alimenta uma variável própria. Texto, número, booleano e nulo são aceitos. Cabeçalhos e corpo integral ficam fora da retomada. | Exige uma saída **Sucesso** e uma **Falha** sem retorno ao próprio bloco. Prazo de 100 a 30.000 ms, com 15.000 ms iniciais. Um 4xx confirmado, exceto 408, segue para **Falha** e limpa os campos selecionados. |

No modo selecionado, o POST recebe o tratamento conservador de uma escrita mesmo quando a operação é uma consulta. Um 202, 408, 5xx, JSON inválido, campo ausente ou valor composto impede a confirmação. No simulador, também ficam em espera o tempo limite e o resultado desconhecido. O motor não segue para Sucesso. As saídas de contingência apontam para um bloco de encerramento, mas uma operação pendente continua em revisão até haver decisão. Não reenviar por inferência.

## Exemplo sem rede · consulta de ticket pelo webhook do n8n

O cenário usa o **JRC-046** e dados inventados. Serve para conferir o contrato em papel ou no painel de prévia. O desenho do n8n segue o formato do [modelo de laboratório inativo](../operations/n8n-flow-lab.json), com **Webhook** em `POST` e retorno do primeiro objeto JSON do último nó. O modelo citado usa outro contrato de dados. Neste exemplo, o último nó só produziria a resposta sintética abaixo, sem consultar o Zendesk. Não há endereço, credencial, escuta ativa ou comando de envio.

**1. Requisição prevista.** O campo `bodyJson` do nó HTTP contém a serialização deste objeto. O Webhook receberia o conteúdo em `$input.first().json.body`. A credencial e a revisão ficam fora do corpo.

```json
{
  "schemaVersion": 1,
  "blockId": "JRC-046",
  "operation": "zendesk.ticket.get",
  "inputs": { "ticket": "LAB-046" },
  "extra": { "requester": "SOLICITANTE-TESTE" }
}
```

**2. Resposta fictícia.** No n8n, o último nó deve entregar um objeto de sucesso apenas para a operação e os dados previstos. Para conferir o mapeamento sem conexão, cole este objeto em **Resposta fictícia em JSON** e considere HTTP 200.

```json
{
  "data": { "reference": "LAB-046", "status": "aberto" },
  "count": 1
}
```

**3. Mapeamento.** Escolha o retorno de campos selecionados e informe `codigo_http` na variável principal. A configuração abaixo é parcial e deixa o bloco sem condições de publicação.

```json
{
  "httpConfigVersion": 2,
  "method": "POST",
  "responseMode": "selected",
  "target": "codigo_http",
  "responseFields": [
    { "path": "data.reference", "target": "referencia_ticket" },
    { "path": "data.status", "target": "situacao_ticket" }
  ],
  "timeoutMs": 15000,
  "maxResponseBytes": 32768,
  "retryAttempts": 0
}
```

| Retorno simulado | Resultado esperado no motor |
| --- | --- |
| 200 com o objeto acima | **Sucesso**. `codigo_http` vale 200, `referencia_ticket` vale `LAB-046` e `situacao_ticket` vale `aberto`. `count` não é copiado. |
| 403 por vínculo negado | **Falha**. `codigo_http` vale 403. As duas variáveis selecionadas são removidas. |
| 200 sem `data.status`, 202, 408 ou 503 | Aguardando confirmação, sem dados parciais ou nova tentativa automática. |

## Evidências e limites

- O [teste de consultas](../../apps/web/src/automations/ConnectorSupplierHttp.test.ts) percorre os 25 códigos no simulador do motor com nove eventos por consulta. Os casos usam dados comuns para verificar a projeção de zero e falso, a rota de erro e a retenção de resultados incertos. São testes do transporte lógico, sem validar regras de negócio do fornecedor. O arquivo também cobre as 46 sugestões de parâmetros e os limites das opções VTEX.
- O [teste do painel](../../apps/web/src/automations/ConnectorSupplier.test.tsx) verifica os 21 recibos simulados, a edição por instância, o checkout sem link, os textos da loja e a confirmação do solicitante do TOPdesk nos dois modos. O [teste da captura](../../apps/web/src/automations/ConnectorLead.test.ts) verifica o comportamento de erro e esgotamento no motor.
- O [conversor](../../apps/web/src/automations/connector-http.ts), o [contrato HTTP](../../packages/contracts/src/automation-http-query.ts), a [projeção](../../apps/api/src/modules/automations/http-projection.ts) e o [tratamento de incerteza](../../apps/api/src/modules/automations/http-effect.ts) delimitam o que o motor consegue comprovar. A [decisão sobre recibos](../adr/0017-flow-conectores.md) mantém as escritas reais bloqueadas.
- A aprovação local não comprova autorização da empresa, compatibilidade com uma instalação de n8n, atendimento pelo canal, execução pelo fornecedor ou recebimento de um retorno autenticado. Cada pendência da última coluna exige homologação separada.
