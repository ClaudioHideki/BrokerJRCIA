# Processamento ao vivo da Branef

O worker existente usa BRANEF_REALTIME=1 e a autorização já configurada em BRANEF_PERMANENT_REENTRY_SCOPE. Não iniciar outro consumidor. A notificação local do PostgreSQL só acelera a consulta de disponibilidade. Não contém mensagem, telefone, token ou identificador. O timer continua como recuperação e o banco preserva as filas, recibos e a autoridade de atendimento.

A chamada rápida da central filtra a integração e exclui histórico nos dois seletores sob trava. Recuperação de leases, recibos e importações ficam com o ciclo geral. O mesmo processo compartilha a execução por empresa e a rotina de espelho não se sobrepõe. A rotina geral ainda pode terminar trabalho em curso antes de ceder o próximo ciclo. O worker de execução de automações mantém seu próprio intervalo.

Compilar com TypeScript 7 e executar os testes de branef-interactive e scripts/test-branef-realtime.mjs com Docker local. O patch compilado só é aplicável aos três hashes da imagem fixada em build.sh. Verificar depois os três hashes de saída. No Zero, instalar install.sql uma única vez com ON_ERROR_STOP, sem repetir uma instalação existente. O script swap.py recebe a imagem local da revisão. Ele usa a configuração do próprio worker em memória, prepara o substituto parado e aguarda a saída normal antes de iniciar o próximo. Verificar heartbeat, LISTEN, logs e entregas da caixa 13. Nunca reiniciar em paralelo o contêiner anterior.

Em caso de reversão, parar o novo worker com parada graciosa e conferir que saiu. Restaurar o nome e iniciar apenas o anterior. Executar remove.sql com ON_ERROR_STOP para retirar os avisos, sem atualizar mensagens. Os gatilhos usam NOWAIT, portanto uma tabela ocupada pode requerer nova tentativa. Não reapresentar tarefas UNKNOWN.

Para uma implantação posterior do Dokploy, preservar a imagem específica do serviço worker, a variável de ativação, os scripts de banco já aplicados e o limite atual do PostgreSQL. Não substituir a pilha inteira com esta branch de worker.
