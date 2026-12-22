# 0014 | Imagem comum e reservas do Broker

Em 22/12/2026, o Broker executava versões diferentes da API, da automação, da entrega e dos dois processadores de espelho. Preservar no mesmo código as revisões 56458c2, c2296b4, 1b01fd1 e 1ccf9ba. Compilar o backend uma vez para todos os processos compatíveis. O painel web, o Rails, o NICO e a Evolution têm empacotamento próprio. Os scripts de banco já aplicados no Zero não são parte da inicialização da imagem.

Na reserva por integração fixa, verificar a conexão uma vez e avaliar a elegibilidade completa na seleção ordenada do trabalho sob bloqueio. Manter o controle por organização, a identidade, os recibos, as pausas, as tarefas incertas e a prioridade da primeira tarefa. Filas vazias podem ceder antes de bloquear o canal. O seletor geral continua avaliando as integrações possíveis.

Na saudação, apenas uma leitura de protocolo inválida e segura da caixa configurada da BRANEF admite nova consulta a partir de um segundo. Cada tentativa revalida o contexto, o prazo e a autoridade. O intervalo dobra até 30 segundos. A regra não cobre operações de escrita ou entregas ambíguas. A transferência continua esperando os espelhos que podem alterar a revisão.

O contrato do Compose deixa a notificação desativada por padrão. Preservar a configuração da instalação, as versões em execução e uma referência para reversão por serviço. Substituir processos em sequência com parada graciosa, sem dois consumidores da mesma função. Antes de cada troca conferir o escopo, o estado de processamento e a compatibilidade de esquema. Comparar bloqueios e recibos com o estado anterior. A atualização da imagem não autoriza reabrir tarefas incertas.

As regressões estão em `individual-mirror-lane.test.ts`, `protocol-greeting.test.ts`, `automation-worker-handoff.test.ts` e `dokploy-compose-config.test.mjs`. A publicação e o aceite operacional dependem dos resultados da revisão gerada.
