# Jade nativa na Operadora · preparação e reversão

**Candidata de homologação, com ativação bloqueada.** O canal permanece com o provedor atual. Não remover a assinatura, transferir controle ou disparar uma mensagem para provar a instalação. A entrada no Broker, a entrega no JRC e a resposta pelo número oficial precisam de provas independentes.

## Homologação sem gravação nos fornecedores

### Encaminhamento por equipe

Na publicação e no vínculo, confira separadamente as permissões dos times e a configuração do servidor. O atalho de vínculo pela caixa usava a verificação comum de transferência sem conferir o escopo nativo da Jade. Agora a ativação confere a raiz e os subfluxos visitados antes de trocar o responsável pelo canal. O erro `JADE_NATIVE_SCOPE_REQUIRED` (409) pede revisão da empresa, canal, versão, destino, três times, identificação, ERP e voz. Corrija o escopo antes de tentar de novo. Não remova o responsável anterior para resolver esse aviso.

A regressão `apps/api/tests/unit/jade-handoff-binding.test.ts` cobre o vínculo sem configuração na raiz e em subfluxo e a continuidade do HTTP comum. A validação local reutiliza os grafos lidos na transação. Ela não envia mensagens, não chama fornecedores e não comprova a disponibilidade das equipes no atendimento real.

No laboratório, testar um orçamento de cinco ramais e um pedido explícito de contato com o Comercial. Um pedido com detalhes deve avançar sem repetir a pergunta. Para um interesse vago, informar o serviço na segunda mensagem. Verificar também recusa de transferência e pedido de horário. O laboratório indica a equipe e termina a simulação sem executar um handoff físico.

No executor nativo, conferir os testes de `jade-native-package.test.ts` com o grafo vigente. Eles cobrem a resposta com nome do time após indisponibilidade da IA, a troca de equipe durante o detalhamento comercial e o respeito ao expediente. Conferir a política da integração e os IDs da conta, caixa e equipes no ambiente de destino. Manter o agente individual vazio nas três filas. Um retorno incerto após aceitação exige conciliação antes de qualquer nova tentativa.

Repetir a simulação com uma classificação de equipe propositalmente errada. Quando houver pedido explícito, a equipe solicitada tem prioridade. Um pedido de horário ou uma recusa durante a coleta de detalhes deve seguir o caminho de informação, sem atribuição automática. Se a resposta de informação falhar, a Jade pode pedir esclarecimento.

### Integrações externas

Em `CORE_V1`, validar cada setor separadamente. Com o Bem-te-vi em `READ_ONLY` e o KSYS com `writeEnabled` desligado, o resultado de uma consulta que normalmente levaria a uma emissão ou abertura segue para revisão da equipe. A Jade não solicita confirmação de uma ação indisponível. Ao mudar o perfil com uma confirmação em andamento, verificar que o pedido pendente também fica bloqueado. Nenhum teste deve gravar nos fornecedores.

Para a retomada, os dois perfis em leitura podem operar sem origem de documentos. Conferir a mesma empresa, o campo de identificação, as três equipes, o modelo de Utilidade aprovado, o consentimento e o aceite do agente. A emissão exige a origem de documentos configurada e coincidente. Conferir que uma repetição do aceite não cria um segundo envio.

## Contratos recebidos e limites

O CORE BTV 3.9 permite buscar clientes por documento, código ou nome, consultar cobranças e solicitar segunda via. O CORE KSYS 3.13 permite localizar clientes, consultar chamados, abrir solicitações e conferir a criação. A exportação mostra como o n8n chama esses serviços. Ela não comprova autenticação, acesso permitido à empresa, disponibilidade, efeitos de escrita ou formato real de cada resposta. A execução direta usa os dois adaptadores do Broker. Ver [Bem-te-vi](jade-btv.md), [KSYS](jade-ksys.md) e [alternativa de contrato normalizado](jade-erp.md).

