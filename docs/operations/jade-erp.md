# Jade · contrato normalizado alternativo

Na Operadora a empresa é identificada apenas pelo CNPJ e o telefone é opcional. Esta página trata exclusivamente do contrato alternativo legado CPF_CNPJ. Para o modo direto CORE_V1 da Operadora, consulte [preparação da Jade](jade-migracao.md).

O Broker separa a identificação pelo telefone, a confirmação do documento e a autorização de uma ação financeira ou de suporte. Esta página descreve o contrato normalizado do Broker. A compatibilidade com cada fornecedor depende de um adaptador homologado. A exportação da Jade não comprova que o ERP já devolva o vínculo do telefone, a autorização de cobrança ou os recibos exigidos.

## Configuração do servidor

| Variável | Valor esperado |
| --- | --- |
| `JADE_NATIVE_CONFIG_JSON` | Objeto JSON estrito do escopo da Jade. Os campos de ativação constam abaixo. |
| `JADE_IDENTITY_KEY` | Segredo independente em base64 padrão de pelo menos 32 bytes aleatórios depois de decodificado. API e worker precisam da mesma chave. Forneça pelo cofre do ambiente. |

O servidor verifica os campos de `JADE_NATIVE_CONFIG_JSON` contra o fluxo e o destino da empresa antes de ativar a Jade.

| Propriedades | Conteúdo |
| --- | --- |
| `organizationId`, `channelId`, `automationId`, `integrationId` | UUIDs do Broker para a empresa, canal oficial, automação e integração JRC Conversas. |
| `version`, `accountId`, `inboxId`, `destinationRevision` | Inteiros positivos da versão publicada e do destino autorizado. |
| `teams` | Objeto com `team_support`, `team_billing` e `team_sales`. Cada valor é o ID inteiro positivo de uma equipe distinta no JRC Conversas. |
| `publicOrigin`, `documentOrigin` | Origens HTTPS canônicas públicas do formulário do Broker e da entrega de documentos, respectivamente. Sem caminho, porta padrão explícita, query, fragmento ou barra final. |
| `profiles` | Objeto dos oito perfis de integração detalhados abaixo. |

A origem `publicOrigin` deve atender GET e POST em `/v1/jade/identity` na mesma origem. O fragmento do link é privado. Evite encurtadores, prévias externas, redirecionamentos e rastreamento de URLs. Desative o registro dos corpos dessas requisições no proxy e nos adaptadores.

O fluxo envia ao cliente somente referências de protocolo ou documento com uma letra ou dígito ASCII inicial e até 95 letras, dígitos, hifens ou sublinhados adicionais. Para segunda via, a entrega em `documentOrigin/<reference>` precisa verificar o destinatário autorizado e limitar a validade do acesso. Como o identificador fica no recibo para deduplicação, ele precisa ser opaco e não pode dar acesso ao documento por si só. Se o fornecedor fornecer apenas uma URL com autorização embutida, mantenha o encaminhamento humano ao Financeiro até adequar a entrega.

O objeto `profiles` tem exatamente as oito chaves da tabela de operações abaixo. Cada valor contém somente estes três campos.

| Campo | Formato |
| --- | --- |
| `url` | URL HTTPS já validada do adaptador da operação, sem credenciais, query, fragmentos ou variáveis do Flow. A origem precisa constar em `allowedOrigins` da credencial. |
| `credentialId` | UUID da credencial ativa na empresa, do tipo `BEARER`, `BASIC` ou `HTTP_HEADER`. Para cabeçalho personalizado, aceite apenas `Authorization`, `Api-Key` ou nomes com prefixo `X-`. |
| `credentialRevision` | Inteiro positivo, igual à revisão aprovada da credencial. Após rotação, revalidar o destino e a revisão. |

O servidor seleciona a operação e as credenciais. A IA e o formulário não podem definir destinos. Um conjunto incompleto de perfis bloqueia o adaptador. Antes de trocar a chave de identidade, drene os links ativos e reconcilie tentativas pendentes. Os resumos criptográficos usados para os links e para a deduplicação dependem dessa chave.

