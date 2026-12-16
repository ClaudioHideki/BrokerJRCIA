# Painel e edição do Flow · 16/12/2026

## Como encontrar os recursos

Em Flow, confirme a empresa no seletor da console e abra **Painel do bot** no cartão. As contagens descrevem o rascunho e os diagramas da lista carregada. Limpe os filtros e carregue todas as páginas para obter a árvore completa. A versão ativa e as métricas de operação são conceitos distintos. Não há contagem de mensagens deduzida do número de blocos.

| Área observada na interface da Ligo | Aplicação no Broker e limites |
|---|---|
| Empresa, plano, perfil, bots, URAs, novidades e relatórios | O seletor JRC define a organização. As permissões valem por organização. Relatório de execuções no Flow. URA adiada |
| Bots, busca, estado e opções de editar fluxo, canais, clonar e excluir | Cartões, filtro, painel, mapa, configurações, caixas e arquivamento. Clonagem por ID e exclusão permanente sem equivalência |
| Resumo mensal e canais | Resumo de diagramas, blocos, scripts, saídas, APIs e acesso às execuções. Mensagens recebidas e enviadas do mês ainda exigem atribuição ao bot |
| Identidade, foto, nome, descrição, contas e privacidade | Nome e descrição com revisão para quem pode editar. Foto, contas e política de privacidade por bot em aberto |
| Canais e segurança | Caixas vinculadas, números Meta conforme papel e blocos WhatsApp Flow. Nenhum vínculo criado por navegação |
| Atendimento humano personalizado | Localizador de transferências. A origem mostra início, encerramento, mensagens, status, filas e disponibilidade. Nenhuma credencial ou URL copiada. Presença real e Sytel adiadas |
| Comportamento | Acesso a início, capturas, menus, condições e horários. Simulação de rotas, escala e inatividade. Folgas e pesquisas globais pendentes |
| Integrações | Localização de blocos HTTP, SQL e domínio. Catálogo externo fora desta entrega |
| Inteligência artificial | Localização dos blocos JRC disponíveis. NLU e Lira sem equivalência integral |
| Fraseologia | Mensagens localizáveis por bloco. Biblioteca compartilhada ainda pendente |
| Forks | Histórico de versões. Fork independente pendente |
| Variáveis e Script | Índice pesquisável, atalhos ao bloco, inserção no cursor, teste sem gravação e alteração de rascunho por administrador. A origem oferece Padrão, Não armazenar, Criptografar e Bot. Não atribuir ao Broker retenção ou criptografia que não foram implementadas |

## Criar e alterar

1. Em **Scripts e variáveis** procure pelo nome da variável, bloco ou diagrama. O link leva ao inspetor. No mapa em tela cheia, use **Scripts** ou **Variáveis**. Em telas estreitas consulte **Mais**.
2. Com permissão, use **Criar script** ou Blocos → Programação → Script. Em **Editar script**, defina a variável de saída e o modelo de texto. **Adicionar variáveis** insere uma referência no cursor. Para uma atribuição simples use **Criar variável** e configure nome e valor no bloco. A atribuição só ocorre quando o bloco é executado.
3. Para compor uma saudação use `Olá {{nome}}`. A variável deve existir nessa etapa da conversa. `{{message}}` usa a mensagem atual no motor e a última resposta no ensaio agrupado. Teste com valores fictícios. **Aplicar ao bloco** altera o mapa local. Conecte o bloco, **Salvar mapa**, reabra a mesma revisão e confira. Cancelar o diálogo descarta o experimento. Leitor pode experimentar sem gravar.
4. O motor regular e a prévia agrupada usam o mesmo contrato em `packages/contracts/src/grouped-flow.ts`. A operação template suporta texto, maiúsculas, minúsculas e remoção de espaços nas pontas. Nome de até 64 caracteres, modelo de até 1.000, até 32 referências simples e saída de até 4.096. Uma entrada inexistente interrompe a regra. O conteúdo de uma variável não é reinterpretado como código ou modelo.
5. A API usa POST /v1/automations para criar e PUT /v1/automations/{id} com revisão para salvar. O grafo existente do rascunho contém a regra. GET confere a persistência. A prévia é POST /v1/automations/{id}/grouped-preview. Sem migração ou worker novo. O editor não importa JavaScript da origem.

## Evidência do sexto POST

Na versão publicada, o Falar Corretor enquadrado mostra 24 blocos e 23 conexões. As duas cadeias continuam distintas. A busca por ID de #78 no material da Construtora retornou o próprio cadastro e a aresta de saída para #80. Menções pelo nome também aparecem em outros títulos, inclusive no escape de uma condição para a pergunta de motivação. Uma coincidência de texto não demonstra uma ligação.