1. Em um banco de teste com as migrações até 0105, aplicar 0106 uma vez com o mecanismo padrão do Broker. Conferir o histórico, a segregação RLS e o usuário não privilegiado da aplicação. Em outro banco, simular a migração do JRC sobre a revisão que estiver de fato em produção. Repetir a validação se mudar a base do outro desenvolvedor.
2. Importar o pacote de seis fluxos como rascunho na empresa da Operadora. Configurar as dependências e publicar da folha até a Jade central em ambiente isolado. Resolver IDs e revisões de credenciais da própria empresa no cofre, conhecimento, IA, STT, TTS, destinos e times. Nenhum perfil recebe uma URL digitada pelo cliente. Usar o manual de [voz e materiais](jade-voice.md).
3. Preencher no cofre do ambiente o escopo estrito `JADE_NATIVE_CONFIG_JSON` com organizationId, channelId, automationId, version, integrationId, accountId, inboxId, destinationRevision, publicOrigin, documentOrigin, profiles e teams. Os times team_support, team_billing e team_sales têm IDs distintos. Conferir conta 1, **caixa API 62** e canal oficial da Operadora. A URL pública HTTPS é a do Broker. A origem HTTPS de documentos é exigida para emissão e precisa coincidir com a do BTV.
4. Para o acesso direto escolher `profiles.driver=CORE_V1` e preencher os objetos btv e ksys segundo os esquemas versionados. Começar com leitura, sem emissão nem abertura. Validar os nomes dos campos e o método de autenticação com os responsáveis pelos ERPs. Usar chaves aleatórias diferentes em base64 padrão para `JADE_IDENTITY_KEY` (mínimo 32 bytes decodificados) e `JADE_DOCUMENT_KEY` (32 bytes). Conferir Redis protegido e compartilhado entre API e worker de integração. Manter os corpos, consultas com documento e links temporários fora de logs, métricas e rastreamento. O cliente valida o documento na página do Broker. Não solicitar no chat.
5. **Identificação por CNPJ.** O fluxo direto consulta o cadastro pelo CNPJ em formulário de uso único. Nenhum vínculo por telefone é necessário para identificar a empresa. Se disponível, o telefone do ERP indica somente se a Jade reconheceu o contato. O remetente obtido da conversa continua protegendo o vínculo do link com a execução. Para dados protegidos e ações no ERP, conferir a autorização do atendimento conforme a seção abaixo.
6. Configurar no escopo `JADE_VOICE_SCOPE_JSON` as entradas menu, clarify, continue, sales_detail e support_detail, com answer entre as respostas. Se o pacote incluir `help_question`, acrescentar esse nó a `inputNodes` e incluir todas as entradas também em `replyNodes`, preservando answer. Manter links, confirmações e recibos escritos. Usar `JADE_REOPEN_TEMPLATE_JSON` apenas com modelo aprovado e consentimento. Fora de 24 horas desde a última mensagem válida do cliente, testar uma única retomada quando o humano assumir e aguardar nova entrada. Sem elegibilidade, não enviar.
7. Validar no JRC o vínculo autorizado com o Broker, `JRC_BROKER_ENABLED`, `JRC_META_API_INBOX=1/62`, `JRC_META_API_WEBHOOK_URL` exatamente em HTTPS no caminho `/v1/integrations/chatwoot/{integration}/events`, `JRC_META_API_INGRESS_TOKEN_ID` como identificador interno e `JRC_META_API_DESTINATION_REVISION`. Usar `JRC_META_API_CLOCK_SCOPE` idêntico nos dois lados no formato organizationId/channelId/integrationId/accountId/inboxId. Conferir a origem autorizada e os eventos assinados. Verificar acesso dos sete atendentes à caixa e aos respectivos times, supervisão e ausência de uma segunda automação.

## Conferência dos novos rascunhos

Gerar e importar uma nova versão do pacote. A instalação do código preserva o grafo que já estava salvo. Vincular as credenciais dos classificadores `intent`, `finance_analysis` e `help`, além do gerador institucional `info`. Os classificadores propõem categorias. Os blocos do Flow escolhem as perguntas e controlam as consultas, confirmações e transferências.

Simular um problema de ramal, validar a empresa e conferir até três perguntas técnicas distintas. Intercalar texto e áudio e pedir atendimento humano no meio da conversa. Conferir a transferência única ao Suporte, o relato original e a ausência de abertura automática. Para o Financeiro, testar contestação, cancelamento e negociação com destino humano. Uma segunda via exige validação da empresa, cobrança única elegível, confirmação escrita e autorização do servidor. O teste local usa resultados sintéticos.

