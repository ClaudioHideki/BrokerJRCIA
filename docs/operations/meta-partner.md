# Receber mensagens de um segundo aplicativo da Meta

O endpoint opcional é `/v1/webhooks/meta/partner`. Configure as variáveis somente na API. Use o segredo do aplicativo que controla as mensagens no portfólio de origem. Mantenha o segredo do aplicativo principal em seu campo atual.

| Campo | Conteúdo |
|---|---|
| META_PARTNER_APP_SECRET | Segredo do segundo app. Guardar no ambiente protegido. |
| META_PARTNER_VERIFY_TOKEN | Valor independente e aleatório para o desafio. Não usar o segredo do app. |
| META_PARTNER_SCOPE | organizationId/channelId/integrationId/inboxId/destinationRevision/wabaId/phoneNumberId/accountId |
| META_PARTNER_MODE | VERIFY permite conferir o desafio. LIVE admite POST após validação da assinatura e do escopo. |

Com todos os campos vazios a integração fica desligada. Inserir somente o segredo antecipadamente não cria uma rota. A tentativa de ativar um alvo simultaneamente em observação, transferência ou standby impede a inicialização. Verificar a configuração em réplica isolada antes de publicar.

1. Conferir em [funções do número](https://developers.facebook.com/documentation/business-messaging/whatsapp/conversation-routing/routing-roles/) o responsável atual. Registrar o endereço de entrega efetivo em cada aplicativo e a configuração a restaurar. A identidade do app e o controle do número são verificações distintas.
2. Testar o desafio em VERIFY. Nessa fase o POST devolve 503. Os testes de assinatura e do número devem usar eventos sintéticos no ambiente de teste. Uma entrada em lote de outra linha ou com outro campo é recusada integralmente.
3. Antes da virada, validar o transporte de saída, o download de mídia e a autorização do responsável com credencial do canal. Conferir o vínculo exato no JRC, o relógio do atendimento, a aprovação do destino, o funcionamento do Flow e as filas. Incluir um WAMID repetido com duas referências de áudio diferentes.
4. Conferir o destino de [webhook por telefone](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override/). Não alterar o endereço global do aplicativo nem a assinatura de toda a WABA para mudar só uma linha. Iniciar LIVE em janela controlada com um único emissor. Conferir entrada, áudio, resposta, recibos e passagem para humano. Verificar a permanência dos demais números e das chamadas no destino original.
5. Em caso de falha, retirar somente o número em teste da rota nova, restabelecer o endereço específico anterior e a proteção de saída. Conciliar os recibos e o proprietário das conversas em andamento antes de retomar. Não reenviar mensagens de resultado incerto.
