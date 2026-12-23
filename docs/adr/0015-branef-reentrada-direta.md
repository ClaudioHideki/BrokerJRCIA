# Reentrada no vínculo permanente da BRANEF

Em 23/12, a saudação de homologação ficou em conferência na etapa CREATE_CONVERSATION com um vínculo anterior e nenhuma tentativa de gravação da mensagem. O fluxo anterior já verificava o contato e movia o vínculo, mas somente após pedir a criação de uma conversa.

Para uma nova mensagem individual sem tentativa ou recibo e com o Broker no controle, consultar o vínculo reservado no escopo configurado. Validar política da caixa, contato, origem, estado resolvido e autorização atual de reentrada no JRC. Revalidar a propriedade, a revisão e o canal sob bloqueio. A rotação original ainda exige resolução autenticada do ciclo anterior e ausência de trabalho incerto. Gravar controle, mapa e progresso numa transação. Nenhuma chamada HTTP ocorre sob esse bloqueio. O espelhamento continua pelo caminho de recibo existente.

Sem vínculo prévio, permanece a abertura normal. Trabalho incerto, conversa ativa, contato divergente ou escopo diferente não recebem autorização para reutilização direta. A troca de versão conserva os dados e as mensagens dos ciclos anteriores.

Para os seis campos de documento e e-mail, o comando 0 ou voltar exige navegação habilitada, coleta v2 com instrução de retorno explícita, evento admitido e histórico de menu. Ele recupera as variáveis do último menu e descarta a entrada abandonada. Os campos de texto livre mantêm seu comportamento.

As regressões estão em permanent-reentry.test.ts nas suítes unitária e PostgreSQL e em automation-menu-back.test.ts. A publicação do Flow depende do reconhecimento dos menus antigo e novo no JRC. O contato de homologação deve estar encerrado antes do teste.