## Identificação e acesso operacional

Em CORE_V1 são aceitos CNPJs numéricos ou alfanuméricos com dígitos válidos. A Jade exige um resultado exato e único em GET /cliente. O campo documentField do perfil BTV precisa ser confirmado. O campo phoneField é opcional. Ausência ou divergência de telefone não recusa um CNPJ válido. Não usar CPF, telefone ou nome como substitutos do CNPJ.

Quando a empresa é identificada sem permissão operacional, o Flow recebe COMPANY_IDENTIFIED ou CONTACT_RECOGNIZED e encaminha ao setor sem permitir leitura financeira, abertura ou emissão. O resultado público do formulário é neutro. Somente VERIFIED habilita a próxima etapa de autoatendimento. A emissão e a abertura ainda exigem confirmação escrita e nova verificação de autorização.

Para uma operação protegida, um serviço interno autenticado precisa emitir a autorização depois de verificar os direitos do solicitante. Esse emissor não foi identificado nos dois arquivos fornecidos. Ele usa signCoreGrant em core-grants.ts com uma chave exclusiva JADE_CORE_GRANT_KEY de 32 bytes em base64 padrão no cofre. Não reutilizar as chaves de identidade ou documentos. Enviar os identificadores internos de organização, canal, conversa e execução, a finalidade SUPPORT ou BILLING, os códigos btv e ksys (este para suporte), billingAuthorized e verifiedAt em milissegundos. O código BTV deve coincidir com o resultado do CNPJ. Para o Financeiro o ERP também precisa retornar a autorização financeira.

O Broker lê exclusivamente uma lista de concessões assinadas no Redis privado, com uma única concessão correspondente, sob a chave jrc:jade:grant:v1:{organizationId}:{channelId}:{conversationId}:{executionId}:{purpose}. Não incluir chaves de assinatura, CNPJ ou telefone na lista. A expiração deve ser positiva e limitada a dez minutos. A assinatura, finalidade, idade e escopo são conferidos no uso. A indisponibilidade do emissor ou do Redis nunca substitui a autorização por um telefone conhecido. Validar a infraestrutura e a expiração no ambiente isolado antes de habilitar ações reais.

## Prova antes de liberar

- Confirmar que o aplicativo recebe o evento oficial da linha correta, que a caixa recebe uma única cópia e que o retorno usa o mesmo canal. Eventos antigos, de observação e de outro cliente não devem disparar a Jade ou reabrir a janela.
- Validar texto, áudio, silêncio, falha de transcrição, material ausente, todos os setores, atendente indisponível e fora do expediente. O atendimento automático é contínuo. A mensagem sobre a equipe humana usa Brasília de segunda a quinta das 8h às 18h e sexta até as 17h, sem calendário especial de feriados validado.
- Com cadastro controlado, conferir CNPJ correto com e sem telefone reconhecido, CNPJ inválido, autorização expirada, cobrança inexistente ou múltipla e chamado duplicado. Exigir confirmação explícita para uma escrita. Se o comprovante for incerto, conciliar no ERP antes de decidir sobre nova tentativa.
- Medir chegada, processamento, tempo até resposta, espelho e atribuição por correlação, sem corpo ou documento. Confirmar que a automação para na transferência e que mensagens repetidas não duplicam operações.
- Liberar a troca somente com versões integradas e aprovadas, backup e retorno verificados, responsável presente e janela combinada. Se a Meta não isolar a conversa de teste, não alterar a linha fora da janela. Guardar os destinos anteriores e preservar chamadas, outros números, outras caixas e campanhas.

## Reversão

Interromper novas execuções apenas no vínculo piloto e devolver as regras de mensagem da Operadora ao destino anterior. Confirmar o recebimento nele. Suspender a configuração da Jade e a retomada no escopo, preservar recibos, conversas e migrações aditivas, e conferir itens em trânsito antes de qualquer reprocessamento. Não restaurar uma imagem antiga sobre trabalho de terceiros. Reconciliar os identificadores com o provedor antes de repetir uma operação incerta.
