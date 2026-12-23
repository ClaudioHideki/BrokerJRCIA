# Conectores do Flow em homologação

A biblioteca abre cada bloco vazio. A opção **Revisar integração** no inspetor usa os campos da instância selecionada. Abrir a revisão, conferir os dados da requisição ou simular uma resposta não envia tráfego. O exemplo digitado fica na tela e não faz parte do rascunho.

| Cenário inicial | Blocos | Comportamento |
|---|---:|---|
| Consulta | 28 | Prepara um POST HTTP v2 e a leitura do retorno em JSON. Endereço, credencial e saídas de falha exigem revisão. |
| Ação com efeito ou custo | 29 | Permite revisar o corpo e simular a resposta. O disparo permanece bloqueado. |
| Conversão local | 4 | Pesquisa com quatro escalas, captura local de resposta e dois menus textuais. Os menus não enviam mídia. A captura não cria lead. |
| Transferência | 2 | Aguardam validação do destino, da posse da conversa e da volta ao bot. |

A contagem usa um exemplo por tipo. No JRC-017, Consultar é leitura e Indexar é uma operação adicional de escrita. Os 63 tipos do catálogo são diferentes das ocorrências nos diagramas de migração.

## Revisar um rascunho

1. Escolha uma função em Chatbot, preencha os campos e defina a variável de saída. Use apenas dados fictícios no ensaio.
2. Em uma consulta, inclua um caminho como `data.status` e uma variável como `situacao`. Em **Revisar integração**, use `{"data":{"status":"ok"}}` como resposta de exemplo. Um caminho ausente bloqueia a prévia do conjunto.
3. Confira as saídas e os avisos. A confirmação substitui um nó por blocos editáveis na mesma posição inicial. **Desfazer** recupera o rascunho. As ligações sem correspondência exigem revisão.
4. A consulta convertida continua incompleta. Somente um endereço HTTPS já autorizado para a empresa e uma credencial compatível podem preencher o editor HTTP. A conversão não salva nem publica o fluxo e não vincula caixas.

## Contrato do adaptador

O corpo tem `schemaVersion`, `blockId`, `operation`, `inputs` e, quando aplicável, `extra` e `options`. O limite no planejamento é de 32 KiB. A empresa, a credencial, o endereço de destino e a permissão precisam ser resolvidos no servidor. O adaptador deve validar a operação e o conteúdo renderizado para a empresa autenticada. Uma consulta aceita objeto JSON filtrado em 2xx. Falhas de negócio devem usar 4xx ou 5xx. Evite repassar cabeçalhos ou dados privados nas respostas. O motor pode reter o corpo ou os dados de falha em variáveis internas.

Para ações com efeito, a [decisão sobre recibos](../adr/0017-flow-conectores.md) descreve o ensaio de deduplicação. A barreira ainda precisa ser integrada à execução e conferida com o provedor de cada empresa. Uma ação sem recibo confirmado exige conciliação antes de qualquer nova tentativa.

## Evidência e repetição segura

- O teste `npm test -- tests/flow-connector-lab.test.mjs --maxWorkers=1` confere os tipos, a operação extra de indexação, o fluxo sintético de dois nós e os exemplos negativos.
- A função `buildConnectorLab` de [flow-connector-lab.mjs](../../scripts/operations/flow-connector-lab.mjs) gera um fluxo inativo com caminho exclusivo e um lote fictício. O teste manual usa apenas `/webhook-test/` com um único POST, sem redirecionamento ou repetição. A resposta precisa coincidir integralmente com `verifyConnectorBatch`, incluindo o identificador da rodada e a ordem. A chamada do Zero ao n8n validou 57 retornos e rejeitou duplicata, operação incorreta e campo extra. O fluxo de homologação permaneceu inativo. Nenhuma chamada foi encaminhada aos prestadores.
- No motor, 28 consultas passaram por oito cenários com mapeamento e 13 sem mapeamento. Houve 588 retomadas com transporte local simulado. Os testes cobrem respostas inválidas, timeout, campo ausente, lista, escalar, objeto, zero e falso.
- [flow-connector-lab.sql](flow-connector-lab.sql) destina-se exclusivamente ao PostgreSQL descartável do teste. Fica fora das migrações. O ensaio com dois escopos, oito reservas simultâneas e reabertura do pool confirmou uma execução por chave, conflito para dados diferentes, retenção de pendências e isolamento de linhas.
- O ambiente de atendimento não recebeu migração, dados de ensaio, mudança de fluxo ou vínculo de canal. Os testes por fornecedor e a transferência humana permanecem separados, com Sytel por último.
