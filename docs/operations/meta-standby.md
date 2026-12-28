# Recepção passiva do WhatsApp oficial

O Broker usa o [webhook standby da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/standby/) apenas para observação. A propriedade da conversa continua com o provedor responsável. O Broker não transfere controle nem responde à cópia.

## Habilitação por linha

1. Publicar a mesma revisão na API e no worker geral. Manter `META_STANDBY_TARGET` vazio até validar o receptor. Não há alteração de esquema.
2. Confirmar que o canal Meta da organização está pronto, sem bot e sem vínculo de automação ativo. Conferir a conexão assinada e a revisão do destino aprovado. A caixa de API da central deve ser exclusiva dessa conexão e diferente da caixa direta.
3. Usar a credencial já salva para verificar `historyImportCapability` na conta e na caixa escolhidas. Exigir `jrc-history-import/1`, texto e criação silenciosa. Um 404 bloqueia o aceite. Não criar uma instância fictícia, mudar o provedor ou liberar envio para contornar a recusa.
4. Configurar na API uma única tupla `organizaçãoUUID/canalUUID/conexãoChatwootUUID/caixa/revisãoDoDestino/WABA/phoneNumberId` em `META_STANDBY_TARGET`. O identificador da caixa e a revisão são inteiros. O último campo é o ID da Meta, diferente do número de telefone. Escopo vazio ignora os eventos e escopo inválido impede a inicialização. Não registrar dados de clientes no repositório.
5. Confirmar autorização para a visibilidade de conversas e a assinatura no aplicativo. Validar o papel de observador da linha na Meta sem alterar a propriedade das conversas. A assinatura pode ter alcance maior que o filtro local. Não cadastrar outras linhas.
6. Com autorização para uma janela de teste, acompanhar uma entrada de um contato controlado. Verificar um evento, uma mensagem histórica, um trabalho silencioso concluído, um recibo remoto e nenhuma saída, tarefa de bot, nova fila ou conversa na caixa direta. A cópia fica no histórico, sem reabertura nem notificação ao agente. Conferir a entrega original no provedor.

## Comportamento e reversão

O mesmo WAMID usa a mesma chave por organização e canal. O evento normal tem prioridade no mesmo lote. Entre entregas separadas prevalece a primeira gravação. A cópia não abre a janela de resposta. O worker usa a identidade da mensagem do Broker para recuperar recibos e rejeita mudança da conta, caixa, canal ou revisão do destino. O protocolo remoto precisa ser idempotente.

Texto, botões e seleções entram como texto. Mídias entram como indicação do tipo e eventual legenda, sem download. Respostas de formulário recebem uma descrição. Identificadores de usuário sem telefone recebem uma chave opaca. O eco externo entra como histórico observado. Recibos atualizam esse eco sem criar envio. Não confundir a cópia de uma resposta externa com uma resposta enviada pelo Broker.

Antes de habilitar a coleta, definir a mesma tupla em `META_OBSERVER_GUARD` na API e no worker para bloquear saída e atendimento automático da linha. Confirmar que o receptor reconhece histórico observado e preserva a restrição de envio. Para homologação, limitar a entrada com `META_STANDBY_TEST_CONTACT` em dígitos com DDI. A limitação local não restringe o que a Meta pode entregar ao aplicativo. Não usar `META_HANDOVER_TARGET` na observação. Controle ativo requer outro aceite e confirmação de titularidade da conversa.

Para interromper a coleta, retirar `META_STANDBY_TARGET` e o filtro de contato da API. Preservar a proteção de saída enquanto a linha estiver sob responsabilidade externa. Reverter na Meta somente as permissões temporárias concedidas na janela. Conferir os trabalhos silenciosos pendentes antes de trocar o worker. Nunca transformar um trabalho histórico em mensagem ao vivo. Não reenviar mensagens em caso de recibo incerto.
