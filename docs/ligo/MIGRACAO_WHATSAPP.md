# Migração do WhatsApp oficial para o Broker JRC

Levantamento de 14/12/2026 · consulta autorizada da Ligo, documentos públicos, inventário da Sytel, arquivos R2 e código local. Não houve alteração remota.

## Arquitetura proposta

O Broker controla o número oficial, o estado do bot e a entrega ao WhatsApp. Cada conversa terá um único responsável de cada vez. O destino humano pode ser JRConversa ou Sytel Omnichannel. Se houver necessidade de espelhamento, a segunda tela recebe somente eventos de observação, sem permissão de responder enquanto não assumir a conversa.

~~~mermaid
flowchart TD
  M[WhatsApp Cloud API] --> W[Webhook verificado]
  W --> S[Empresa + WABA + número + caixa]
  S --> D[Deduplicação e sessão]
  D --> B[Flow JRC versionado]
  B --> A[API v2 e IA autorizadas]
  B --> F[Formulário WhatsApp Flow]
  A --> B
  F --> Q[Saída transacional]
  B --> H{Destino da transferência}
  H --> J[JRConversa · caixa e equipe]
  H --> I[IMBridge · fila Sytel]
  J --> R[Conferir sessão e autoria]
  I --> R
  R --> Q
  B --> Q
  Q --> M
  W --> C[Recibos e reconciliação]
~~~

A figura representa o destino da implementação. O transporte real de formulários e a conexão Sytel estão incompletos. Painéis de criação, execução de automações e formulários enviados no WhatsApp são recursos diferentes.

## Inventário por operação

| Operação | Bot consultado no navegador | R2 disponível | Ação prioritária |
|---|---|---|---|
| Grupo JRC / Construtora | Construtora JRC | 11 diagramas, 178 nós, 6 POST, 35 scripts, 7 blocos humanos | Conferir por empreendimento, retorno de API, fila, NPS e redirecionamentos |
| Grupo JRC / Agência | Agencia JRC | 9 diagramas, 136 nós, 11 POST, 41 scripts, 7 blocos humanos | Conferir captação, consentimento e fila. Marcar caminhos dependentes do RD Station como pendentes |
| Grupo JRC / Institucional | JRC | 15 diagramas, 210 nós, 13 POST, 3 GET, 48 scripts, 13 blocos humanos | Conferir formulários, variáveis, desvios e contexto na transferência. JRC Institucional (Chat) estava com WhatsApp desligado |
| HOYA | HOYA LENS BRAZIL, HOYA ATIVA e HOYA RESOVE MEDICAL 8007 | [11 diagramas visuais e 389 blocos](FLUXOS_HOYA_SAMARITANO.md), incluindo Financeiro | Separar os três cadastros, verificar número, WABA, versão e finalidade de cada um. HOYA FINANCEIRO apareceu com WhatsApp desligado |
| Samaritano | Plano Hospital Samaritano | [6 diagramas visuais e 56 blocos](FLUXOS_HOYA_SAMARITANO.md) | Obter versão autorizada, conferir número, filas e horários. Usar somente dados sintéticos nos testes |

A UI exibiu WhatsApp ligado, provedor Sendfy Cloud e atendimento Personalizado nos sete bots acima. Não deduzir sete números únicos ou titularidade a partir disso. Somente as três caixas do Grupo JRC foram criadas no laboratório, sem número. O cadastro de HOYA e Samaritano não foi associado ao Grupo JRC. Não confundir organizações do Broker com o tenant da infraestrutura Sytel.

Em Canais → WhatsApp há configuração do provedor, callback, número, usuário, Meta ADS, Flow com ponto de extremidade, clientes sem identificação e controle de repetição. A presença de opções não confirma ativação. Os campos de atendimento preenchidos correspondem a início, mensagens, status, filas e validação de agente. O de encerramento estava sem URL. Não foram armazenados URLs de instâncias, chaves, usuários ou números.

## Decisões que antecedem a troca de provedor

