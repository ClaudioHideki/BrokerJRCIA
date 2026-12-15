# Broker JRC · checkpoint de consolidação de 15/12/2026

**Candidata para o LAB** na branch `codex/broker-p0-r05-20261215`. Base 88f6a0e (7181bd0 e aa8c726), main de referência 0298185. Admissão QR com concorrência limitada por canal, leitura compartilhada em andamento e coalescência de repetições idênticas em v1. Ver [medições](testing/RESULTADOS.md). Registrar separadamente SHA de CI, digests das imagens, reconciliação R05 no LAB e aceite físico. Sem promoção para produção.

[Inventário e versões](broker/01-INVENTARIO-ATUAL.md) · [Topologia editável](broker/02-ARQUITETURA-ATUAL.md) · [Decisão de banco](adr/0011-consolidacao-r05-e-qr.md) · [Resultados](testing/RESULTADOS.md) · [Matriz de paridade](ligo/02-MATRIZ-PARIDADE.csv) · [Painel local](ligo/dashboard/index.html)

## Flow · mapa da Construtora · 15/12/2026

A revisão Web sobre eb739e8 acrescenta o mapa em tela cheia, busca e navegação entre diagramas e nós. O acesso Leitor consulta o mapa. Ferramentas retorna aos controles anteriores. O administrador pode importar o mapa com títulos e opções. Ver [limites da importação](ligo/07-JORNADAS.md). A revisão não muda permissões, migrações nem execução. Conferir CI, imagem Web e navegação na VM separadamente.

## Revisão do LAB

[Histórico R05 original](adr/0012-historico-r05-lab.md) conferido em leitura. A primeira CI de f7cdcd7 identificou uma simulação defasada da consulta de espelhamento. A revisão cobre com e sem destino e preserva a asserção de agendamento. Na VM passaram 139 testes dirigidos de mensagens e quatro de reconciliação em PostgreSQL descartável. As execuções de CI e imagens devem corresponder ao SHA da nova revisão.

## Prioridades de continuidade

| Frente | Entrega com evidência | Próximo critério |
|---|---|---|
| P0 · PostgreSQL e workers | [Consulta de fila medida](broker/05-POSTGRESQL.md), triagem de ociosidade, seleção de incertezas por empresa | Reduzir espera sob concorrência e reproduzir com múltiplas caixas e perfis de tráfego |
| P0 · Webhook | Diagnóstico SQLSTATE limitado, recibo após persistência, atalho de elegibilidade para reentrada física | Repetir a carga com rede, histórico, observadores e mídia. Medir p95 e p99 em regime contínuo |
| P0 · Evolution | [Histórico de transições](broker/07-EVOLUTION.md), com relógios e vínculo | Conferir um ciclo de desconexão e recuperação autorizado em laboratório. Não parear automaticamente |
| P0 · JRConversa | [Dois sentidos simulados](broker/06-WORKERS-E-FILAS.md), recibos e incerteza preservados | Demonstrar chegada no agente e retorno no aparelho por ID correlacionado |
| P1 · Flow R05 | Integração com dois históricos de banco, edição e persistência de menu, testes em dois tamanhos | Aceite de operador e migração ensaiada da instalação candidata em projeto separado |
| P1 · Construtora | [11 diagramas e testes de menus](ligo/07-JORNADAS.md) | Confirmar 72 nós sem alcance local, 35 scripts, seis APIs e sete transferências humanas |
| P1 · Editor e motor | Prévia reversível e validação no editor. Blocos sem contrato continuam sob revisão | Completar os 65 painéis, propriedades, subfluxos e saídas com evidência funcional e execução segura |
| P2 · Meta | Verificação de isolamento das caixas e espera de respostas. Publicação de WhatsApp Flow permanece bloqueada pelo contrato | Homologar número, proprietário do transporte, envio, correlação, resposta, prazo e falha |
| P2 · JRC e Agência | Menus R05 de demonstração | Reproduzir regras reais do atendimento e evidenciar o transbordo sem criar regras comerciais |
| P2 · HOYA e Samaritano | [17 diagramas, 445 nós, 396 ligações](ligo/FLUXOS_HOYA_SAMARITANO.md). Oito ensaios de 48 cartões de API e 23 adaptações de 107 scripts no levantamento anterior | Restam 40 cartões e 84 scripts nesse recorte. Confrontar separadamente as 124 ocorrências do acervo R2. Sem POST externo |
| P2 · Indicadores | 25 referências de relatórios no catálogo | Reconciliar denominadores, eventos e filtros antes de afirmar equivalência |
| P3 · Sytel e URA | Adiados | Definir contrato autorizado após a homologação do atendimento base |

## Retomada

1. Conferir a branch, as diferenças locais e as revisões remotas antes de continuar. O checkout isolado foi criado porque a branch sugerida já existia. O checkout anterior tem mudanças próprias.
2. Repetir as suítes da [matriz de testes](testing/RESULTADOS.md). O submódulo Evolution deve corresponder ao gitlink fa09d37892cdbb1d65a250155d293d92230c5b30. A validação local reutilizou dependências instaladas com referências dos pacotes JRC apontadas para a candidata. Na VM, os fontes foram recompilados numa imagem de testes com as dependências existentes.
3. Para um futuro ambiente de homologação, revisar a origem do esquema com o responsável, aplicar o procedimento correspondente à [ADR 0011](adr/0011-consolidacao-r05-e-qr.md) somente em alvo autorizado e verificar as permissões com o papel de execução. Preservar volumes, credenciais e os números em uso.
4. Só tomar decisão de publicação após CI do SHA final, revisão de diferenças da versão vigente, teste de carga e plano de reversão por serviço. Inventariar produção novamente quando houver autorização específica. WAHA, Broker B, telefonia e troca de provedor ficam fora desta etapa.
