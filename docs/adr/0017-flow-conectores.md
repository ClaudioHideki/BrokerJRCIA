# 0017 · Revisão dos conectores e recibos isolados

Estado aceito para homologação.

## Contexto

Uma configuração pode se repetir no diagrama com parâmetros diferentes. Um POST com retorno incerto pode ter criado um chamado mesmo que o Broker não receba a confirmação. A identidade interna do item da fila existe antes do envio e permanece estável em uma recuperação.

## Decisão

Cada função tem um contrato e uma operação conhecida. O usuário pode revisar o corpo construído e os mapeamentos no rascunho. A conversão explícita conserva o histórico de edição e exige que o catálogo autorize todos os tipos gerados. A preparação de consultas não escolhe credencial, empresa ou endereço. As transferências e as escritas permanecem sem execução externa.

O laboratório de escrita usa uma chave derivada pelo servidor da empresa e do identificador persistido do item de saída. Uma reserva única é confirmada antes da chamada, em transação curta. A resposta precisa confirmar chave, operação, resumo do pedido e referência. Um recibo anterior é reaproveitado. Conteúdo divergente resulta em conflito. Pedidos incertos ou interrompidos permanecem bloqueados, sem expiração automática. A tabela não guarda corpo, contato ou credencial.

## Consequências

A proteção cobre uma mesma operação persistida. Outro item da fila tem outra chave. A deduplicação na origem, a resolução de autorização no servidor e o tratamento de recibos pelo fornecedor continuam necessários. O protótipo não é chamado pelos trabalhadores ativos e o SQL de laboratório não integra as migrações. A ativação depende de ensaio por destino e de uma política de conciliação para entregas desconhecidas. Ver [procedimento e evidências](../operations/flow-conectores.md).
