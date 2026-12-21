# 0013 · Pesquisa após resolução e espera pelo menu

Proposta para homologação da BRANEF em 21/12/2026. Complementa as decisões sobre reentrada e pesquisa no chat.

Uma entrega incerta de outro contato impedia a reserva da pesquisa nativa. A pendência também podia reter o fechamento do próximo ciclo. Na medição de 94 segundos, a entrada aguardou cerca de 18 segundos até o processamento e o menu levou cerca de 42 segundos entre criação e confirmação. Ambos os textos tiveram uma tentativa.

## Decisão proposta

Permitir a reserva de uma pesquisa nativa no escopo exato de reentrada, somente com prova autenticada, conteúdo íntegro e resolução do mesmo ciclo. Para cada espelho incerto exigir outra conversa remota e outro contato local. Na criação de conversa exigir também outro contato e origem remotos, entrada individual identificada, falha única anterior ao envio e ausência de tentativa de espelhamento. Repetir a validação sob bloqueio do canal. Preservar a tarefa incerta e a deduplicação. Manter os impedimentos de reentrada para saídas ainda sem confirmação.

O processador de mensagens consulta trabalho elegível a cada 1,5 segundo após ter visitado a organização da sua partição. Só aceita o canal configurado com conta, caixa e integração correspondentes. As reservas de entrada e saída continuam unitárias, com as mesmas barreiras de ordem, consentimento e atendimento humano. A seleção da fila desativa a compilação JIT apenas na transação de reserva. Na falta local de vínculo para a saudação, o executor espera 2, 4, 8, 16 e depois 30 segundos. Falhas externas preservam a espera original.

## Operação

O Compose aceita `BRANEF_WORKERS_IMAGE` nos serviços `worker` e `automation-worker`, com a imagem da API como padrão. O escopo `BRANEF_PERMANENT_REENTRY_SCOPE` deve corresponder à organização, canal, integração, conta e caixa. Comparar o projeto em execução com o candidato antes da troca. Na reversão restaurar as referências anteriores e os escopos originais dos dois serviços, sem repetir envios ou alterar notas. A regra de inatividade de dez minutos permanece no JRC.

Verificar os testes de CSAT nativo, fila interativa, transferência e interpolação do Compose. Medir separadamente a chegada, a execução, a criação dos textos e a entrega no WhatsApp. Uma reserva local bem-sucedida ainda depende de confirmação do provedor.

Na validação com a fila real, uma pesquisa legítima permaneceu com zero tentativas. Com a compilação JIT desabilitada, a seleção isolada ainda excedeu 4,5 segundos. A mesma seleção terminou dentro desse limite ao manter a ordem explícita das junções. Por isso a reserva com trabalho disponível na organização configurada e a segunda verificação da pesquisa usam limites locais de reordenação de junções. A consulta parte do identificador UUID validado da observação e do vínculo da própria conversa. Os parâmetros do banco voltam ao padrão no término da transação. O prazo da reserva e as regras para entrega incerta continuam os mesmos.

No transporte genérico, uma entrada enfileirada antes da solução pode chegar ao JRC vários minutos depois. O Broker informa `jrc_broker_historical` apenas para a entrada do contato na configuração selecionada, com evento de solução aplicado ao mesmo ciclo, vínculo, conta, caixa e revisões. Tanto a mensagem quanto a entrada na fila precisam anteceder o primeiro fechamento confirmado. O JRC mantém a mensagem no histórico sem tratá-la como novo atendimento. O transporte nativo mantém o horário próprio. Mensagens novas, de saída e de outros escopos continuam no fluxo original.
