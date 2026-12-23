# Flow · Caminhos e contexto de fila

A análise é isolada. Usa um mapa por bot, sem nomes de clientes, mensagens, URLs ou credenciais no pacote de execução. Nenhum destes testes publica a automação.

## Verificações

O script `scripts/operations/flow-route-review.mjs` percorre as ligações desenhadas, entra no grupo pelo identificador e acompanha saltos explícitos. Uma ligação desenhada é tratada como possível mesmo quando depende de uma resposta. Uma entrada externa ou um redirecionamento ainda sem destino não pode ser inferido. Não há descarte automático de nós desconectados.

Na revisão de referência, seis bots somam 46 diagramas, 785 nós, 749 ligações e 20 saltos explícitos. Entre os 39 pontos de decisão e três contextos de fila, dez têm caminho desde o início e 32 não tiveram um caminho identificado. As três referências de contexto apontam para o IMBridge e têm uma saída para atendimento humano cada. Nenhuma tem uma ligação de entrada identificada.

As saídas de menu exigem uma associação única por identificador. A ordem das ligações, o nome repetido do bloco e a proximidade no desenho são insuficientes. Três redirecionamentos homônimos têm dois candidatos cada. Seis trocas de bot exigem confirmar o destino e o escopo de atendimento. Um início isolado precisa de uma entrada verificada antes de publicar.

Quatro condições de horário foram examinadas minuto a minuto. Na regra de saída antes de 09h ou depois de 18h, sobram 541 minutos sem essa saída. Nas três regras de fila com hora superior a 09h ou inferior a 18h, qualquer minuto satisfaz pelo menos uma condição. Com conjunção estrita são 539 minutos e os extremos ficam de fora. Confirmar o operador, fuso, dias úteis, exceções e o destino alternativo. Nenhum calendário foi escolhido para os clientes.

## Retorno de fila

O NICO mostra etapas de reserva e conferência do turno e da transferência antes da resposta ao bot. O ensaio local usa uma reserva fictícia de empresa, caixa, sessão, fila, solicitação e operação. Exige escopo correspondente, ignora confirmação repetida, separa espera de confirmação e deixa uma resposta incerta em conciliação. Uma confirmação tardia coerente libera uma única continuação simulada. A recusa interrompe o percurso.

A simulação não comprova o contrato nem a entrega do fornecedor. O estado em memória dura uma execução. Uma ativação precisará de autenticação, persistência, conferência de concorrência, trilha de auditoria e uma rota de retorno do atendimento confirmada. A Sytel permanece para a última etapa.

## Reprodução

Execute `npm test -- tests/flow-route-review.test.mjs tests/flow-callback-lab.test.mjs` para as verificações sintéticas. A revisão da topologia deve ser refeita se um rascunho mudar. Mantenha os dados de origem fora do Git e use uma execução sem rede no Zero.
