# Reentrada no vínculo permanente da BRANEF

## Histórico recuperado

O serviço de importação silenciosa do JRC confirma o identificador de cada mensagem sem executar o bot. Quando o último recebimento foi recuperado por essa via, a busca de rota exige o recibo oficial, o trabalho concluído, o mapeamento da mensagem e os dois registros de auditoria de recuperação. Uma tentativa de entrega ao vivo conflitante invalida essa via. A autorização de reentrada ainda exige uma leitura atual do protocolo encerrado no JRC. A seleção é da caixa inteira e não depende de uma lista de telefones.

## Vários vínculos anteriores

Contas com histórico anterior ao bloqueio de conversa única podem manter vários vínculos permanentes para um mesmo contato. Nesses casos, a consulta exige uma única rota com o mesmo contato e origem de todas as demais. A última entrada individual ao vivo do contato, anterior ao ciclo que está entrando, precisa ter recibo confirmado nessa rota. Uma rotação automática deve comprovar o sucessor, o antecessor arquivado e a liberação do controle na mesma conta, caixa e revisão. A seleção é repetida sob o bloqueio de canal. A confirmação atual de encerramento pelo JRC e as restrições da rotação continuam obrigatórias.

O teste PostgreSQL reproduz vínculos antigos, falta de auditoria, alteração da origem, tentativa incerta, registro manual e entrada posterior em outra conversa. Nenhum evento antigo recebe reenvio nessa mudança.

## Atualização de versão depois da rotação

Na ativação da v3, dois repasses já encerrados tinham observação aplicada e uma reentrada auditada. A verificação de troca de versão só reconhecia a chave anterior à rotação. Para o ciclo arquivado, exigir também a chave completa com o próprio UUID, controle anterior desvinculado, prova da mesma caixa e conversa, auditoria interna de rotação posterior à observação e sucessor individual do mesmo contato, canal e organização. Preservar o estado UNKNOWN e a exigência de conciliação se faltar alguma prova. O teste de integração cobre ausência de auditoria, conversa remota diferente e comprovação correta.

Em 23/12, a saudação de homologação ficou em conferência na etapa CREATE_CONVERSATION com um vínculo anterior e nenhuma tentativa de gravação da mensagem. O fluxo anterior já verificava o contato e movia o vínculo, mas somente após pedir a criação de uma conversa.

Para uma nova mensagem individual sem tentativa ou recibo e com o Broker no controle, consultar o vínculo reservado no escopo configurado. Validar política da caixa, contato, origem, estado resolvido e autorização atual de reentrada no JRC. Revalidar a propriedade, a revisão e o canal sob bloqueio. A rotação original ainda exige resolução autenticada do ciclo anterior e ausência de trabalho incerto. Gravar controle, mapa e progresso numa transação. Nenhuma chamada HTTP ocorre sob esse bloqueio. O espelhamento continua pelo caminho de recibo existente.

Sem vínculo prévio, permanece a abertura normal. Trabalho incerto, conversa ativa, contato divergente ou escopo diferente não recebem autorização para reutilização direta. A troca de versão conserva os dados e as mensagens dos ciclos anteriores.

Para os seis campos de documento e e-mail, o comando 0 ou voltar exige navegação habilitada, coleta v2 com instrução de retorno explícita, evento admitido e histórico de menu. Ele recupera as variáveis do último menu e descarta a entrada abandonada. Os campos de texto livre mantêm seu comportamento.

As regressões estão em permanent-reentry.test.ts nas suítes unitária e PostgreSQL e em automation-menu-back.test.ts. A publicação do Flow depende do reconhecimento dos menus antigo e novo no JRC. O contato de homologação deve estar encerrado antes do teste.
