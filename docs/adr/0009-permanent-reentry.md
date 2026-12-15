# Reentrada em uma conversa permanente

Proposta para a Branef. Ativação pendente de CI e homologação.

O serviço de espelhamento encontrou um identificador remoto já reservado pelo ciclo físico encerrado. O índice único protege as respostas contra destinos ambíguos. A decisão 0006 continua como padrão.

A exceção exige BRANEF_PERMANENT_REENTRY_SCOPE no formato organização/canal/integração/conta/caixa, sem filtro de remetentes. Para uma entrada individual nova o worker relê o contato e valida a origem. Exige resolução autenticada no ciclo anterior e ausência de atribuição humana atual. A transação sob o bloqueio do canal preserva a associação histórica no identificador reservado e na auditoria, libera o controle anterior e move somente o vínculo ativo. Observações, mensagens e recibos permanecem no ciclo original. O JRC é a única fonte do protocolo.

Se houver dúvida, manter a entrega em conferência. Remover a opção impede novas transições. Não reverter vínculos que já receberam mensagens. Uma operação humana em andamento requer encerramento legítimo antes da próxima entrada. Conferir recebimento via JRC e protocolo do ciclo antes de qualquer nova tentativa.

A resolução do ciclo anterior não pausa o próximo bot quando a transição autenticada foi confirmada na transação. Uma reabertura manual exige BRANEF_REVIEWED_REENTRY_PAIR no formato UUID físico novo/ID remoto. Apenas nessa combinação sem agente e sem equipe aceitamos a evidência de resolução anterior à reabertura. O estado aberto ainda pausa a automação e exige retomada supervisionada. Remover a exceção após a conferência.
