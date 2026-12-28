# Revisão local de respostas do n8n para o Flow

22/12/2026

O [ensaio de rede posterior](n8n-flow-lab.md) usa as mesmas decisões com dados sintéticos e um workflow independente. O resultado local abaixo corresponde à primeira etapa.

O módulo `apps/api/src/modules/automations/n8n-flow-review.ts` traduz as respostas observadas em decisões sem executar efeitos externos. `createN8nFlowReview` é uma instância descartável para um evento. `createHandoffStatusReview` representa uma transferência pendente. As duas funções são usadas em testes. Nenhum worker, webhook ou endpoint de produção chama este código.

## Limites de confiança

A origem da conversa define organização, canal, contato e mensagem. O servidor resolve o agente, o perfil e as filas permitidas. O indicador de autenticação vem de uma verificação independente, nunca do JSON de um usuário. O contrato do agente usa SIM e NAO. Campos de correlação devolvidos pelo n8n devem coincidir com os do evento. Só uma fila de um único perfil é aceita. Não copiar URLs, credenciais ou objetos opacos para a entrega.

Uma resposta pode propor texto, dois textos em ordem, espera, encerramento ou encaminhamento humano. Mudanças de grupo ou bot exigem uma rota interna revisada. A prévia humana carrega resumo e correlação mínimos. Não assume que o nome de um setor e o código de fila sejam equivalentes. Quando a resposta traz dois valores distintos a associação depende de um mapeamento aprovado. Um retorno ausente ou incerto não autoriza repetir efeitos.

O callback do n8n informa estado. Mensagem, recibo e encerramento do atendente têm outro contrato. O adaptador deve atribuir a correlação a partir da sessão durável do Broker. No ensaio, apenas a solicitação pendente correta aceita CONFIRMED, FAILED ou CANCELLED. Fila, timeout e HTTP 200 isolados pedem reconciliação. Uma entrega repetida na mesma instância é ignorada.

## Antes de ativar

1. Confirmar a operação de contexto observada separadamente dos cinco campos do atendimento. Conferir como a instalação recebe destino, contato e dados, inclusive a serialização do resumo.
2. Obter autorização e perfil isolado do IMBridge, contrato de retorno autenticado, resolução de fila e política de expiração. Testar o recebimento pelo agente, mensagem de volta, status e finalização. Preservar o fluxo atual.
3. Manter sessão, deduplicação, autorização e efeitos na transação do tenant com fila durável. Provar repetição concorrente, reinício após envio, falha após criação de chamado e nova consulta de efeito incerto. As proteções locais expiram junto com o processo.
4. Reproduzir com eventos sintéticos os casos de decisão sem atingir serviços comerciais. Verificar revogação, janela de mensagens, dados pessoais, redação de logs e a política de encaminhamento de cada organização.
5. Publicar uma integração do runtime somente após teste de retorno da fila de homologação e aceite por canal. Usar o controle de posse existente do Flow e preservar a integração do JRC Conversas.

## Verificação

`npm test -- apps/api/tests/unit/n8n-flow-review.test.ts apps/api/tests/unit/omnichannel.test.ts apps/api/tests/unit/handoff-rehearsal.test.ts apps/web/src/automations/ligo.test.ts --maxWorkers=1`

Resultado local de 49 testes aprovados, incluindo o ensaio com o transporte em memória de `createOmnichannelSession`. O teste cobre o núcleo de decisão e a simulação do contrato. Não houve conexão externa.
