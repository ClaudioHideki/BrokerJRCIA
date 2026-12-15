# Evolution e diagnóstico de conexão QR

## Registros do Broker

A base `7181bd0` já normalizava o evento autenticado `connection.update`, atualizava a instância e emitia `QR_CONNECTION_OBSERVED` após o commit. Essa telemetria depende do logger. A candidata P0/R05 também conserva a transição na tabela existente `audit_logs` como `QR_CONNECTION_TRANSITION`, inclusive se o logger estiver desabilitado. O campo `outcome=SUCCESS` indica o registro do fato. O estado do WhatsApp fica em `metadata.state`.

1. A API resolve empresa e canal, autentica o webhook e confere a instância e o vínculo do motor. O bloqueio da instância antecede o do canal.
2. No mesmo vínculo, depois de receber um horário de origem, a API ignora fatos anteriores, iguais ou sem data. Um novo vínculo validado inicia outra sequência. Antes da primeira data válida vale a ordem de chegada.
3. O primeiro fato do vínculo ou uma mudança de estado grava a atualização e a auditoria no mesmo comando SQL, dentro da transação da empresa. Um erro posterior desfaz ambos. Repetições aceitas do mesmo estado avançam o relógio sem gerar outra linha. Mensagens comuns não fazem essa gravação.
4. Após o commit, o observador continua recebendo cada fato aceito, inclusive repetições com data mais recente, com o campo adicional `committedAt`.

A política de inserção por empresa e as permissões originais da tabela permanecem. A gravação não cria permissão de consulta para o usuário da aplicação. Use apenas um leitor de auditoria autorizado com filtro de organização, instância, canal e intervalo. Não exporte o conteúdo do webhook.

## Interpretação

O diagnóstico registra provedor, IDs internos de canal e instância, identificador e geração do motor quando fornecidos pelo vínculo, estado, código numérico, motivo normalizado, data de origem e recebimento pelo Broker. Sem vínculo de frota, motor e geração ficam nulos. Não persistem telefone, WUID, endereço, chave da instância, token ou texto de erro livre. Os relógios de origem e de recebimento podem ter referências diferentes. Não subtraia um do outro para determinar atraso.

| Código em fechamento | Interpretação no adaptador |
| --- | --- |
| 401 | Logout |
| 403 | Acesso negado |
| 408 | Perda de transporte ou timeout, causa ambígua |
| 411 | Incompatibilidade multidispositivo |
| 428 | Transporte encerrado |
| 440 | Sessão substituída |
| 500 | Sessão inválida reportada pelo provedor |
| 503 | Provedor indisponível |
| 515 | Reinício solicitado pelo provedor |
| Outros inteiros de 400 a 599 | Código preservado, motivo desconhecido |
| Ausente, 200 ou inválido | Código nulo, motivo desconhecido |

Um HTTP 503 do webhook ou erro do PostgreSQL não constitui um fechamento do WhatsApp. Para investigar uma interrupção, confronte as transições do mesmo vínculo com os logs de admissão e a disponibilidade dos serviços. Uma nova abertura indica conexão observada. A causa da recuperação e o tempo de indisponibilidade física precisam de evidência adicional. A implementação não inicia reconexão, logout, limpeza ou pareamento.

## Evidências e próximos passos

- Regressão unitária reproduzida sem a inserção da auditoria. Após a mudança passaram 44 testes de `qr-connection-order.test.ts` e `qr-events.test.ts`, incluindo repetição, troca de vínculo, ordem, códigos desconhecidos e descarte de detalhes privados.
- A suíte PostgreSQL `qr-chatwoot-storage.test.ts` verifica a persistência da queda e da abertura, a rejeição de dados antigos ou duplicados e a reversão da transação sem telemetria. `qr-poll-fence.test.ts` cobre a disputa com a consulta de estado. Conferir o resultado da candidata no checkpoint de testes.
- Pendem contagem de tentativas de recuperação, observação física de sessão controlada, correlação com reinícios e avaliação da retenção antes da promoção. Este incremento não altera o esquema, as permissões ou os mecanismos de recuperação.
