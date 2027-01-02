# Receber mensagens de um segundo aplicativo da Meta

O endpoint opcional é `/v1/webhooks/meta/partner`. Use o segredo do aplicativo que controla as mensagens no portfólio de origem. Mantenha o segredo do aplicativo principal em seu campo atual. Os dois segredos de entrada abaixo pertencem exclusivamente à API. O modo e os escopos devem coincidir na API e no worker de mensagens.

| Campo | Conteúdo |
|---|---|
| META_PARTNER_APP_SECRET | Segredo do segundo app. Guardar no ambiente protegido. |
| META_PARTNER_VERIFY_TOKEN | Valor independente e aleatório para o desafio. Não usar o segredo do app. |
| META_PARTNER_SCOPE | organizationId/channelId/integrationId/inboxId/destinationRevision/wabaId/phoneNumberId/accountId |
| META_PARTNER_MODE | VERIFY permite conferir o desafio. LIVE admite POST após validação da assinatura e do escopo. |
| META_PARTNER_TRANSPORT_APP_ID | ID público do app responsável pelo transporte, distinto do app de cadastro. |
| META_PARTNER_TRANSPORT_SCOPE | Copiar exatamente o valor de META_PARTNER_SCOPE. A alteração de caixa ou revisão exige nova validação. |
| META_PARTNER_TRANSPORT_TOKEN | Credencial de serviço do aplicativo responsável, restrita à conta autorizada e disponível somente na API e no worker de mensagens. |

Quando o espelho ao vivo herda `worker` via `extends`, mantenha vazios nele o modo, os dois escopos, o aplicativo e o token do parceiro. Preserve `META_OBSERVER_GUARD`. Na prévia da configuração com todos os perfis, confirme que só `api` e `worker` podem receber a credencial e que os dois segredos de webhook ficam apenas em `api`. A troca da imagem, sozinha, não modifica as regras de herança do Compose.

## Preparação da saída

1. Confirmar o tipo e a origem da [credencial de serviço](https://developers.facebook.com/documentation/business-messaging/whatsapp/access-tokens/) com o administrador do portfólio. A consulta de permissões, sozinha, não distingue uma sessão pessoal de uma credencial de serviço. Nunca usar o token pessoal do explorador. Manter o vínculo principal do canal ativo.
2. Em VERIFY, manter a proteção de observação. Em **Verificar pendências**, conferir a aplicação, as permissões `whatsapp_business_messaging` e `whatsapp_business_management`, a presença do telefone conectado na conta e os papéis. O painel usa quatro consultas de leitura em lote. A consulta e a criação de modelos continuam na conta cadastrada pelo Broker. Uma autorização de gestão de modelos não habilita respostas.
3. Antes da troca, registrar o estado anterior e validar o contrato do lote com a credencial real. O resultado de papéis ainda pode estar pendente antes da atribuição na Meta. No modo LIVE, o receptor exige configuração de saída coerente e sem conflito de observação. A execução exige os papéis de serviço, marketing, utilidade, anúncios e transferência, sem observação. A prova positiva dura no máximo um minuto por processo. O vínculo no banco é conferido a cada resolução. Em reversão, bloquear primeiro os envios locais e descartar a prova em memória pela publicação declarativa da configuração anterior.
4. Se a consulta prévia ficar temporariamente indisponível, o registro admite nova tentativa segura apenas antes do envio. Um envio de resultado desconhecido exige conciliação de recibos. A integração permanece pendente até testar com a conta e a linha autorizadas.

## Retomada de um atendimento

Para configurar `JADE_REOPEN_TEMPLATE_JSON`, confirmar o identificador do modelo na WABA, o nome, o idioma, a referência `meta-db:` seguida do ID de cadastro da Meta e a revisão da credencial da conta da central. A revisão do destino e o ID do canal são campos diferentes. Manter a opção desligada até a aprovação do modelo de utilidade sem variáveis, com consentimento verificável, aceite humano assinado, transferência aplicada e última entrada real há pelo menos 24 horas. A resposta do cliente permite continuar a conversa. Testar consentimento desconhecido, recusa, aceite duplicado e resposta que chegou antes do disparo, sem transformar mensagem recebida em consentimento automático.

## Janela de publicação

Com todos os campos vazios a integração fica desligada. Inserir somente o segredo antecipadamente não cria uma rota. A tentativa de ativar um alvo simultaneamente em observação, transferência ou standby impede a inicialização. Verificar a configuração em réplica isolada antes de publicar.

1. Conferir em [funções do número](https://developers.facebook.com/documentation/business-messaging/whatsapp/conversation-routing/routing-roles/) o responsável atual. Registrar o endereço de entrega efetivo em cada aplicativo e a configuração a restaurar. A identidade do app e o controle do número são verificações distintas.
2. Testar o desafio em VERIFY. Nessa fase o POST devolve 503. Os testes de assinatura e do número devem usar eventos sintéticos no ambiente de teste. Uma entrada em lote de outra linha ou com outro campo é recusada integralmente.
3. Antes da virada, validar o transporte de saída, o download de mídia e a autorização do responsável com credencial do canal. Conferir o vínculo exato no JRC, o relógio do atendimento, a aprovação do destino, o funcionamento do Flow e as filas. Incluir um WAMID repetido com duas referências de áudio diferentes.
4. Conferir o destino de [webhook por telefone](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override/). Não alterar o endereço global do aplicativo nem a assinatura de toda a WABA para mudar só uma linha. Iniciar LIVE em janela controlada com um único emissor. Conferir entrada, áudio, resposta, recibos e passagem para humano. Verificar a permanência dos demais números e das chamadas no destino original.
5. Em caso de falha, retirar somente o número em teste da rota nova, restabelecer o endereço específico anterior e a proteção de saída. Conciliar os recibos e o proprietário das conversas em andamento antes de retomar. Não reenviar mensagens de resultado incerto.
