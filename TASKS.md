<!-- jrc-operational-init:v1 -->
# Backlog operacional — Broker JRC

## Aplicativo parceiro e retomada

- [x] Isolar o transporte do parceiro no Compose de referência. A regressão com todos os perfis em `tests/dokploy-compose-config.test.mjs` confere os destinatários da credencial fictícia e a preservação do bloqueio de envio.
- [ ] Conferir a configuração efetiva dos dois espelhos no painel antes de cadastrar a credencial real.

- [x] Separar administração de modelos e transporte da linha. Impedir uso da credencial comum quando o transporte reservado falha. Exigir configuração coerente na ativação do receptor e na execução pelo worker.
- [x] Verificar localmente as falhas de autorização, isolamento, escopo, versão da API, lote e duplicidade com dados sintéticos. [Procedimento de validação](docs/operations/meta-partner.md)
- [ ] Validar o usuário de serviço, a resposta do lote na Meta, a aprovação do modelo e a origem do consentimento antes da retomada. Registrar CI, imagem, publicação e recebimento real separadamente.

## Diagnóstico do catálogo de grupos

- [x] Classificar o erro 500 da consulta de grupos por evidência exata, sem reter o corpo da resposta, alterar o catálogo ou repetir a requisição.
- [ ] Após publicação, confirmar a categoria de uma falha natural em `WHATSAPP_GROUP_CATALOG_REFRESH_FAILED` e verificar a próxima atualização bem-sucedida. Não atribuir a causa a uma sessão ou limitação sem evidência.

## Publicação e custo das filas

- [x] Testar o sinal por empresa após commit, a configuração dos dois espelhos e o encerramento do executor isolado. [Critérios](docs/adr/0026-workers-e-sinais.md)
- [ ] Verificar o digest comum em onze processos, os sinais e a idade da fila no ambiente de destino. Tratar entregas incertas por recibo, sem repetição em lote.

## Jade nativa e caixa de API