## Contrato HTTP normalizado v1

Cada consulta usa POST em HTTPS, JSON UTF-8, com prazo de 5 segundos, até 16 KiB de requisição e 32 KiB de resposta, sem redirecionamentos nem repetição automática. O adaptador responde com HTTP 2xx e um objeto JSON. Entrada e resposta contêm obrigatoriamente `version` igual ao número `1`, `requestId` UUID novo da chamada, `organizationId` UUID da empresa e `operation` igual à chave do perfil. O servidor compara os quatro campos com a consulta original.

Todas as respostas exigem `customerRef`, uma referência opaca de cadastro. As seis operações após a verificação também enviam `customerRef` na entrada. O adaptador deve mapear o cadastro do Bem-te-vi para o correspondente no KSYS antes de devolver essa referência consistente. Não use nome, telefone, CPF ou CNPJ como referência. Identificadores de cadastro, cobranças e recibos admitem de 1 a 96 caracteres, iniciam com letra ou dígito ASCII e aceitam também ponto, sublinhado, dois-pontos e hífen nas demais posições.

| Perfil | Entrada adicional | Resposta adicional obrigatória |
| --- | --- | --- |
| `IDENTIFY` | `sender` | `unique: true`, `authorized: true`, `registeredSender`, `billingAuthorized` booleano |
| `VERIFY` | `sender`, `document` | Todos os campos de `IDENTIFY`, mais `documentVerified: true` e `registeredDocument` |
| `BTV_FIND_CLIENT` | Nenhuma | `found: true` |
| `BTV_GET_CLIENT_CONTEXT` | Nenhuma | `billingAuthorized: true` e `chargeRefs` com até 100 referências distintas |
| `BTV_SECOND_COPY` | `chargeRef` | `confirmed: true`, `chargeRef` idêntica à solicitada e `reference` do recibo |
| `KSYS_FIND_CLIENT` | Nenhuma | `found: true` |
| `KSYS_CHECK_TICKET_DUPLICATE` | `subject` de até 180 caracteres | `duplicate` booleano. Somente aqui `reference` é opcional. |
| `KSYS_CREATE_TICKET` | `subject` e `description` de até 2.500 caracteres | `confirmed: true` e `reference` do chamado |

Os campos são estritos. Um ID divergente, campo inesperado ou autorização ambígua impede a confirmação. O adaptador consulta a fonte oficial antes de preencher `registeredSender`, `registeredDocument`, `unique`, `authorized` e `billingAuthorized`. Copiar os dados recebidos para a resposta permitiria uma falsa validação. O telefone é uma string canônica com DDI e dígitos, sem sinal de mais. O documento fica restrito à submissão e à comparação com o ERP.

## Como o atendimento volta ao Flow

1. O worker confere a empresa, o canal, a conversa, o ciclo, a execução, a espera, o propósito e o remetente atuais. A consulta `IDENTIFY` deve localizar um único cadastro autorizado para esse telefone. Cobrança exige autorização financeira explícita.
2. O link dura até dez minutos. O GET de prévia não consome o token. O formulário remove o fragmento do histórico e envia o token e o documento por POST na mesma origem. O primeiro envio válido no protocolo consome o link, mesmo quando o documento falha.
3. O Broker valida os dígitos do documento e exige que `VERIFY` confirme o mesmo cadastro e telefone. Em caso de divergência, a espera ativa recebe uma negativa. Se o vínculo mudou ou expirou, o resultado não retoma a conversa. A expiração da espera deve oferecer atendimento humano.
4. A migração `0106_jade_identity.sql` cria desafios, resultados e recibos com isolamento por empresa. A referência verificada expira junto com o desafio. A retomada e a gravação do resultado usam a mesma transação.
5. Antes de emitir uma segunda via ou abrir chamado, o worker deve confirmar o consentimento da mensagem do cliente para aquela ação específica. Use o UUID da mensagem como `confirmationId`. O Broker reconfirma o vínculo da cobrança ou exige uma resposta explícita `duplicate: false` para o chamado.
6. O envio de escrita leva `Idempotency-Key`. O adaptador deve respeitar a chave e oferecer consulta por recibo para reconciliação. O Broker persiste a reserva antes de enviar. Um recibo válido permite recuperar o resultado. Tentativas `PENDING`, `UNKNOWN` ou `CONFLICT` exigem investigação antes de qualquer ação manual.

