# Protocolo canônico e encerramento de transferência interrompida

Estado: Aceita para ativação exclusiva na Branef, conforme autorização do usuário em 07/12/2026. Publicação, implantação e aceite físico são verificações separadas.

## Contexto

O protocolo pertence ao ciclo de atendimento no JRC. Construir um número no Broker ou reutilizar o de uma conversa anterior rompe a correlação com o chamado. Uma transferência antiga em UNKNOWN também pode impedir que o ciclo físico seja encerrado após a resolução no JRC.

## Decisão

- A primeira saudação opta explicitamente por `jrcAttendanceProtocolVersion: 1`. O executor lê o protocolo pela conexão existente, sem nova chave, e exige confirmação independente de conta, caixa, conversa, contato e atendimento aberto no JRC. Sem prova, aguarda; não fabrica número.
- A consulta HTTP ocorre fora da transação. Antes de enfileirar, revalidam-se lease, autorização, vínculo, credencial e revisão de controle. A chave idempotente continua sendo a do efeito; conteúdo já persistido prevalece após reinício.
- A recuperação de transferência interrompida exige `resolvedHandoffRecoveryVersion: 1` na entrada publicada. Só considera OPEN_DISPATCHED em UNKNOWN com lease expirado, anterior à observação autenticada de resolução e com todos os identificadores correlacionados. Uma nova consulta canônica deve confirmar a mesma resolução e o mesmo relógio remoto.
- A operação antiga passa a ACTION_REQUIRED com motivo HANDOFF_CYCLE_ENDED, mantendo fase, erro original e evidência de resolução no snapshot. Isso não afirma sucesso da requisição antiga, não a reenvia e não apaga a outbox incerta. O encerramento permite apenas um novo ciclo na próxima entrada.
- Transferências de atribuição incerta, escrita ou recibo pendente, atendimento humano atual, outra conta ou ausência de opt-in continuam bloqueando. Nenhuma categoria de inatividade é criada por esta decisão.

## Validação

Regressões: `attendance-protocol.test.ts`, `protocol-greeting.test.ts`, `automation-worker-handoff.test.ts`, `resolved-handoff-proof.test.ts` e PostgreSQL em `attendance-resolved-reentry.test.ts`. O laboratório também preserva a regressão do catálogo de ações sem definição de atributo. Ativar somente a configuração Branef após imagem verificada; os demais fluxos permanecem sem opt-in.

## Pesquisa recebida depois da resolução

A revisão encontrou que uma pesquisa nativa tardia era recusada pelo bloqueio de ciclo antigo. O opt-in nativeCsatAfterResolutionVersion=1 permite somente essa mensagem tipada, com observação autenticada, hash UTF-8 derivado na entrada e preservado após consumir a fila, escopo e credenciais atuais, lease vigente e texto idêntico. A pesquisa mantém o mapa e a chave idempotente antigos; não é tratada como resposta humana e não interrompe o novo bot. Jobs e mensagens sem prova continuam bloqueados. Isso exige atualizar a API que registra a prova e o worker que entrega a mensagem, além do executor de automação; manter os demais serviços nos digests existentes. A imagem atual de mensagens/API tem proveniência 0910063, ancestral da base 6a1f417.

RED PostgreSQL: a revisão de teste cf40970 reproduziu duas recusas CONVERSATION_SUPERSEDED; 25 cenários passaram. GREEN e aceite físico ainda dependem da nova CI e implantação.