Seguindo o [guia de evidências do REA](https://github.com/weltonJRC/reverse-engenharia-/blob/HEAD/docs/cli.md), a CLI rea-agents 7.1.0 analisou em contêiner desconectado uma projeção numérica local dos 178 blocos, sem scripts, identificadores externos ou textos do cliente. Cada módulo representa um bloco. Imports representam conexões, saltos, grupos, escapes e gatilhos conhecidos. A projeção reúne destinos iguais e ignora condições na análise de alcance. Os 195 pares não substituem as 176 saídas do inventário nem as 185 arestas da representação JRC.

Do grafo de módulos do REA, 141 blocos são estruturalmente alcançáveis a partir do início. O #97 está entre eles. O #98 só tem #85 como predecessor. Retrocedendo, a única cadeia é #78 → #80 → #79 → #96 → #84 → #85 → #98. Nenhuma entrada aponta ao #78. A condição de horário verdadeira após os três campos permite o POST. O outro ramo segue para #90. O atalho no simulador não é um gatilho do bot. Uma ação externa ou outra revisão exigiria evidência específica. Não há inspeção do servidor proprietário, execução do código do cliente ou chamada real.

Evidência do modelo `ev_6f2285cd1af21e7050602be4826fb62952bf6e7127415a755e6bac877b830198`. O resultado vale apenas para a cobertura do modelo e os painéis observados. Próxima verificação útil é correlacionar uma sessão autorizada que tenha chegado ao #98 com a versão e o evento anterior ao #78. Não registrar conteúdo de conversas.

## Entrada do Flow, empresas e biblioteca

Em Bots, pesquise pelo nome ou ID. A empresa selecionada vem da sessão autenticada. A troca usa a operação existente do console e reinicia a lista. Não há varredura das empresas de outros usuários. O acesso por caixa mantém a empresa do contexto. A lista mostra o ciclo de vida do rascunho. Uma versão publicada não comprova número vinculado ou atendimento em curso.

| Caminho | Resultado esperado | Limite |
|---|---|---|
| Empresa → Bots → Criar bot | Escolher modelo, nome, descrição e abrir rascunho | Proprietário ou administrador com edição habilitada |
| Nome do bot ou Opções → Painel do bot | Diagramas e blocos da mesma empresa | Indicadores limitados aos diagramas carregados e aos filtros |
| Opções → Scripts e variáveis | Localizar produção de dados, abrir bloco, experimentar com valores fictícios | Operações tipadas, sem JavaScript arbitrário |
| Opções → APIs e webhooks | Buscar por nome, método ou domínio HTTPS. Abrir o bloco para conferir URL, credencial e retorno | Não exibe caminhos e parâmetros no resumo. Não dispara chamadas |
| Opções → Testar fluxo | Playground abre sem executar. Acionar o teste explicitamente após salvar | Exige permissão de simulação. Não testa o provedor |
| Filtros e indicadores | Estado, arquivados, indicadores, Meta e relatório | Bot conta uma vez mesmo se houver muitas APIs em subdiagramas |
| Biblioteca → Disponibilidade do bloco | Separar atalhos de configuração, prévias e consulta. Pesquisar webhook ou variáveis | Depende do catálogo do ambiente e do contexto |
| Pesquisa | Insere menu com notas de 1 a 5. Editar pergunta, nome de variável e destinos | Sem serviço NPS externo |

Catálogo de referência com 82 entradas de chatbot e 60 de voz. No canvas com catálogo completo e suporte à prévia há 16 atalhos básicos, uma pesquisa local, uma prévia de WhatsApp Flow e 64 referências de chatbot sem inserção direta. São atalhos e adaptações, não comprovação de equivalência integral dos painéis. Telefonia e Sytel permanecem adiadas.

### Critério para migração por empresa

1. Confirmar para cada jornada da HOYA e da JRC o diagrama de entrada, os destinos de cada saída, as variáveis de sessão e os contratos dos scripts. Repetir a edição e a reabertura do rascunho em duas organizações.
2. Validar destinos autorizados, credenciais por empresa, payload, respostas de sucesso, falhas, tempo excedido e entrega incerta com serviço de teste. Os testes simulados não autorizam envio ou reenvio real.
3. Conferir número oficial e roteamento por caixa, WhatsApp Flow, respostas correlacionadas, transferência e retorno do JRConversa. Comparar uma jornada representativa ponta a ponta com a origem e verificar histórico e indicadores.
4. Resolver o gatilho anterior ao bloco 78 na Construtora e os demais caminhos isolados com evidência da versão e da sessão. Não criar uma entrada artificial no atendimento real.
5. Antes de qualquer migração, registrar a versão testada, a cobertura por cliente e os desvios aceitos. Nenhuma migração foi liberada por esta alteração.

## Entrada pelo painel da empresa · 16/12/2026

O login do cliente pede apenas e-mail e senha. Depois da seleção da organização o destino é /dashboard. Os três atalhos levam a /channels, /automations e /relatorios. Os atalhos ficam disponíveis mesmo se a consulta dos indicadores falhar. Com sessão válida os links diretos continuam abrindo o módulo. O acesso administrativo permanece separado em /jrc. Validar com App.test.tsx, OrganizationSelect.test.tsx, SessionProvider.test.tsx e AuthorizePage.test.tsx.