## Retomada após aceite humano

A variável `JADE_REOPEN_TEMPLATE_JSON` é opcional. Sem ela, o evento de aceite não envia modelo. Ative somente após conferir a origem oficial do canal, as equipes e o modelo na conta de WhatsApp correta. O JSON exige exatamente estes campos.

| Campo | Valor |
| --- | --- |
| `templateId` | ID numérico da Meta como string. |
| `name` | Nome aprovado do modelo. |
| `language` | Idioma exato publicado, por exemplo `pt_BR`. |
| `credentialReference` | Referência da credencial Meta já vinculada ao canal oficial. Nunca inserir o token de acesso. |
| `credentialRevision` | Inteiro positivo da revisão autenticada da credencial do JRC Conversas. |

A configuração da caixa e do relógio da janela exige que os mesmos identificadores estejam vinculados nos dois sistemas.

| Sistema | Variável | Formato |
| --- | --- | --- |
| Broker, worker de mensagens | `JRC_META_API_CLOCK_SCOPE` | `organizationId/channelId/integrationId/accountId/inboxId`, usando os valores exatos do escopo. |
| JRC Conversas | `JRC_META_API_INBOX` | `accountId/inboxId` da caixa do tipo `Channel::Api`. |
| JRC Conversas | `JRC_META_API_WEBHOOK_URL` | URL HTTPS da caixa já vinculada, com o caminho `/v1/integrations/chatwoot/<integrationId>/events`. O segredo de assinatura fica associado ao canal. |

O JRC exclui conversas de observação e atribuições por token. O evento contém o `display_id` da conversa, ID de entrega UUID e hora UTC do aceite. O Broker verifica o horário da assinatura e o HMAC-SHA256 do horário seguido de ponto e do corpo original. Preserve os cabeçalhos `X-Chatwoot-Timestamp`, `X-Chatwoot-Signature` e `X-Chatwoot-Delivery`.

O evento assinado `jrc_human_accepted` parte do aceite individual pelo próprio atendente. O Broker exige o canal da Jade, a empresa, a conta, a caixa e o time do encaminhamento confirmado. Confere a participação do agente no time e na caixa, consulta a conversa atual no JRC Conversas e só então verifica novamente o estado no banco. Se o aceite chegar antes da atualização de controle humano, o Broker devolve HTTP 409 para que a central repita a entrega assinada.

O modelo deve ser da categoria `UTILITY`, estar aprovado e não exigir variáveis. O cliente precisa ter consentimento `OPTED_IN` e não pode estar suprimido. A última entrada real do atendimento precisa ter pelo menos 24 horas no momento do aceite. Uma nova mensagem durante a verificação impede o envio. Eventos simultâneos ou reatribuição da mesma sessão compartilham a chave de idempotência. A inclusão na fila do Broker é uma etapa anterior à entrega pela Meta.

## Homologação antes do corte

Verifique um cadastro sintético autorizado, um sem permissão financeira, outro ambíguo e uma tentativa de uso cruzado entre empresas. Simule a queda após o envio de uma escrita e confirme que outra tentativa não faz um segundo envio. Confira também um atendimento expirado, uma troca de equipe e um documento divergente.

As suítes locais em `apps/api/tests/unit/jade-identity*.test.ts` e `apps/api/tests/integration/jade-identity.test.ts` exercitam contratos e concorrência com dados sintéticos. A implantação exige validar o adaptador real, a correspondência dos cadastros e os recibos. Mantenha o roteamento atual até a validação ponta a ponta.
