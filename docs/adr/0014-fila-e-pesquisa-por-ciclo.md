# 0014 · Espelhamento, fila de atendimento e pesquisa por ciclo

Proposta em 21/12/2026. Complementa as decisões 0010 e 0013.

## Contexto

As varreduras de outros serviços atrasaram a execução da URA e a cópia das mensagens. Uma entrada antiga espelhada após a resolução pode gerar um segundo protocolo remoto. O teste com dois identificadores de convite comprovou dois envios no mesmo ciclo físico.

## Decisão proposta

Usar o vínculo configurado de organização, canal, integração, conta e caixa. Iniciar verificações adicionais somente após a visita do processador autorizado à organização. O disparo da URA e do espelho considera trabalho recente, de até 30 minutos. A varredura ordinária continua responsável por todas as idades. Cada temporizador aguarda o fim da operação e compartilha a chamada em andamento com a varredura correspondente. Os bloqueios, a autoridade e a ordem continuam no fluxo habitual.

Quando só há espelhos vencidos, evitar planejar as provas exclusivas das respostas. Confirmar a ausência de respostas pendentes nas duas seleções. Conservar as provas exigidas para espelhos e confirmações de mensagens humanas, a ordem e as barreiras para entregas incertas.

Na primeira publicação, a espera entre perguntas continuou alta. A cada entrada o Broker confere o encerramento do ciclo anterior e a existência de envios humanos pendentes. Em PostgreSQL local com um contato sintético, a consulta de ciclo individual, a varredura de ciclos e a consulta de envio anterior levaram de 71 a 209 ms com a configuração padrão. Com a compilação JIT desativada e a ordem declarada de junções preservada, as três consultas levaram de 5 a 8 ms. A amostra local serve para orientar o ajuste. O tempo de entrega precisa ser verificado no canal.

Reutilizar a configuração da prova de pesquisa antes dessas duas verificações, na organização configurada. A configuração vale até o fim da transação. Manter as condições SQL, as verificações sob bloqueio e o isolamento das demais organizações.

No atendimento individual com coleta válida e destino de equipe da versão 1, gravar uma mensagem de encaminhamento antes da transferência. Usar a mesma transação e fila ordenada. O texto não inclui dados pessoais, posição, prazo ou confirmação de atribuição. A transferência continua aguardando a entrega dos textos anteriores.

Para convites de pesquisa no chat, validar a origem e a autorização antes de verificar o envio já registrado sob bloqueio do canal. Conferir conversas local e remota, ciclo, destino e revisões. Reutilizar a mensagem anterior e manter o primeiro vínculo que receberá a nota. Uma nova conversa física pode receber outra pesquisa. Preservar o tratamento das pesquisas por link.

## Resposta recebida durante o espelhamento

Na segunda publicação, uma resposta foi admitida enquanto a cópia da entrada anterior aguardava confirmação. O controle suspendeu o consumo como previsto. Depois da confirmação, a espera de mensagem sem prazo interno continuou parada até chegar outra entrada.

Na verificação periódica da URA, localizar o primeiro texto pendente da pergunta ainda aberta. Exigir conversa individual ativa, mesmo canal, versão, integração, conta, caixa e identificador de espera. Limitar o texto aos últimos dez minutos e à pergunta corrente. Preservar a ordem de bloqueio de canal, execução, espera e evento. Reutilizar a rotina normal de promoção com a conferência de autoridade. Não criar nova mensagem, não reproduzir a entrada e não contornar bloqueios de atendimento humano ou de entrega incerta.

Na saudação, usar a espera curta existente quando a inicialização ou a confirmação da caixa ainda impedir a consulta do protocolo durante a verificação local. A autorização continua obrigatória antes da leitura remota e antes do envio. Preservar o tratamento normal de destino indisponível, mudança de autoridade, atendimento humano e falhas remotas.

## Transferência com cópia em curso

Uma mensagem copiada durante a leitura do contexto pode alterar a revisão usada no comando de abertura. Na homologação, uma gravação coincidiu com uma recusa HTTP 409. O código da resposta por si só não identifica o motivo da recusa.

Antes de reservar a transferência da BRANEF e ler a revisão, conferir se há cópias ativas de mensagens do cliente ou da automação na mesma conversa, canal e integração. Restringir a verificação ao vínculo completo configurado, ignorar importações de histórico e manter o prazo de dois minutos contado desde a criação do pedido. Enquanto houver cópia em andamento, reavaliar a cada dois segundos. Ao vencer o prazo, registrar falha para intervenção. Preservar as verificações de autoridade e as regras de entrega incerta. Nunca repetir automaticamente um comando já despachado por causa dessa espera.

## Verificação e reversão

Reproduzir com banco descartável, duas mensagens do JRC e uma resposta sintética. Verificar isolamento, ordem do aviso, espera por entrega, reentrada e recuperação de recibos. Em homologação, medir do recebimento até a entrega e até o registro no JRC. Conferir o convite físico sem atribuir nota de teste ao atendente.

O custo adicional é a consulta periódica quando o vínculo está ativo. Acompanhar a carga, o atraso, as filas e as reinicializações. A reversão usa a referência anterior dos dois processadores. Não há migração de banco nem reenvio de mensagens.
