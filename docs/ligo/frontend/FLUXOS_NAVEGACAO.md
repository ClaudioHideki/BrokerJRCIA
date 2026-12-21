# Navegação

- **Montar do zero** — Criar bot → Do zero → nome → Criar e abrir editor → Blocos. Escolha um tipo, dê nome à instância e configure suas saídas. A primeira inserção liga o início vazio. No mapa, use o botão Blocos para reabrir. Em telas pequenas, use Mais para salvar.
- **Importar** — Criar bot → Arquivo JSON → Blocos do arquivo → Importar rascunho e abrir editor. Confira os [formatos e limites](../BIBLIOTECA-BLOCOS.md) e o JSON de exemplo antes de usar um arquivo da empresa.

- **Ensaiar o vínculo sem número** — Flows e automações → cartão → Opções → Simular vínculo com caixas. A mesma opção está em Canais. Escolha uma ou duas caixas de exemplo, confira o responsável anterior, revise e simule. Testar conversa abre o Playground do rascunho. O perfil Leitor pode usar o exemplo genérico pelo painel de uma empresa sem caixas.
- **Resolver uma conexão pendente** — Painel → Conferir conexão. A criação de um rascunho continua disponível. Apenas canal pronto e conectado pode receber o vínculo no seletor.

- **Criar** — Flows e automações → Criar bot → Nova automação → Modelo inicial → Nome → Criar e abrir editor. A definição começa em rascunho.
- **Editar identidade** — Automações → Buscar bots → Estado do bot → Opções → Configurações → Nome → Salvar alterações. Se o novo nome deixar de corresponder à consulta, limpar os filtros. Diante de conflito, fechar e atualizar a lista.
- **Localizar** — Editar → Localizar bloco → nome, tipo ou ID → resultado ou Enter. O inspetor acompanha a seleção. Escape limpa a busca. Visão geral ajusta o enquadramento.
- **Simular** — Playground → Mensagem de teste → data e hora UTC → Testar → Próxima resposta → Enviar resposta no teste → Respostas. Examinar variáveis e etapas. Nenhum canal necessário.
- **Importar** — Nova automação → Revisar mapa da Ligo (R2) → conferir origens, grupos e pendências → salvar e reabrir pelo histórico. Credenciais e scripts da origem ficam de fora.
- **Operar** — Caixas vinculadas e operação preserva o percurso JRC existente. Configurar uma caixa e publicar continuam ações separadas da criação.

### Converter uma condição revisada

1. Abra Criar bot → Revisar mapa da Ligo (R2) e selecione o mapa.
2. Em Simular condições do inventário, carregue o inventário R2 e escolha uma condição. Abra o diagrama correspondente na seleção da prévia.
3. Verifique a comparação e as duas saídas no mapa. Informe uma variável nativa e um valor literal próprio. Se o destino alternativo estiver confirmado, selecione-o e clique em Aplicar condição à prévia.
4. Revise o nó convertido. Use Desfazer condição para restaurar a referência original. A troca de inventário ou mapa reinicia a adaptação.
5. Crie o rascunho individual e reabra o editor. Confira as duas portas e substitua os demais blocos pendentes. A decisão não ativa canal nem publica versão.

### Descrição

Criar bot → Nome da automação → Descrição do bot → Criar e abrir editor. Voltar à listagem para conferir o cartão. Para trocar ou remover a descrição usar Opções → Configurações → Descrição do bot → Salvar alterações. Limpar o texto remove a descrição.

- Editor → Referência Ligo → Chatbot ou URA → procurar por termo, categoria ou ID → conferir nome e categoria. No chatbot com atalho disponível, adicionar e revisar a configuração nativa. Fechar a biblioteca mantém o filtro. Nenhuma consulta altera o grafo.
- Menu → limite de tentativas → mensagem de erro e prazo → armazenamento → validar → salvar rascunho → reabrir e simular uma entrada inválida seguida de uma válida.

## WhatsApp oficial e rotas de chatbot

1. /channels/meta/connect → filtrar por ID do número, WABA e estado. Selecionar uma conexão não revogada. O identificador numérico vem da API. A interface não consulta o telefone completo.
2. Flow da caixa abre /channels/:id?area=flow. A aba só carrega após obter a caixa ativa da empresa. Para criar um bot, Abrir chatbots segue para /automations?channel=:id&area=flow.
3. Listagem → criar ou editar → voltar à caixa. O parâmetro area acompanha o contexto. Sem ele, permanece a navegação anterior. A tela de destino confere o vínculo. Ativação exige ação separada e autorização.
4. Editor → Referência Ligo → Formulário → configurar captura → Adicionar pergunta → configurar a próxima variável → Revisar caminhos → Todos os blocos → selecionar um bloco → salvar → reabrir. O teste de navegador cobre o vínculo next após recarregar.
5. Revisar caminhos também funciona em consulta. A lista usa nomes dos blocos e portas técnicas. O foco centraliza a seleção sem editar o mapa. A validação local não atesta a disponibilidade do canal, o acesso aos recursos ou o atendimento humano.

### Abrir e conferir uma prévia de WhatsApp Flow

WhatsApp oficial → Abrir chatbots → Nova automação ou Editar → Buscar bloco → WhatsApp Flow · Prévia. Caminho alternativo pelo catálogo de referência → Chatbot → JRC-024. No inspetor, escolher uma conexão ou usar a sugestão de caixa atual, informar ID do Flow e tela inicial, editar mensagem e botão, conferir dados da prévia e salvar. Usar apenas em rascunhos. O nó bloqueia publicação e simulação do grafo. Para voltar ao fluxo executável, remover o nó e conferir as saídas no revisor.

## Cadastro e ensaio

Canais → WhatsApp oficial → Caixas do WhatsApp oficial → uma área por linha → Salvar caixas → reabrir. Vincular somente após identificar uma conexão pronta. A autorização Meta, a criação de caixa de atendimento externa e a ativação de bot são etapas separadas. Editor → WhatsApp Flow → salvar rascunho → Playground → responder, falhar ou expirar.

## Do mapa ao ensaio

Revisar mapa da Ligo → Diagrama → Conferir caminhos → Destino para revisão → selecionar etapa → Limpar filtro. Para menus, revisar textos → Incluir textos literais → Criar ensaio de menu → reabrir no editor. Para importar a estrutura completa, manter textos desmarcados e importar os diagramas. [Passos por operação](../FLUXOS_HOYA_SAMARITANO.md).

## Dos contratos ao rascunho

Novo bot → Revisar mapa da Ligo → Mapa da Ligo → Plano de revisão → Contratos e rotas → conferir destinos → Aplicar adaptações revisadas → nova revisão → salvar. Usar Criar ensaio de API para criar um grafo independente sem associação de origem ou canal. [Guia de uso](../CONTRATOS_E_ROTAS.md).
