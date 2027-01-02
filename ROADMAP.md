<!-- jrc-operational-init:v1 -->
# Roadmap operacional — Broker JRC

- [x] Incluir os dois espelhos no planejamento de capacidade e reduzir as transações de disponibilidade sem mudar o consumo das filas. [Decisão e verificação](docs/adr/0026-workers-e-sinais.md)

O [webhook de segundo aplicativo](docs/operations/meta-partner.md) mantém uma caixa e um número por escopo. O aceite de produção depende de testes de entrada, autorização de resposta e mídia no canal designado.

- [x] Impedir no Compose de referência que o espelho ao vivo receba o token de envio do aplicativo parceiro por herança. A conferência do Compose efetivo no Dokploy continua pendente.

- [x] Montar a [Jade nativa](docs/adr/0021-jade-nativa.md) com subfluxos, voz, confirmação do cliente e transferência por time.
- [x] Conferir o escopo da Jade também ao ativar o atendimento pelo canal, aproveitando a leitura de versões dos subfluxos.
- [ ] Homologar os fornecedores e os recibos das duas pontas antes da [troca controlada de mensagens](docs/operations/jade-migracao.md).

- [x] Mapear e exercitar as [142 opções configuráveis](docs/validation/flow-142-etapa2.md) com dados sintéticos e distinguir ensaio local de execução por fornecedor.

- [x] Integrar localmente as revisões do editor e dos eventos da central para [autoria e respostas configuráveis](docs/adr/0018-flow-autoria-e-respostas.md).
- [ ] Validar permissões em clientes de teste, chamadas, sincronização documental e conectores com recibos antes da ativação por empresa.

- [x] Separar histórico observado e controle de saída conforme a [decisão 0016](docs/adr/0016-meta-observacao.md).
- [x] Organizar a [biblioteca por categoria](docs/operations/flow-blocos-editaveis.md) e conferir os [caminhos e contextos de fila](docs/operations/flow-rotas-e-filas.md) em simulação.

- [x] Conferir os [63 tipos do Flow com dados fictícios](docs/operations/flow-homologacao-logica.md), incluindo a volta ao motor, os recibos e o transbordo sem rede.

- [x] Preparar a [revisão dos 63 conectores](docs/operations/flow-conectores.md) com conversão local, consultas configuráveis e ensaio de recibos em banco descartável.

- [x] Abrir a [configuração individual de blocos do Flow](docs/operations/flow-blocos-editaveis.md) nas duas guias da biblioteca e manter as ações sem integração em rascunho.

- [x] Levar o [simulador isolado ao Zero](docs/operations/flow-lab-zero.md) e conferir a continuação das conversas após respostas sintéticas do n8n.

- [x] Incluir a [tradução estática e as regras de simulação](docs/adr/0016-flow-regras-isoladas.md) com revisão por bloco e trava de compatibilidade.

- [x] Adicionar [revisão isolada do n8n no Flow](docs/operations/n8n-flow-imbridge.md) com validação de destino, dono e confirmação de transferência.
- [x] Verificar a [escuta de teste do n8n](docs/operations/n8n-flow-lab.md) a partir da API com eventos sintéticos e simular rascunhos agrupados sem vínculos.
- [ ] Concluir regras de negócio, credenciais e homologação bidirecional antes de habilitar agentes e filas.

- [x] Consolidar a linha de login/Meta, os ajustes operacionais de 22/12 e as filas interativas na linha de desenvolvimento da BRANEF. A [decisão 0014](docs/adr/0014-branef-workers.md) distingue a imagem do backend dos serviços que a executam.

Referência inicial: INIT solicitado pelo usuário em 2026-11-13. É uma trilha documental Brownfield, não uma declaração de conclusão do produto.

## Fase 1: Fundação e alinhamento de contexto

- [x] Identificar o projeto e preservar as regras existentes em AGENTS.md.
- [x] Organizar o domínio em docs/domain/ e a arquitetura em docs/architecture/.
- [x] Configurar o pipeline documental de tarefas em TASKS.md e o registro ADR.
- [ ] Revisar os mapas iniciais com os responsáveis do projeto e manter as fontes atualizadas.

## Fase 2: Operação e desenvolvimento ativo

- [ ] Homologar ownership, captura live/histórica e custódia sem ativar produção por inferência.
- [ ] Conferir CI, imagens e runtime separadamente; não fazer replay cego de UNKNOWN.
- [ ] Registrar critério de aceite, teste pertinente e evidência de cada alteração funcional autorizada.

## Fase 3: Estabilização e manutenção

- [ ] Documentar casos de borda comprovados e dependências operacionais.
- [ ] Otimizar rotinas repetitivas somente após medir a necessidade.
- [ ] Revisar proveniência, isolamento e versões a cada candidata de release.

Veja [TASKS.md](TASKS.md). Roadmaps e planos anteriores continuam válidos no seu escopo.

## Incremento de publicação — 16/11/2026

- [x] Proteção de retenção, protocolo de persistência e correção do seletor Flow publicados após CI/E2E e verificação de runtime.
- [ ] Aceite físico e reconciliação operacional de grupos, distribuição, acervo antigo e Meta oficial. Não ativar captura ou reenviar UNKNOWN por inferência.

[Recibo da publicação](docs/implementation/release-20261116-result.md).

## Incremento outbound — 17/11/2026

- [x] Publicar admissão restrita da resposta humana comprovada e PATCH de recibos multipart após TDD/CI/E2E.
- [x] Confirmar entrega real de texto, imagem e PDF; manter UNKNOWN antigo protegido.
- [ ] Concluir diagnóstico de MIME do áudio, segundo contato e inspeção final de runtime. [Recibo parcial](docs/implementation/outbound-repair-20261117-result.md).

## 15/12/2026 · Prioridades da consolidação

1. P0 em validação sintética. Admissão, filas e PostgreSQL, Evolution e JRConversa. Completar medição e homologação operacional.
2. P1 em desenvolvimento. Consolidar o Flow R05, completar o editor e o motor e validar a Construtora como jornada de referência.
3. P2 após estabilização. Meta, JRC Institucional, Agência, ensaios segregados HOYA e Samaritano e relatórios.
4. P3 posterior. Sytel e voz. Sem frente de substituição da Evolution.

[Checkpoint técnico e próximos critérios](docs/CONTINUIDADE-CODEX.md)

## 17/12/2026 · Validação do Flow R05

Os testes de regressão cobrem criação pelo editor e reabertura no PostgreSQL. A próxima etapa é o aceite com edição no LAB e, separadamente, a conferência dos canais, workers e números oficiais por empresa. Ver [checkpoint da candidata](docs/ligo/CONTINUIDADE.md).

## Operadora em 22/12/2026

[API e migração 0104](docs/meta-review/PUBLICACAO.md) em revisão local. Planejar retirada do transporte por organização após validação.

- [x] Disponibilizar a visão oficial da Meta por escolha na interface, sem condicionar a navegação ao slug da empresa.