- [x] Aplicar a política da Jade na admissão comum dos vínculos, inclusive pelo atalho da caixa. [Caso e regressão](docs/operations/jade-migracao.md#encaminhamento-por-equipe).

- [x] Limitar a coleta comercial a uma pergunta e respeitar pedidos explícitos de transferência nos [testes da Jade](docs/operations/jade-migracao.md#encaminhamento-por-equipe).
- [ ] Confirmar a entrega em conversa real e a ausência de resposta simultânea do provedor anterior na janela de mudança da Operadora.

- [x] Adicionar [entrada isolada do segundo app](docs/adr/0025-webhook-meta-parceiro.md) e deduplicar o identificador antes do cadastro de mídia. Testes em `meta-partner.test.ts` e `history-import-chatwoot.test.ts`.
- [ ] Confirmar autorização do aplicativo de origem, credencial de saída, mídia real, recibos e handoff antes da mudança de tráfego.

- [x] Separar autenticação por empresa e operações do bloco API v2. Atualizar o [catálogo de modelos e o cadastro de credenciais](docs/adr/0024-catalogo-openai-e-apis-http.md).
- [ ] Homologar as consultas de leitura dos ERPs com cadastro controlado e validar áudio de ponta a ponta antes de ativar a Operadora.

- [x] Aceitar os dois cabeçalhos do [KSYS](docs/operations/jade-ksys.md) em uma credencial e permitir [autenticação HTTP por JSON](docs/adr/0023-credencial-http-personalizada.md) no Flow.
- [ ] Homologar a leitura do Helpdesk com vínculo autorizado de empresa, sem habilitar abertura de chamados.

- [x] Exercitar os conectores do Bem-te-vi e do KSYS com dados sintéticos e respostas incertas.
- [x] Validar o menu, a confirmação escrita, a expiração do formulário, o aceite humano e a reserva única da retomada.
- [ ] Validar com os fornecedores os campos de identidade, autenticação, classificação e leitura após gravação.
- [ ] Homologar a caixa, os times, a credencial e o modelo com o mesmo escopo oficial. [Critérios e reversão](docs/operations/jade-migracao.md).

## Agente e fila geral · 29/12/2026

- [x] Preservar a intenção da fila V4 na migração e confirmar o destino local ao editar. [Decisão 0020](docs/adr/0020-flow-agente-e-fila.md).
- [x] Testar o perfil de homologação do agente com reserva durável, correlação e controle de posse antes do envio e da retomada.
- [ ] Validar a escuta autenticada isolada e as dependências de suporte e cobrança sem ações reais.
- [ ] Confirmar a entrega em uma única fila, o retorno humano e a ausência de emissores concorrentes antes de migrar uma linha.

## Candidata do Flow e da central · 29/12/2026

- [x] Cobrir a descoberta de caixas META e a paginação com respostas limitadas. Preservar as restrições atuais de registro.
- [x] Testar o despacho consecutivo de dois textos com comprovação de posse e recibo. Ver [decisão 0019](docs/adr/0019-flow-central-sequencia.md).
- [ ] Homologar a melhoria do menu em uma única caixa, com medição antes e depois e sem entrega humana concorrente.
- [ ] Concluir o registro multiplataforma no Broker e no JRC Conversas, validar o retorno de mensagens humanas e ligar o adaptador de IA somente após testar permissões, idempotência e isolamento.

## 28/12 · Transferência para a fila geral do JRC Conversas

- [x] Aguardar o espelho confirmado das mensagens da execução antes de abrir a fila V4 na Meta individual via Broker. Quatro regressões reproduzidas e dez cenários aprovados após o ajuste.

- [x] Criar o destino explícito de fila por caixa e revisar as orientações em português para credencial, vínculo e atendimento.
- [x] Testar reabertura, concorrência humana, perda da resposta, isolamento de empresas e ausência de membros. Ver [limites do contrato](docs/validation/flow-fila-central-v4.md).
- [ ] Homologar em caixa autorizada com visibilidade compartilhada e acesso comprovado da equipe antes de vincular uma automação real.

## 28/12 · Reserva da fila de atendimento

- [x] Reproduzir a espera com espelhos bloqueados e validar a seleção por chave das respostas humanas em PostgreSQL 16.
- [x] Conferir a regressão de dois processos, isolamento de empresas, recibos, mapeamentos e estado de entrega. Ver [escopo da correção](docs/validation/flow-reserva-pg16.md).
- [ ] Comparar o comportamento em carga real e a latência individual de cada etapa depois da validação de compatibilidade e da implantação seletiva.

## 28/12 · Segunda etapa do catálogo do Flow

- [x] Cobrir os 35 blocos de chatbot, 47 conectores e 60 ações de voz com [matrizes por operação](docs/validation/flow-142-etapa2.md).
- [x] Exercitar a migração de 0104 para 0105 com escrita concorrente em vínculos e sem concessões automáticas.
- [ ] Confirmar recebimento e retornos dos fornecedores em contas autorizadas antes de liberar cada ação.

## 28/12 · Flow para múltiplas empresas

- [x] Desenvolver biblioteca compacta, permissões de autoria, escolha de campos HTTP, conhecimento por bot, modelos de texto com botões e entrada opcional de áudio. [Validação local](docs/validation/flow-multiempresa-142.md).
- [ ] Homologar transcrição, geração de fala, transferência com operador indisponível, callback autenticado e janela de entrega real por caixa.
- [ ] Aprovar migração, revisão de segurança e piloto. Confirmar todas as opções ainda em desenho antes de considerá-las disponíveis.

## 28/12 · Evento de texto da central

- [x] Aceitar remetente sem tipo no nível superior apenas com identidade de contato e caixa confirmadas. Preservar assinatura, deduplicação e releitura da mensagem original.
- [x] Validar a interpretação dos eventos e o recebimento com PostgreSQL isolado.


## 28/12 · Observação e recibos

- [x] Cobrir eco externo, recibo fora de ordem, proteção de saída e entrega silenciosa com testes.
- [ ] Homologar uma entrada controlada, comparar as duas caixas, confirmar o recebimento original e reverter a janela.

## 23/12 · Recepção passiva Meta

- [x] Separar `standby` após a validação da assinatura, deduplicar com `messages` e importar pelo protocolo silencioso do JRC. Testar entregas concorrentes e a recusa do receptor em PostgreSQL isolado.
- [ ] Confirmar a autorização da caixa para histórico, o observador da linha e um recebimento controlado de ponta a ponta antes de habilitar cópias contínuas. [Procedimento](docs/operations/meta-standby.md)

## 23/12 · URA da BRANEF

- Revalidar a entrada de clientes após recuperação por histórico. O teste em permanent-reentry cobre divergência do ID remoto, falta de recibo e entrega ainda incerta. Manter os atendimentos humanos ativos protegidos.

- Múltiplos vínculos legados do mesmo contato bloqueavam a reentrada mesmo depois de uma rotação confirmada. A prova da última entrada, a origem comum e a auditoria da rotação agora são exigidas em conjunto. A regressão está em permanent-reentry.test.ts. Conferir o CI, a imagem e a entrega em produção. Manter as tentativas antigas em revisão.

- A publicação da v3 passou, mas o vínculo da caixa retornou HTTP 409. Dois repasses estavam encerrados com rotação permanente auditada. Corrigir a verificação para o formato arquivado sem reenviar nem reclassificar entregas incertas. Regressão de integração em attendance-resolved-reentry. As quatro suítes locais passaram em 34 testes. Validar PostgreSQL, imagem e nova tentativa no Zero.

- [x] Consultar o vínculo anterior antes de pedir a criação de outra conversa. Os testes locais de reentrada e navegação passaram em 17 casos.
- [x] Restaurar o último menu ao voltar de uma pergunta de documento ou e-mail com instrução explícita.
- [ ] Conferir CI PostgreSQL, imagens e recibos do ciclo sem intervenção no Zero. Ver [decisão 0015](docs/adr/0015-branef-reentrada-direta.md).
## 28/12 · Opções por bloco

- Complemento de autoria em rascunho para respostas de Texto, origem da Mídia dinâmica, contingência de Humano e retorno de API. A conversão de conectores continua bloqueada quando o desenho inclui parâmetros sem suporte. Conferir `FlowResponseOptions.test.tsx`.
- Biblioteca conferida em consulta à Ligo. Os 82 itens de chatbot e os 60 de voz estão presentes. Para as opções, há 17 painéis observados e 21 itens adicionais com guia. Faltam referências específicas de 44 itens de chatbot e dos 60 de URA, sendo 19 marcados como desabilitados na conta consultada.
- Verificar que a reabertura preserva campos comuns, escolhas e destinos. As opções avançadas ainda sem suporte ficam no desenho. Não ativar os parâmetros por engano em caminhos nativos ou por conversão de conectores.
- Preservar o frontend compartilhado, o agendador e os fluxos ativos. Não testar serviços externos a partir de contas de produção.

## 23/12 · Editor e rotas do Flow

- [x] Recolher categorias ao abrir, preservar a busca e manter independentes os campos dos blocos de Script, API e Menu.
- [x] Analisar as 42 referências em 46 diagramas e testar em memória a reserva com confirmação tardia e duplicada. [Escopo do ensaio](docs/operations/flow-rotas-e-filas.md).
- [ ] Confirmar as entradas externas, as opções sem destino, as transferências autorizadas e o calendário de cobrança antes de ativar os mapas. Homologar o IMBridge na última etapa.

## 23/12 · Conectores por função

- [x] Exercitar 28 consultas e 30 operações simuladas com o motor do Broker, PostgreSQL temporário e n8n isolado. [Resultados e limites do ensaio](docs/operations/flow-homologacao-logica.md).
- [x] Ensaiar os quatro blocos locais, troca de bot, transferência humana e deduplicação de retornos.
- [ ] Conferir a paridade das condições, os destinos de menus, as seis trocas de bot e os contratos reais. Usar números controlados, deixar o IMBridge por último e preservar a operação atual.

- [x] Revisar os 63 contratos por instância. Validar [conversões, retornos do n8n e recibos concorrentes](docs/operations/flow-conectores.md) em homologação isolada.
- [ ] Homologar permissões, resultados e conciliação por fornecedor, com credenciais e destinos autorizados por empresa. Integrar a reserva ao processamento real somente após os ensaios. Manter a Sytel por último.

## 23/12 · Configurar blocos no editor

- [x] Permitir criação, cópia, troca de função e associação de saídas. Adicionar [campos específicos para rascunhos e regras importadas](docs/operations/flow-blocos-editaveis.md).
- [ ] Homologar os conectores externos por serviço. A edição do rascunho não libera a publicação.

## 22/12 · Laboratório de rascunhos no Zero

- [x] Revalidar os 90 blocos em 189 verificações. Exercitar o [laboratório no Zero](docs/operations/flow-lab-zero.md) com 22 percursos e sete retornos sintéticos do n8n. Foram aprovados os 123 testes locais selecionados em 16 arquivos.
- [ ] Dos 171 itens em revisão, concluir a equivalência dos 83 ensaios parciais e resolver os 88 bloqueios. Revisar as três divergências de rota, os formulários e os prestadores antes de qualquer vínculo.

## 22/12 · Decisões do n8n no Flow

- [x] Conferir os 196 scripts e separar [178 blocos nativos, 90 em prévia local e 171 bloqueios](docs/operations/flow-regras-isoladas.md). Revalidar no servidor os rascunhos e o contrato sintético.
- [ ] Validar divergências de destino e prestadores externos. Concluir os quatro scripts de transferência depois do acesso ao ambiente do IMBridge.

- [x] Validar rotas completas de menu e expediente, manter bloqueios explícitos e testar o contrato por [workflow isolado](docs/operations/n8n-flow-lab.md). Foram aprovados 99 testes locais em 12 arquivos e a prova de rede sem efeitos nos agentes ativos.

- [x] Testar resposta, supressão, fila, perfil, correlação e repetição no [adaptador local](docs/operations/n8n-flow-imbridge.md). Quatro arquivos de testes com 49 casos aprovados.
- [ ] Validar contexto, contrato de retorno e expiração no IMBridge. Implementar persistência e reconciliação antes de ativar no runtime.

## 22/12 · Conciliação do Broker e da BRANEF

- [x] Integrar o worker com notificações, a revisão de login e Meta e os scripts dos índices e do filtro, mantendo os dois testes de configuração Docker.
- [x] Reproduzir a demora após uma leitura inválida do protocolo e a segunda avaliação completa da fila com a conexão travada. Conferir a seleção de caixa e classificação de respostas incertas.
- [ ] Confirmar CI e digest comum, verificar cada consumidor no Zero, conferir duplicidade, tempo de espera e dados de homologação. Acompanhar a [decisão de publicação](docs/adr/0014-branef-workers.md).

## BRANEF · Espelhamento, aviso de fila e pesquisa única

- [x] Conferir após a primeira publicação a passagem à equipe, uma pesquisa física, um novo ciclo sem nova pesquisa e a entrega das oito entradas do teste no JRC. O menu ainda levou 43,4 e 56 segundos.
- [x] Reproduzir o custo de planejamento nas consultas repetidas de encerramento e autorização. Usar o plano local da pesquisa nas duas consultas da organização configurada e testar o isolamento da transação.
- [x] Reproduzir duas saídas para dois convites distintos do JRC no mesmo ciclo físico. Reutilizar o envio original sob bloqueio do canal e preservar o vínculo da nota.
- [x] Persistir o aviso público de encaminhamento antes da transferência para equipe com coleta válida. Manter a espera pelo envio e omitir os dados do cliente.
- [x] Verificar a entrada, a execução da URA e o espelhamento recente entre as varreduras. Compartilhar a execução em andamento e preservar todas as barreiras de reserva.
- [x] Repetir a medição após o ajuste de planejamento. As perguntas seguintes chegaram mais cedo. A saudação ainda sofreu espera em uma nova tentativa e houve uma escolha admitida durante a cópia da mensagem anterior que exigiu outra entrada para avançar.
- [x] Reavaliar a resposta de texto admitida durante um espelho em andamento. Respeitar o mesmo pedido de entrada, o horário, a autoridade, a fila e o ciclo. Usar espera curta para a checagem local de saudação em inicialização.
- [x] Confirmar em homologação o avanço sem resposta adicional, o aviso em 7,3 segundos e a pesquisa única após solução. Uma transferência foi recusada com HTTP 409 em paralelo a uma cópia e o operador concluiu o teste pela interface.
- [x] Reproduzir a reserva prematura durante cópias de mensagens do cliente e da URA. Aguardar as cópias da conversa antes de consultar a revisão remota, com limite e isolamento por destino.
- [ ] Repetir a transferência automática, a resolução, o CSAT e a reentrada com o ajuste. Manter dados do contato e registros operacionais fora do repositório.

## BRANEF · CSAT, reentrada e tempo de resposta

- [x] Reproduzir a pesquisa retida por um espelho de outro contato nas operações de envio e criação. Conferir origem, ciclo resolvido, assinatura do conteúdo e isolamento na seleção e sob bloqueio do canal. Manter as entregas incertas inalteradas.
- [x] Validar em PostgreSQL descartável a nota no ciclo anterior, a próxima entrada em modo BOT, a reserva única no canal certo e a ausência de envio para vínculos conflitantes. Passaram os 32 testes em `chatwoot-native-csat.test.ts` e a verificação de tipos.
- [x] Reduzir a espera do atendimento individual com uma verificação periódica da fila, sem reservar mensagens em lote. A simulação local percorreu 148 estados, 42 perguntas, 54 entradas inválidas e seis combinações válidas.
- [ ] Conferir a revisão no GitHub, o estado dos dois processadores no Zero e a sequência de atendimento humano, solução, pesquisa e nova entrada no WhatsApp. A evidência de produção é separada da simulação.

## BRANEF · Validação local de 21/12/2026

- [x] Integrar a base `13efbd2` das imagens API e Web do Zero. A revisão `f8c1572` estava em uma linha divergente. A integração preserva os 36 commits do servidor, inclusive as migrações 0099 a 0103. Passaram a verificação de tipos e 138 testes em 12 arquivos.
- [ ] Validar a versão integrada em CI. Na instância compartilhada a retomada do teste exigiu confirmação de entrega. Investigar o estado pendente antes de qualquer nova tentativa. A abertura manual e o retorno de N3 no JRC foram validados em separado.

- [x] Corrigir a leitura do destino no simulador de transferência com coleta e a validação da distribuição pelo time. Manter as restrições da caixa.
- [x] Preservar o bloqueio da URA até a confirmação da central quando o ciclo anterior retém a atribuição. Manter a decisão humana diante de uma intervenção posterior.
- [x] Filtrar dias, indicadores e CSV pelo intervalo em UTC e por resultados de entrega. Build e 211 testes direcionados aprovados, além de 70 testes de integração em banco isolado.
- [ ] Homologar um ciclo completo com o JRC de teste, conferir a configuração de reentrada do canal e verificar o recebimento da saudação uma única vez. Nenhuma publicação efetuada.

## Manual do Flow JRC dentro do produto · 17/12/2026

- [x] Substituir redirecionamentos por ajuda contextual pesquisável dentro do editor, também na versão embarcada.
- [x] Editar Script por campos e por JSON, testar variáveis com amostras e visualizar o corpo resolvido da API sem envio.
- [x] Conferir proveniência da imagem por serviço, histórico de 99 migrações em leitura e ensaio sintético até 104.
- [ ] Conferir [a versão liberada](docs/ligo/CONTINUIDADE.md), as versões fixadas por caixa e a homologação de entrega antes de migrar clientes.

## Construção pelo manual · 17/12/2026

- [x] Conferir 12 categorias, 82 nomes e os links localizados, separar 60 blocos de voz em 10 categorias de consulta e documentar os [limites por bloco](docs/ligo/MANUAL-CONSTRUTOR.md).
- [x] Ampliar Texto, Menu, Formulário, Temporizador e Condicional. Implementar Direcionador e Anotação no editor e nos contratos. Corrigir o enquadramento de Pesquisa e Execução de IA.
- [x] Exercitar revisão, conflito, isolamento entre empresas, erro de validação, espera, ociosidade e escape com Fastify e PostgreSQL descartável. 613 testes locais em 78 arquivos. Conferir imagens e saúde no [checkpoint do LAB](docs/ligo/CONTINUIDADE.md).
- [ ] Concluir pesquisa, intenções, interações específicas por canal e conectores autorizados. Validar as jornadas QR e Meta em canais de ensaio sem reutilizar dados de produção.
- [ ] Abrir os painéis restantes permitidos e verificar suas opções em uso. A lista de voz continua em consulta até a etapa da telefonia. Sytel por último.

## Biblioteca de chatbot e JSON · 17/12/2026

- [x] Separar os blocos genéricos dos modelos de cliente e abrir o bot vazio com a biblioteca. Comparar a ordem dos 82 nomes e 12 categorias com o LAB.
- [x] Criar, nomear e ligar instâncias independentes. Validar importação e simulação local dos exemplos de Script e Clube de leitura. Ver [blocos, contratos e pendências](docs/ligo/BIBLIOTECA-BLOCOS.md).
- [x] Atualizar somente a web do LAB e verificar os dois mapas com perfil Leitor. Evidências no [checkpoint](docs/ligo/CONTINUIDADE.md).
- [ ] Repetir a criação, a prévia de JSON, a gravação e a reabertura pelo navegador com permissão de edição no LAB. Verificar restrições entre empresas e executar a suíte de ponta a ponta.
- [ ] Validar as propriedades dos 18 atalhos e as lacunas das 63 referências. Priorizar os recursos de chatbot como Menu IA, Card, Carrossel e Anotação. Manter conectores de terceiros adiados, GLPI exclusivo da Branef e voz e Sytel por último.

## Flow por caixa · 17/12/2026

- [x] Criar e reabrir pela API o bot Multicaixa do Grupo JRC LAB. Verificar a definição original e quatro caminhos de teste antes e depois da atualização web.
- [x] Aplicar identidade JRC, oferecer simulação contextual e corrigir atalhos para números pendentes.
- [ ] [Reconciliar versões e inventariar empresas](docs/ligo/PRONTIDAO-CANAIS.md) com perfil administrativo. Confirmar históricos de banco e roteamento por caixa antes de promover código.

- [x] [Usar um bot em uma ou mais caixas QR e Meta da empresa](docs/ligo/CONTINUIDADE.md), partindo do bot ou do número. Conferir versão, troca, falha parcial, reservas e permissões.
- [x] Ensaiar a execução com PostgreSQL isolado e verificar o painel no LAB sem substituir a API ou os workers.
- [ ] Homologar com números autorizados de teste. Confirmar recebimento, resposta no mesmo canal, independência entre caixas e transferência humana. Conferir a volta do bot por conversa.

## Admissão QR · P0 e R05 · 15/12/2026

- [x] Medir a concorrência no mesmo canal, isolar a reserva e verificar recibos e visibilidade por empresa. [Resultados e limites](docs/testing/RESULTADOS.md).
- [ ] Repetir com rede, mídia, várias réplicas e JRConversa ativo. Validar entrega e retorno no aparelho separadamente.

## CSAT no chat — 10/12/2026

- [ ] Preservar o ciclo encerrado para nota de convite nativo confirmado, com opt-in por integracao. Contratos dirigidos passaram; PostgreSQL, regressao, imagem e aceite fisico continuam gates separados. Ver [decisao](docs/adr/0010-in-chat-csat-closed-attendance.md).

## Protocolo canônico e reentrada Branef — 07/12/2026

- [x] Main remota conferida: `029818594b846ed0314d54c79d38239ddf5ec65a`. A imagem ativa do executor tem proveniência `6a1f4178f767ce380f4c9e11c75aeb12a3a73757`, descendente dessa main e com proteções adicionais. Checkout novo baseado na revisão ativa, preservando esses incrementos e o patch local do catálogo central.
- [x] Reproduzir ausência da leitura canônica e da propagação do opt-in na saudação. Adicionar validação de identidade, leitura fora de transação, revalidação antes do enqueue e reutilização do conteúdo idempotente persistido.
- [x] Implementar revisão opt-in de OPEN_DISPATCHED interrompido, após resolução autenticada e nova leitura canônica idêntica. Preservar fase e incerteza histórica; não executar novamente a transferência antiga.
- [x] Testes unitários direcionados e typecheck locais. Bateria geral no checkout anterior: 4.670 aprovados, 2 falhas e 2 suítes não iniciadas por infraestrutura local (submódulo ausente, OpenSSL e link da dependência). Não registrar como aprovação. Integração local não iniciou por ausência de TEST_DATABASE_ADMIN_URL, sem testes PostgreSQL executados nesta tentativa. Gates da candidata em CI são obrigatórios.
- [x] Checkout da revisão ativa: 114 testes direcionados aprovados, typecheck e diff check. Atualizar somente minimatch para 11.0.10 após reproduzir duas falhas em escape literal e a auditoria reprovada; auditoria após atualização: zero vulnerabilidades.
- [ ] CI PostgreSQL e regressões completas no SHA exato, imagem e assinatura, atualização controlada do executor compartilhado e ativação apenas no fluxo Branef.
- [ ] Aceite físico: protocolo na entrada, Resolver/CSAT, histórico, chamado único e reentrada. Categoria GLPI de inatividade continua pendente da Branef, sem rota inventada.

Decisão: [ADR 0008](docs/adr/0008-canonical-attendance-protocol-and-resolved-handoff.md). Autorização do usuário permite atualizar o executor compartilhado com ativação exclusiva Branef; não autoriza alterar configurações dos demais clientes ou executar backup, dump ou restore.

## Catálogo central de etiquetas e atributos — 04/12/2026

- [x] Na revisão `0298185`, uma etiqueta fazia a atualização do catálogo inteiro falhar na restrição `automation_action_resources_check`. O adaptador enviava o texto JSON `null` para a coluna `definition`. A correção local passa a definição ao driver PostgreSQL, que grava SQL `NULL` para etiquetas e JSONB para atributos. O teste de integração `automation-conversation-central.test.ts` reproduziu a falha e conferiu os dois valores gravados. A suíte passou com seis testes no PostgreSQL descartável.
- [ ] CI, imagem e implantação da correção aguardam uma tarefa de publicação.

## Importação assistida de mapas R2 — 14/12/2026

- [x] Ler o mapa por diagrama, isolar conteúdo executável e sinalizar saídas sem correspondência. Evidência em docs/ligo/CONTINUIDADE.md e testes de conversão e prévia.
- [ ] Homologar ligação de subfluxos em jornadas completas. A criação e a reabertura isoladas foram testadas localmente. Nenhuma publicação autorizada.

## Nome de anexos redirecionados — 30/11/2026

- [x] Reproduzir com PDF sintético a substituição do nome pela chave do objeto S3. O cliente Chatwoot passa a preservar o nome da URL canônica do anexo. A regressão verifica nome, extensão, MIME e bytes em `apps/api/tests/unit/media-integration.test.ts`.
- [ ] Publicar a correção e homologar com um PDF sintético recebido com extensão `.pdf` no WhatsApp. Acompanhar CI, publicação da imagem e verificação do digest em execução.

## Incremento de 24/11/2026

- [x] Implementar navegação opcional 0/voltar com histórico do caminho e contexto, sem renumerar opções.
- [x] Implementar novo ciclo após resolução JRC comprovada, sem envio ou replay, preservando humanos e tenants.
- [ ] Validar CI PostgreSQL do SHA final, publicar imagens e conferir runtime antes da ativação seletiva.
- [ ] Homologar novo atendimento e retorno no WhatsApp com nova mensagem real.

ADR0006 registra as políticas e limites.

## Estado vigente — reparo outbound de 17/11/2026

- [ ] **MEDIA-AUDIT-20261117:** Pesquisa confrontada com código/runtime: MIME Opus comprovado; histórico desativado, catálogo vencido e projeções bloqueadas. Ver docs/implementation/media-investigation-20261117.md. Candidata isolada preserva main f6b9ce0; publicação/aceite continuam pendentes.
- [ ] **CI-SECURITY-20261117:** Falha do audit reproduzida; backport local do picomatch com RED/GREEN, licença e gate preservado. ADR0005; nova CI do SHA final necessária.

- [x] **OUTBOUND-20261117:** Intenção humana comprovada e retorno de status multipart corrigidos por TDD; CI/E2E/imagem API e deploy DONE. Main4919ace preserva a base anterior. [Recibo e limites](docs/implementation/outbound-repair-20261117-result.md).
- [x] **OUTBOUND-REAL-20261117:** Intenção original e novo texto chegaram; imagem e PDF sintéticos READ. UNKNOWN antigo preservado, sem replay manual.
- [ ] **AUDIO-20261117:** Ogg sintético rejeitado MEDIA_TYPE_UNSUPPORTED antes de providerID. Identificar MIME HTTP real, reproduzir RED e corrigir; segundo contato autorizado ainda sem teste. Navegador travou durante diagnóstico. Não considerar mídia totalmente aceita.
- [ ] **RUNTIME-20261117:** Reter inspeção final das nove réplicas e operational-status; deploy DONE e containers engine/PG/Redis/web preservados já observados.

## Estado vigente — publicação de 16/11/2026

- [x] **RELEASE-20261116:** CI final, E2E Broker/LAB2, imagens e deploy dos dois produtos concluídos. Runtime e schema conferidos; [evidências e digests](docs/implementation/release-20261116-result.md).
- [x] **RETENTION-20261116:** Proteção de histórico/recibos implementada, testada e publicada; migração0095 aplicada sem expurgo.
- [x] **FLOW-20261116:** Paginação do seletor corrigida, regressão aprovada e19 caixas carregadas na interface publicada; nenhuma automação ativada.
- [ ] **ACCEPTANCE-20261116:** Conferir entrega física e conciliar grupos, distribuição, histórico e mídia antiga. Capability200 e Minhas25→34 não provam completude do WhatsApp.
- [ ] **META-20261116:** Separar consulta opcional de faturamento da prontidão; concluir vínculo do canal existente com JRC. Autorização Meta válida na inspeção; não pedir novo login por esse erro.

## Registro anterior da preparação (histórico)

- [ ] **RELEASE-20261116:** Guard de retenção `0095` e proteção LAB2 implementados após RED em CI. Candidata LAB2 incorpora filtro de segmento e popup de propostas já validados; Call Center WIP preservado fora desta promoção. Revalidar GREEN, E2E, imagens e runtime antes de concluir. Publicação e deploy Grupo JRC/Broker autorizados; sem backup/dump/restore ou envio real.
- [ ] **FLOW-20261116:** Auditoria autenticada e simulação sem envio realizadas; corrigido limite de paginação 200→100 no painel de vínculos. Regressão local aprovada. Ver `docs/implementation/flow-audit-20261116.md`; publicação de automações não realizada.

- [ ] **RETENTION-20261116:** Antes de promover a migration LIVE, proteger os caminhos de hard delete contra remoção parcial de objetos com recibos/KEEP. Preflight antes do enqueue e antes da limpeza em lote; remoção de conexão preserva histórico, expurgo permanece separado. Não apagar provas nem usar CASCADE. Nenhuma exclusão foi executada.

- [ ] **RELEASE-20261114:** Validar e promover a candidata com ACK histórico TEXT corrigido, mantendo captura desabilitada; atualizar main/imagens e verificar schema/containers no Dokploy. Ver CONTINUE-AQUI.md; implantação ainda não comprovada.

Nenhuma execução funcional é iniciada por este bootstrap. As frentes já em andamento permanecem nos planos/checkpoints existentes.

## A fazer (To Do)

- [ ] **DOC-01:** Revisar os termos de [glossary.md](docs/domain/glossary.md) com o responsável pelo domínio.
- [ ] **DOC-02:** Conferir [system-overview.md](docs/architecture/system-overview.md) e as versões com o ambiente efetivo quando houver acesso autorizado.
- [ ] **OPS-01:** Homologar ownership, captura live/histórica e custódia sem ativar produção por inferência.
- [ ] **OPS-02:** Conferir CI, imagens e runtime separadamente; não fazer replay cego de UNKNOWN.

## Concluído (Done)

- [x] **DELIVERY-20261116 — candidata e testes:** Broker e LAB2 validados no GitHub sem Docker local. E2E `43957172112`: cinco suítes/seis cenários aprovados em Broker `e26e5f7` + LAB2 `982f1541`. CI ampla do código produtivo Broker `da899085` aprovada em `43954196859`; deltas posteriores até `e26e5f7` são somente testes/relatório. CI LAB2 completa `43946749039`, incluindo frontend. Relatório: docs/implementation/whatsapp-delivery-reliability-20261116.md. Produção, main, imagens publicadas e aceite físico não fazem parte desta conclusão.

- [x] **BOOTSTRAP-01:** Identidade, stack, natureza Brownfield e fontes locais registradas.
- [x] **BOOTSTRAP-02:** Estrutura INIT, domínio, arquitetura e ADR organizados sem apagar conteúdo anterior.

## Como manter

- Entrega independente de mensagens individuais novas com histórico incerto. Implementação e teste de regressão em PostgreSQL registrados na ADR 0007 e em `chatwoot-live-receipts.test.ts`. O aceite operacional exige conferir uma entrada real única na conversa vinculada.

Uma tarefa deve registrar problema, escopo, critério de aceite, evidência/arquivo e limite. Só mover para Concluído com a prova correspondente; não converter publicação de imagem em aceite operacional.

## Pausa de grupos e de histórico automático e mídia QR — 01/12/2026

- [x] Preparar candidata local sobre a revisão Broker 0298185, com pausas explícitas por UUID e admissão QR de 20 MiB limitada às organizações selecionadas.
- [x] Conservar o histórico e as filas canônicas existentes. Verificar isolamento do tráfego individual, outro tenant, retenção de respostas de grupos e importação manual em PostgreSQL descartável.
- [ ] Verificar CI do SHA final, publicação, aplicação da 0099 e aceitação operacional nas imagens efetivas da API, workers e JRC Conversas.

### Reviewed image publication deadline (2026-12-07)

- Candidate 0775727 passed complete CI run 47844725337, including the Branef regressions.
- Publication run 47852931661 passed 4,668 unit/contract/HTTP tests and 2,220 PostgreSQL tests (8 skipped), then exhausted the 40-minute job deadline before image construction. No candidate image was published by that run.
- Raise only the image job deadline to 60 minutes. All verification, approval, recovery exclusion, provenance and signature gates remain unchanged. The cancelled publication is the observed RED case; the next exact-SHA publication must complete before deployment.
- JRC and NICO runtime publication and physical WhatsApp acceptance remain separate evidence.

## Branef attendance upgrade - 2026-12-08

- Reproduced: active older graph lacks recovery opt-in; a reviewed new graph cannot activate while the old OPEN remains UNKNOWN.
- Candidate: explicit per-conversation recovery using a published opted-in graph, followed by a proof-bound owner transition. UNKNOWN is preserved and no remote POST is replayed.
- Unit gates: 67 tests passed. PostgreSQL regression reproduced the blocked upgrade; fixed regression, CI, image and deployment pending.
- Production category for unattended URA remains pending Branef administrator; no replacement category or ID invented.

## Reentrada de conversa permanente
Na inicialização, o worker tenta cadastrar o mesmo destino remoto de um ciclo encerrado. A verificação de escopo e transição única está documentada na ADR 0009 e nos testes permanent-reentry. Base exclusiva do worker padrão 1c59153. A primeira regressão do código em outra base foi aprovada em 49619649316, sem substituir o teste desta revisão. CI desta base, imagem, implantação e aceite físico pendentes.

- [x] R2 em PostgreSQL descartável com duas empresas, concorrência, revisão, edição preservada e bloqueio de publicação. Falta aceite no navegador.
- [x] Importação atômica por bot e reabertura de 35 diagramas em banco de teste. Histórico e conversão manual de grupo no canvas em validação.
- [x] Revisar condições em memória e testar relógio, feriados, MENU e SAIR no modelo de recepção. Conferir reinício de worker.
- [x] Validar reinício, repetição de evento e encerramento em PostgreSQL, conferir 41 regras e adaptar manualmente blocos pelo canvas. Ver [evidências](docs/ligo/EVIDENCIAS.md).
- [ ] Resolver sete destinos e confirmar escapes e precedência antes de persistir condições executáveis. Manter integrações externas inativas.

### Ligo R2 · continuação visual local de 14/12/2026

- [x] Buscar bots por nome, ID e estado antes do cursor com escopo por organização.
- [x] Criar recepção, editar a identidade do rascunho com conflito entre abas, localizar bloco e simular em dois perfis de Chromium.
- [x] Registrar galeria sintética e matriz com cenários JRC-193 a JRC-197 em docs/ligo.
- [ ] Conferir telas autenticadas e formulários dos blocos com acesso autorizado. Validar precedência e escape das condições antes de ligá-las ao grafo. Manter telefonia para o fim.

- [x] JRC-198 — Aplicar a captura de referência à listagem JRC, agrupar ações, retirar cartões obsoletos durante a busca e testar em desktop e celular.
- [ ] Inspecionar o conteúdo de Opções da Ligo e o estado Ligado quando o controle do navegador puder iniciar.

- [x] JRC-199 — Adaptar uma comparação binária com confirmação das saídas, testar motor e reabertura no Chromium.
- [ ] Testar o controlador de navegador a partir do checkout local como diretório padrão. Revisar 24 condições não elegíveis com evidência das saídas.

### Ligo R2 · inspeção autenticada no projeto Broker JRC

- [x] Confirmar acesso ao navegador e registrar as nove abas, opções de cadastro, canais, comportamentos e relatórios sem alterações na Ligo.
- [x] Salvar, editar, reabrir e remover descrição do bot com escopo por empresa e revisão.
- [x] Normalizar acentos e caixa em gatilhos de palavra e verificar distribuição das 30 condições.
- [ ] Validar 8 ligações únicas e precedência em ambiente seguro. Conferir consumidores estritos, migração 0100 e digest antes de propor release. Sytel permanece adiada.

### Ligo R2 · 14/12/2026 · JRC-210 e JRC-211

- [x] Conferir os nomes dos 142 blocos, integrar busca no editor e testar desktop e celular.
- [x] Persistir o modo de armazenamento do Menu V2 e testar reabertura e isolamento entre empresas.
- [ ] Inspecionar os 139 painéis restantes e validar execução individual. Retomar em [CONTINUIDADE](docs/ligo/CONTINUIDADE.md). Telefonia por último.

### Ligo e WhatsApp oficial · JRC-212 a JRC-215

- [x] Conferir mais nove painéis e registrar o estado individual dos 142 itens.
- [x] Ligar o cartão Meta à caixa pública e à navegação de Flow com testes de isolamento e retorno.
- [x] Revisar caminhos, acrescentar perguntas, simular respostas e reabrir rascunho. Conferir os 12 atalhos.
- [ ] Restam 70 painéis de chatbot e 60 de URA. Ver [checkpoint](docs/ligo/CONTINUIDADE.md). Homologação física não realizada.

### JRC-216 e JRC-217 · WhatsApp Flow

- [x] Implementar prévia JRC, sugestão de caixa autorizada, validação de rascunho e isolamento Meta. Testar reabertura em desktop e celular.
- [x] Inspecionar Menu IA e atualizar a matriz.
- [ ] Conferir painel de WhatsApp Flow em exemplo configurado e homologar o ciclo completo. Restam 69 painéis de chatbot e 60 de voz. Ver [continuidade](docs/ligo/CONTINUIDADE.md).

## Ligo • 14/12 • incremento local de canais

- [x] Ensaiar respostas do Flow, persistência das três caixas no Grupo JRC e isolamento de sessões no PostgreSQL local.
- [x] Conferir cinco funções IMBridge na UI por empresa e validar adaptador de texto com transporte simulado.
- [ ] Concluir catálogo Meta, worker, retorno autenticado do IMBridge e homologação por empresa. [Checkpoint](docs/ligo/CONTINUIDADE.md).

- [x] API v2, importação de métodos, modelo com IA e painel de rascunhos verificados localmente. [Plano das cinco operações](docs/ligo/MIGRACAO_WHATSAPP.md).
- [ ] Verificar titularidade e migração Meta por número, reconstruir scripts e mapear retorno humano. WebChat, Zendesk, Evolution e integrações acessórias adiados.

- [x] Reconstruir os cinco mapas visuais de [HOYA e Samaritano](docs/ligo/FLUXOS_HOYA_SAMARITANO.md), revisar rotas e testar 17 diagramas e 20 ensaios com isolamento entre empresas.
- [ ] Inspecionar 65 painéis de chatbot e 60 de voz. Confirmar entradas externas, destinos de menus, 48 APIs, 107 scripts e 42 blocos humanos do novo conjunto. Sytel por último.

- [x] Classificar 48 APIs e 107 scripts de cinco bots, ligar seis modalidades, preparar oito consultas e adaptar as duas cópias de cobrança e a verificação de expediente. [Contratos e rotas](docs/ligo/CONTRATOS_E_ROTAS.md).
- [ ] Conferir HTTP e payloads em laboratório, composição das regras de horário, variáveis, múltiplos resultados, dez marcações e gatilhos externos. Manter 40 APIs de contexto e 84 scripts de destino e contexto para a última etapa. Restam 65 painéis de chatbot sem exemplar confirmado.

## 14/12 · Flow R2 · revisão consultas4

- [x] Reproduzir dez marcações, seis consultas de pedido com opção numérica, duas projeções de resultado e dois modelos de consulta por documento com identificação pendente.
- [x] Conferir 14 formulários e 19 perguntas, filtrar o revisor por tipo e testar captura, tentativas e reabertura entre organizações isoladas. Ver [checkpoint](docs/ligo/CONTINUIDADE.md).
- [ ] Conferir identidade do provedor, erros e mensagens em laboratório. Resolver entradas de campanha, horários, pergunta de outra OS sem destino e esgotamento no mapa completo.
- [ ] Identificar exemplares seguros para os 65 painéis restantes. Validar Meta e JRConversa em homologação antes de iniciar Sytel.

## Laboratório do Flow R2 · 14/12/2026

- [x] Testar as três demonstrações, revisões concorrentes e isolamento por empresa na VM. Ver docs/ligo/CONTINUIDADE.md.
- [ ] Conferir CI, imagens assinadas e digests na VM antes da homologação física. Produção permanece fora do escopo.

### Flow · revisão de 15/12/2026
- [x] Validar enquadramento responsivo, índice por assunto, navegação à API v2 e proteção de alterações locais no laboratório isolado. Evidência em JRC-251 e JRC-252.
- [ ] Conferir a instalação da revisão e o aceite visual pelo operador do Grupo JRC LAB, sem associar números reais.

## 15/12/2026 · Candidata P0 e Flow R05

- [x] Incorporar R05 sobre a linha da API 7181bd0 com os dois históricos 0099, verificando as duas origens e a recusa de divergência.
- [x] Testar fila ociosa, pendências bloqueadas, reentrada física, diagnósticos do webhook, auditoria Evolution e isolamento Meta.
- [x] Permitir a seleção explícita de saídas de menu antes do primeiro salvamento e validá-la em computador e celular.
- [x] Reabrir e verificar os três rascunhos R05 e ensaiar a cardinalidade de 22 menus da Construtora.
- [ ] Reproduzir p95 e p99 de admissão com concorrência, mídia e diferentes empresas. Medir a fila sob carga mista e demonstrar entrega física incluindo o agente.
- [ ] Confirmar destinos da Construtora e homologar a revisão da candidata em laboratório antes de avaliar qualquer promoção. [Evidências](docs/testing/RESULTADOS.md).

## 16/12 · [Ensaio do Flow](docs/ligo/ENSAIO-FLOW-1612.md)

- [x] Testar no simulador 35 regras de script, 6 contratos POST e 176 saídas da captura.
- [x] Conferir as 38 opções de menus individuais na interface de origem.
- [ ] Completar os grupos sem ligações antes de habilitar execução externa.

## 16/12 · [Prévia no servidor e motor nativo](docs/ligo/EXECUCAO-GRUPOS.md)

TrialPanel usa grouped-preview com revisão e escopo de empresa. O motor suporta as três regras de script e o worker HTTP v2 valida o perfil de encaminhamento. Conferidas as 176 saídas. Pendem ligações ausentes na origem e homologação do atendimento externo.


## 16/12 · Painel do bot e scripts

[Mapa das nove abas, editor, contrato, evidência REA e pendências](docs/ligo/PAINEL-SCRIPTS.md). Paridade parcial. O sexto POST depende da condição de horário após captura e a entrada de #78 permanece sem vínculo comprovado. Testes em BotConsole, ScriptDesk, DiagramStudio e grouped-flow.

- [x] Flow por empresa com atalhos no cartão, filtro de disponibilidade, origem HTTPS no painel e pesquisa local. Ver docs/ligo/PAINEL-SCRIPTS.md.
- [ ] Homologar jornadas por empresa, respostas externas e a entrada anterior ao bloco 78.

- [x] Escolher Caixas, Flow ou Relatórios no painel da empresa após autenticação. Preservar links diretos com sessão válida.

## 17/12/2026 · [Candidata do Flow](docs/ligo/CONTINUIDADE.md)

- [x] Incorporar o ensaio de criar, conectar, salvar e reabrir um script no editor, sem gravar os valores de teste.
- [x] Exercitar o motor e a persistência real em PostgreSQL, incluindo conflito de revisão, leitura e edição cruzadas entre organizações.
- [ ] Validar criação e reabertura em sessão com edição no LAB e concluir a homologação dos contratos externos por empresa.

## Operadora em 22/12/2026

- [x] Preparar correções locais e inventário do motor.
- [ ] Revisar, publicar e verificar login, revalidação e gravações conforme [procedimento](docs/meta-review/PUBLICACAO.md).

- [x] Restaurar a operação multicanal para todas as empresas com filtro explícito da Meta. Ver docs/operations/meta-multiempresa.md e Channels.test.tsx.

- [x] Adicionar conversa e voz ao laboratório isolado da Jade. Ver [decisão 0022](docs/adr/0022-jade-laboratorio.md).
- [ ] Validar voz com uma chave da empresa e verificar os contratos dos fornecedores em leitura antes de ativar a operação.
