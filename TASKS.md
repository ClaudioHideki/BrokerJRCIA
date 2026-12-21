<!-- jrc-operational-init:v1 -->
# Backlog operacional — Broker JRC

## BRANEF · Validação local de 21/12/2026

- [x] Corrigir a leitura do destino no simulador de transferência com coleta e a validação da distribuição pelo time. Manter as restrições da caixa.
- [x] Preservar o bloqueio da URA até a confirmação da central quando o ciclo anterior retém a atribuição. Manter a decisão humana diante de uma intervenção posterior.
- [x] Filtrar dias, indicadores e CSV pelo intervalo em UTC e por resultados de entrega. Build e 211 testes direcionados aprovados, além de 70 testes de integração em banco isolado.
- [ ] Homologar um ciclo completo com o JRC de teste, conferir a configuração de reentrada do canal e verificar o recebimento da saudação uma única vez. Nenhuma publicação efetuada.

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