1. **Elegibilidade.** Verificar no painel responsável pela aplicação a [verificação de acesso para Tech Providers](https://developers.facebook.com/docs/development/release/tech-providers/) e a [revisão do aplicativo](https://developers.facebook.com/docs/whatsapp/solution-providers/app-review/sample-submission). Confirmar permissões efetivas para gerenciamento e envio. O código de cadastro do Broker não comprova aprovação da JRC.
2. **Titularidade.** Para cada operação, identificar o portfólio, WABA, número, autorização administrativa, pagamento, situação, PIN sob custódia do titular, templates, idioma, qualidade, limites e inscrição do aplicativo. Não registrar segredos no inventário. Avaliar [Embedded Signup](https://www.postman.com/meta/whatsapp-business-platform/documentation/du6gzjv/embedded-signup) na WABA atual antes de concluir que precisa mover o número. Em troca de WABA, verificar a [migração de telefone](https://developers.facebook.com/docs/whatsapp/business-management-api/guides/) com o titular e o provedor. A configuração Sendfy Cloud vista na tela não informa elegibilidade ou processo contratual de saída.
3. **Formulários.** A [documentação da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog/) descreve cópia entre WABAs. Conferir correspondência de IDs e versões no destino, telas, idioma, vínculo de templates, criptografia e troca dinâmica de dados quando aplicável. O ensaio atual cobre navigate, campo escalar e retorno nfm_reply. Não publica nem copia ativos.
4. **Entrada.** GET e POST em /v1/webhooks/meta. A rota confere assinatura. O app usa resolve_meta_asset com número e WABA. Assegurar unicidade entre configuração estática e cadastro, deduplicar pelo identificador Meta e encaminhar cada resposta uma vez. Não trocar callbacks para testar contas de clientes.
5. **Saída.** Associar a espera à versão e sessão do motor, publicar intenção de envio na mesma transação e consumir pelo worker. Verificar janela e template antes do envio, reconciliar resposta incerta e guardar recibos de envio, entrega, leitura ou falha. Nunca inferir entrega a partir de conclusão do fluxo.

## Dois destinos de atendimento

| Operação | JRConversa | Omnichannel Sytel |
|---|---|---|
| Seleção e acesso | Reutilizar integração, conta, caixa, equipe ou agente. Ver attendance/handoff-readiness.ts e automations/box-routing-service.ts | Resolver perfil do servidor por empresa e caixa. Consultar filas e disponibilidade. Sem fila padrão compartilhada |
| Abrir | Reaproveitar contato associado à caixa e conversa. Ver [contrato de conversa](https://developers.chatwoot.com/api-reference/conversations/create-new-conversation) | Iniciar pelo IMBridge com histórico mínimo, registrar ID de sessão e fila. Confirmar agente separadamente |
| Volta | [Mensagens](https://developers.chatwoot.com/api-reference/messages/create-new-message) e [eventos](https://developers.chatwoot.com/api-reference/webhooks/add-a-webhook). integrations/chatwoot-events.ts valida vínculo e ignora notas privadas e mensagens marcadas pelo Broker | Confirmar como a instância envia mensagem, status e finalização ao Broker. Exigir autenticação e sessão conhecida. O IMBridge não pode deixar o retorno preso à Ligo |
| Fechar | Reconciliar resolução, titular da sessão e retomada da automação | Validar script Live, recebimento no Agent Desktop e encerramento real. Conferir expiração sem URL definida e retorno após desconexão |

A [visão geral do Softdial](https://sytel.com/what-we-offer/flexible-contact-center-software/) descreve distribuição entre filas e agentes. O contrato específico vem da instância. Ver [evidências IMBridge](backend/SYTEL_IMBRIDGE.md) e as duas direções da Ligo, [entrada na integração](https://docs.bots.digitalcontact.cloud/#/endpoint-cliente) e [retorno](https://docs.bots.digitalcontact.cloud/#/endpoint-boteria). Não publicar /human/* por suposição. Validar em laboratório se a URL de retorno é configurável e como resolver sessão, segredo, mensagem, mídia, recibo e finalização. Adotar chave de correlação por organização, caixa, conversa, versão da atribuição e ID externo. Ao trocar destino, encerrar a atribuição anterior e rejeitar retornos atrasados.

## Paridade de criação e execução

- **Importação.** O R2 tem 524 nós, 516 ligações, 41 regras globais e 124 scripts. A revisão de inventario.json converte os 33 métodos em configurações incompletas por ID. Nenhum script executado. Reescrever por entradas, saídas e exemplos autorizados, com atenção aos 167 nós sem caminho local confirmado. Confirmar desvios manualmente, incluindo sete comparações sem destino. Para clientes sem R2, obter exportação ou transcrever mapeamentos autorizados com revisão de versão.
- **Flow.** A biblioteca contém 142 referências. Os 15 atalhos e a prévia de formulário não equivalem a 142 implementações. Priorizar menus e URA de texto, validação, grupos, retorno, horários, timers, dados, consentimento, mídias e transferência. Voz e DTMF exigem validação própria.
- **API v2.** GET, POST, PUT e PATCH com destino HTTPS fixo e revisão de credencial. As operações de escrita aceitam JSON e dois cabeçalhos adicionais controlados. Sem repetição automática em escrita. Restam mapeamento de campos individuais, revisão dos contratos por endpoint e prova de efeitos fora do simulador.
- **IA.** A origem separa NLU e Lira, esta voltada a documentos privados. A tela NLU de JRC indicou ausência de provedor. Não inferir ausência de IA em scripts ou integrações. Broker já tem geração, classificação, extração e resumo. Faltam validar confiança, rota de dúvida e recuperação documental segregada com fontes e autorização. O modelo de API e IA exige configuração antes da publicação.
- **Relatórios.** A origem mostra Dashboard, Status real-time, Histórico de mensagens, Log de erros, Log criador, Central de relatórios e Modelos de Relatório. O dashboard observado estava vazio e permitia adicionar indicador. O Broker mostra contagem dos rascunhos carregados e relatório de execuções por período. Faltam indicadores configuráveis, sessões ativas reais, trilha de criação, comparativo por bot e exportação com escopo e mascaramento. Medir tentativas, aceites, transferências, tempo até agente, abandono, falhas e entrega por recibo.

## Homologação antes de desligar qualquer origem

Usar números de laboratório e formulários próprios. Para cada perfil, executar todas as saídas do grafo com exemplos sintéticos. Registrar critérios por canal, versão e cenário. Validar retomada após reinício, respostas fora de ordem, duas empresas com o mesmo contato, reentrada, timeout, falha do agente e indisponibilidade de API. Correlacionar intenção, recibo, fila, atendimento efetivo, resposta no aparelho e encerramento. Verificar ausência de eco, vazamento e perda de contexto.

Recomenda-se piloto interno com uma caixa Grupo JRC de titularidade confirmada, depois as demais e só então cada perfil dos clientes. Manter canal antigo protegido e plano de retorno específico por número. Migração, troca de rota, envio e publicação não foram executados. WebChat, Zendesk, Evolution e sistemas acessórios estão fora da entrega atual. A integração Sytel ao vivo fica para depois do canal e do motor.
