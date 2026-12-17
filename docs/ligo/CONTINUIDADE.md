# Ligo no Broker JRC · 14/12/2026

## Manual nativo, payloads e Script · 17/12/2026

O [Manual do Flow JRC](MANUAL-CONSTRUTOR.md) também está no **?** ao lado de cada bloco. A pesquisa do índice, as instruções e os exemplos funcionam sem abrir outro site. O catálogo separa inserção, prévia e consulta. A ajuda interna substitui os links do levantamento anterior. A busca do celular precisa manter o primeiro resultado visível dentro da biblioteca.

- No mapa, escolha Texto, capture uma resposta e use o nome simples no campo da variável. No texto use `{{nome}}`.
- Em Script, edite pelos campos ou pelo JSON de `scriptV1`. O motor admite composição de texto, atribuição, tradução de valores e leitura de contexto. Faça o teste com exemplos fictícios, aplique ao bloco e salve o rascunho. JavaScript arbitrário continua bloqueado.
- Em API v2, configure a URL HTTPS permitida e uma referência de credencial da organização. GET usa a consulta. POST, PUT e PATCH admitem corpo JSON de até 32 KiB. Referências isoladas preservam o tipo. A prévia local não faz chamada nem grava as amostras. Ligue as respostas de sucesso, erro, timeout e resultado desconhecido e trate cada saída antes de ativar uma caixa.
- A contagem de 35 tipos nativos do Broker se sobrepõe aos atalhos. Dos 82 itens de chatbot, 18 têm atalhos de configuração, um tem prévia e 63 servem para consulta. Os 60 de voz são referências. A entrega externa de WhatsApp Flow segue bloqueada e Sytel permanece fora deste corte. Nenhum desses números comprova migração de cliente.
- Publicar a imagem não publica um rascunho, não transmite mensagens e não troca o responsável de uma caixa por si só. Conferir permissões, perfil de API, isolamento de tenant e recibos antes de homologar cada jornada. Preservar o escopo de reentrada individual da Branef.

**Evidências da primeira candidata.** `d3586b6` na branch `codex/broker-flow-rc-20261217`, com [imagens assinadas](https://github.com/ClaudioHideki/BrokerJRCIA/actions/runs/50125965766) e proveniência conferida na VM. Os quatro serviços do LAB usaram os digests `139c254abfd0` e `3bf340f68b5c`, com os outros cinco preservados. A [CI de navegação](https://github.com/ClaudioHideki/BrokerJRCIA/actions/runs/50125256685) apontou seis falhas de contraste, rolagem da biblioteca e cadastro QR com a cota compartilhada. Não promover essa primeira imagem. A base produtiva conferida em leitura tem as 99 primeiras migrações exatas, incluindo mídia QR. O ensaio independente em PostgreSQL temporário 16.4 conferiu 99 → 104, repetição idempotente e a prontidão de leitura do runtime novo, da API anterior e do worker com a regra específica da Branef.

## Histórico anterior · Construtor por categoria, regras e persistência · 17/12/2026

Use o [manual com os nomes e as fontes](MANUAL-CONSTRUTOR.md), a [biblioteca](BIBLIOTECA-BLOCOS.md), o [exemplo de visita](exemplo-visita.json) e a [matriz de rotas](MATRIZ_FRONT_BACK.md). O catálogo de referência foi conferido por finalidade. São 82 blocos de chatbot distribuídos em 12 categorias, 56 vínculos com 55 artigos específicos e 26 itens sem artigo individual localizado. A aba de voz permite consultar 60 itens em dez grupos. As páginas do manual não equivalem a painéis da Ligo inspecionados individualmente.

- **Código.** Checkout `codex/broker-flow-rc-20261217` em `fd2467a`, mais alterações locais preservadas, incluindo o trabalho anterior da Construtora e de múltiplas caixas. O remoto da candidata segue em `b27e6b6` e a main conferida em `0298185`. Sem commit, push, CI remota, publicação no GHCR ou deploy em produção nesta etapa.
- **Editor e motor.** Novos tipos `redirect` e `annotation`, 35 tipos disponíveis no catálogo canônico. Texto com captura opcional, validação de data brasileira, telefone com DDD, inteiro, URL e placa. Menu com até 30 alternativas e escolha de variável, tentativas e prazo independentes. Formulário com até 15 perguntas por conjunto. Temporizador com mensagens opcionais. Comparações e inclusão ordenada de regras. Pesquisa e Execução de IA aguardam questionários e intenções. Avaliação simples e geração de texto ficam em Mais blocos JRC. O total exibido no chatbot segue em 18 atalhos configuráveis, uma prévia de WhatsApp Flow e 63 consultas. Esses atalhos são adaptações JRC com limites documentados.
- **Testes locais.** TypeScript da API e da web, build da web, diff e 613 testes locais aprovados em 78 arquivos Vitest. A compilação indica um pacote JavaScript acima de 500 kB antes de gzip. Foi verificada a correspondência dos 504 módulos JavaScript da API e contratos com a base do LAB antes da compilação. Cinco arquivos compilados mudaram, em automations-v1, flow-question, automation-input, automation-node-definitions e engine.
- **Banco isolado.** Nas imagens locais, PostgreSQL 16 em memória fora da rede do LAB e Fastify em processo, com duas empresas fictícias, papel simulado e sem credenciais de usuário. O mesmo POST repetido preservou um ID. Gravação e reabertura chegaram à revisão 2. Leitor recebeu 403. Outra empresa recebeu 404 na leitura e na simulação e 409 na tentativa de editar, igual ao ID inexistente. Conferência direta da revisão e da anotação confirmou a integridade. Simulados sucesso, erro com correção seguido de mensagem durante a espera, escape e ociosidade. Um único rascunho, sem versões ativas ou registros na caixa de saída. Banco temporário encerrado.
- **Imagens locais da VM.** `jrc-lab/flow-api:manual-753173225219` ID `sha256:0f441b55abd387ee4145fe7653fbda406ab64e648305af00f448ccda1a30a2a5` reutiliza a base da API com digest `sha256:1f042cf078d8917ed72a96443722bca9ef53a0eb5e5e8888b6f837ec486e5916`. Web final `jrc-lab/flow-web:editor-101a00010b8a` ID `sha256:3f6ccef7618d1ddb53744a42ad11aafbd1c750d76b2f775ef924c5c47cd1d33d`. São imagens de teste por sobreposição de artefatos compilados, com os antigos arquivos estáticos de hash preservados na base web. Para uma release, reconstruir e validar o código integrado na CI do SHA final.
- **LAB.** As camadas Compose ativas depois do arquivo base são `web-abdac7393c7b.yml`, `manual-753173225219.yml` e `editor-101a00010b8a.yml`, nessa ordem, no diretório particular de sobreposições do projeto do LAB. Uma reaplicação só do Compose original pode trocar as imagens. A API e os quatro workers usam a mesma imagem. Sem alteração do PostgreSQL, Redis ou sandbox do projeto. Rede interna e bind em loopback na porta 18426. Quatro sinais dos workers, 16 rascunhos no Grupo JRC LAB, nenhuma versão ativa ou conexão de canal, três reservas Meta sem conexão. Não rodar migração do banco para este incremento.
- **Navegador.** A Construtora foi consultada como Leitor. Conferidos 11 diagramas, 55 blocos e 56 conexões na raiz, busca `sc`, categorias, links de ajuda e URA. Na oficina local o exemplo de visita respondeu a erro, correção, texto durante a espera e avanço do relógio. A oficina mantém dados da aba até a exportação de JSON. Não equivale a gravar no LAB por uma sessão editora.
- **Próximo aceite.** Continuar os painéis reais pendentes sem editar os bots da origem. Comparar menu de sugestões, sinônimos, legendas, limitações de canal, pesquisa cadastrada, intenções e APIs com respostas autorizadas. Homologar separadamente o console com permissão de edição, os workers sob tráfego de ensaio e a entrega física QR e Meta. Voz e Sytel seguem no fim. Não habilitar integrações de cliente para todas as empresas.

## Criar do zero e importar JSON · biblioteca de chatbot no LAB · 17/12/2026

Consulte o [guia e inventário de 82 blocos](BIBLIOTECA-BLOCOS.md). A criação padrão abre **Início** e a biblioteca pesquisável. O nome pertence ao bloco inserido. Reutilizar o tipo preserva a configuração das outras instâncias. Modelos de jornadas são opcionais. A prévia de JSON aceita o formato nativo e grafos avulsos, usa as rotas existentes e exige confirmação para gravar o rascunho. Não há alteração de esquema ou de autorização.

- **Comparação visual.** Conferidos no navegador os 82 nomes em 12 categorias na ordem da Ligo e do LAB, com as buscas `sc`, `api` e `formulario`. A sequência de títulos e nomes teve a mesma assinatura FNV-1a de 32 bits, 929788312. Há 18 atalhos configuráveis, uma prévia de WhatsApp Flow, 63 referências de consulta e mais 24 opções JRC no catálogo examinado. O início é único. Conferir o menu não demonstra equivalência de todos os painéis e efeitos.
- **Código.** Base local `codex/broker-flow-rc-20261217` em `fd2467a`, com mudanças anteriores preservadas e trabalho local adicional. A ponta remota observada da candidata era `b27e6b6` e a da main era `0298185`. Sem push, CI remota ou imagem de registro neste incremento. Reconciliar as frentes e testar o SHA final antes de qualquer promoção.
- **Validação.** 415 testes locais passaram em 59 arquivos selecionados do Vitest com dois workers. Compilação TypeScript e build web concluídos. O empacotamento isolado do editor embarcado passou na inspeção e não foi instalado no JRC Conversas. No navegador local com API simulada, foi possível nomear e ligar blocos, testar o Script, salvar e validar o grafo e pré-visualizar um arquivo de quatro nós. Conferidas larguras de 1280, 390 e 320 px. A suíte E2E completa ficou pendente. O importador e o motor reais foram exercitados em processo com os dois exemplos sintéticos, sem provedor. Na oficina HTML local, o Script transformou “livro de ficção” em “LIVRO DE FICÇÃO”. O Clube de leitura passou pelos três caminhos descritos no guia, inclusive nova tentativa e encerramento após dois erros. A oficina guarda revisões apenas na memória da aba e permite exportar JSON.
- **LAB.** Apenas a web foi trocada na VM em 17/12 às 16h11 UTC. Imagem local `jrc-lab/flow-web:blocos-abdac7393c7b` com ID `sha256:e5ddafc353309fe1f3180f502116d87e2d4d53b991815cb952594dd3c27a8987`. Índice servido com SHA-256 `abdac7393c7b1bc6878894b9be76253b9cdcf3583238638f958cd97e8c4b2bd4`. Manter a sobreposição de Compose do LAB `web-abdac7393c7b.yml` até a integração da imagem. Reaplicar só o Compose base pode reverter a interface. Os outros oito contêineres foram preservados. Nove serviços em execução, quatro workers com sinal recente, 16 definições sem versão ativa, três reservas Meta sem conexão, zero vínculos ou envios. As rotas autenticadas seguiram protegidas.
- **Aceite.** Construtora e Multicaixa foram consultadas no navegador da VM com perfil Leitor. Continuar com uma conta editora autorizada no LAB para criar e reabrir os exemplos pela interface e conferir o isolamento por empresa. Nenhum pareamento, publicação, mudança na main ou em produção. Voz e Sytel seguem adiadas.

## LAB da VM · ensaio com o rascunho e identidade JRC · 17/12/2026

Base local `codex/broker-flow-rc-20261217` em `fd2467a`, com alterações de trabalho. O fluxo original e o novo bot estão separados. No Grupo JRC LAB, o cliente de testes local da VM autenticou o Proprietário pela API do Broker. A criação de **LAB · QR e Meta · Multicaixa** retornou 201. A consulta por ID confirmou um único rascunho R1, com seis nós e sete conexões. A validação e as quatro simulações passaram antes e depois da troca da web. Comercial, Suporte, erro seguido de Suporte e limite de três erros foram verificados pela saída e pela variável `assunto`. Não houve publicação, troca de responsável ou envio.

- O navegador abriu ambos os editores no perfil Leitor. A Construtora R3 preservou os grafos e revisões. O principal tem 55 blocos e 56 conexões. Os 11 diagramas juntos têm 178 nós e 185 ligações.
- A evidência por opção em [Execução dos grupos](EXECUCAO-GRUPOS.md) registra 38 destinos confirmados na versão observada. As 176 saídas, somadas aos nove inícios ligados, explicam o total de 185. A comparação da versão a promover ainda precisa ser feita. A condição imediata do sexto POST é conhecida. Falta demonstrar a entrada no bloco 78 e definir Vista289 e Gate Residence.
- O painel e a lista conduzem o número pendente à conexão. No link direto, ainda se pode criar o rascunho. Com permissão de simulação, **Opções → Simular vínculo com caixas** e **Canais** usam o nome e a revisão do bot selecionado em caixas fictícias. A confirmação local não consulta canais, persiste vínculos ou executa o grafo. **Testar conversa** leva ao Playground da definição. A ativação real exige publicação, canal conectado e nova confirmação.
- A sessão de edição por API e a sessão de leitura do navegador são distintas. No LAB há 16 definições sem versão ativa, três reservas Meta sem número vinculado, nenhum canal e zero vínculos. O ensaio físico continua pendente.
- O logo oficial local foi preservado. Adicionados favicon vetorial próprio, azul e branco, navegação e botões com contraste e estados textuais. O navegador confirmou largura original de 260 px do PNG e cor de ação #115fb9.
- Só a web do LAB mudou, via sobreposição de Compose. Imagem `jrc-lab/flow-web:vinculos-5b04290ba824`, ID `sha256:5939c446363e74734fe54bf1f3f6b202f7cd9aa42afaeac411ed494cc7e98df7`. Os outros oito contêineres permaneceram idênticos. Quatro workers com atividade recente, cinco rotas e JS idênticos pelo túnel, logo e ícone verificados, quatro APIs com 401 sem credencial e acesso isolado ao embed com 403. A reaplicação da base sem a sobreposição perde a web experimental.
- Banco de teste isolado. Os 25 casos de operação passaram, incluindo vínculo do mesmo bot a QR e Meta, separação por empresa e versão, concorrência, pausa, retomada, Meta e jornada nativa. Entre as quatro verificações de consolidação houve dois tempos limite na primeira rodada. Os quatro cenários (R05, R05 de laboratório, QR e divergência) passaram em nova base isolada com o limite original. Ambos os processos PostgreSQL de teste foram encerrados.
- A compilação web e os testes de marca passaram. A rodada ampliada mais recente aprovou 191 de 192 casos, incluindo Compose, Evolution e artefatos de auditoria. O teste restante contava chamadas antes de a consulta de migrações antigas terminar. O teste agora confere o método e a rota das leituras iniciais e exige que não ocorra outra chamada ao simular. A repetição dos dois arquivos afetados passou em 23 de 23 testes, com e sem permissão de publicação. Não houve alteração do produto após a atualização web ou repetição integral da suíte.
- [Preparação para migração](PRONTIDAO-CANAIS.md). A consulta de produção encontrou versões diferentes entre os serviços e visibilidade restrita à empresa da sessão. A implantação compartilhada continua bloqueada. A CI de `b27e6b6` não cobre os novos arquivos. Sem alteração da main, push, imagem oficial ou implantação produtiva.

## Vínculo do bot às caixas por duas entradas · 17/12/2026

A base desta entrega é `codex/broker-flow-rc-20261217` em `b27e6b6`. O administrador cria, testa e publica o bot uma vez. Cada caixa conserva a sua versão e tem um único responsável pelas novas entradas. Publicar uma versão não altera as demais caixas.

- **Painel da empresa** → **Qual bot atende cada número?** → **Vincular pelo bot**. O painel resume o estado da conexão, o bot, o atendimento humano e as reservas de número oficial. Uma reserva não é um canal.
- **Flows e automações** → cartão publicado → **Vincular caixas**, ou **Opções** → **Canais**. O editor permite abrir o mesmo seletor com a versão publicada e o rascunho salvo.
- **Conexões e caixas** → **Vincular bot** ou **Gerenciar bot** → **Flow** → **Usar bot existente**. A caixa já vem marcada. **Criar novo bot** conserva a caixa de origem no editor.
- Marque caixas de QR Code e Meta oficial da empresa, revise e confirme. O fluxo informa se vai trocar o bot ou a versão. As caixas omitidas continuam como estavam. O número pendente não pode ser selecionado.
- Sem números, **Experimentar com exemplos** permite ao leitor ou administrador simular a escolha, trocar de versão e fechar o exemplo. Os dados fictícios ficam no componente e nunca vão à API. O exemplo não habilita publicação ou ativação.

### Comportamento e limites

A seleção usa o grafo publicado, lista paginada de canais e o responsável por caixa. O Broker já possui o contrato de vínculo. Para cada caixa comum, a web chama `PUT /v1/channels/:id/automation` com o bot, a versão e a revisão esperada do responsável. A primeira associação QR pode criar o canal de mensagens. A tela relê o estado para conferir o resultado.

Para departamentos, usa o canal de mensagens da própria caixa, confere o destino, o perfil salvo, equipes, agentes, saudação, atribuição automática e conflito de AgentBot. A ativação usa `POST /v1/automations/:id/bindings` com chave de idempotência e revisões do perfil e do responsável. Cada caixa depende dos próprios destinos no JRC Conversas. Transferências fixas incompatíveis continuam sujeitas à recusa do backend.

A operação é independente por caixa. O sistema preserva uma ativação bem-sucedida se outra falhar. Uma resposta incerta exige releitura. **Revisar pendentes** só inclui caixas sem confirmação. A troca de organização cancela novas tentativas. Não houve alteração de tabelas, credenciais, filas ou regras de transporte.

### Evidências

- Testes do seletor e da navegação em `FlowInboxAssignment.test.tsx`, `inbox-assignment.test.ts`, `ChannelDetail.test.tsx` e `BotSetupJourney.test.tsx`.
- A integração `channel-facade-isolation.test.ts` usa PostgreSQL local e destino de saída sintético. Cobre o mesmo bot no QR e na Meta, deduplicação, pausa, nova publicação, troca de versão, concorrência e isolamento de empresas.
- No navegador local, a versão 2 de um bot de teste foi confirmada em duas caixas simuladas. O painel reabriu o QR com a versão 2 e a caixa preservada. Conferida a janela em 390 × 844.
- LAB da VM, porta local 18426. Somente a web recebeu imagem local por sobreposição de Compose. A configuração original do Dokploy continua intacta. Uma reaplicação apenas da base substitui a web pela imagem anterior.
- Não houve pareamento, autorização de número, envio externo ou publicação dos rascunhos. A homologação em aparelhos continua pendente. O LAB estava com 15 definições sem versão ativa, três reservas Meta e nenhum canal de mensagens.
- O navegador do Codex abriu **Grupo JRC LAB → Experimentar com exemplos** com o papel Leitor, simulou duas caixas, conferiu o bloqueio da terceira e verificou a limpeza ao fechar. A conferência em leitura depois do ensaio manteve zero vínculos e os quatro workers ativos.
- Compilação TypeScript e Vite concluídas. A etapa focada passou em 152 testes em dez arquivos e a integração em 25. O teste antigo da tela por número esperava um corpo sem versão e agora exige a revisão e a versão escolhida. A rodada geral sem o teste de backup teve 5.008 aprovações, quatro falhas e três casos sem execução. Houve uma expectativa antiga de versão, dois tempos limite do Compose, um teste de HTTP da Evolution sem chegada da requisição antes do prazo e um tempo limite na geração de artefatos de auditoria. A rodada sequencial final com os dez arquivos do Flow e todos os arquivos afetados passou em 176 de 176 testes, preservando os prazos e o código da Evolution. A suíte geral não foi executada integralmente de novo.
- Web local do LAB `jrc-lab/flow-web:vinculos-12300974334b` em `sha256:3304c90051a2cf4b9b66d6d0574f07760c6c04ccf1fbb450ac786d424c37fd46`. Cinco rotas com o HTML do build, JS idêntico pelo túnel e quatro APIs recusando anônimos. Um erro na referência do digest acionou a reversão inicial. Após a correção, a comparação do digest e os nove serviços foram verificados. Sem push, CI remota ou imagem oficial desse incremento.

## Uso desta entrega

Na console web, com permissão para criar automações, abra /automations/new e escolha **Revisar mapa da Ligo (R2)**. Selecione o mapa.json de um único bot da captura R2, escolha o diagrama e revise a prévia local. A seleção de textos é opcional. Verifique cada texto antes de confirmar. O filtro de padrões é limitado e não garante anonimização. O arquivo original permanece no navegador. Apenas o grafo escolhido e o nome seguem pelo fluxo normal de criação de rascunho. Cada diagrama é independente.

Em Próximos passos, confira a numeração das opções e associe cada ligação ao destino correto. Substitua blocos pendentes manualmente. Remover referência apaga a ligação sem apagar o bloco. Não há publicação, ativação, chamada externa ou vínculo com caixa nesta entrega. Reabrir o arquivo e salvar novamente pode gerar outro rascunho. O mecanismo de idempotência da criação protege a repetição imediata na mesma tela, sem deduplicar revisões entre sessões.

## Evidências e limites

A captura da paleta da Ligo registrou 82 entradas de chatbot em 12 categorias e 60 de URA em 10 categorias. Os nomes são os exibidos no editor, inclusive repetições entre grupos. Um candidato indica um contrato encontrado em packages/contracts/src/automation-node-definitions.ts. A equivalência funcional exige testes. O bloco code consta no contrato, mas está indisponível para criação. A coluna de telefonia fica em levantamento, sem integração Sytel.

No ambiente parcial de teste, 35 diagramas preservaram 524 nós e 516 ligações. Com textos habilitados, 35 inícios, 93 mensagens e 40 menus foram convertidos. Os outros 356 nós exigem revisão. Os 35 grafos geraram diagnósticos impeditivos em validateAutomationGraph. A contagem não confirma equivalência de mensagens, pois a captura pode abreviar textos. Validar os fluxos antes de publicar.

Testes locais com Vitest e contratos da base 02981859, mais conferência dos mapas privados fora do Git. Pendentes a suíte completa, a gravação no PostgreSQL de teste e a abertura do editor integrado. Para repetir os testes sintéticos, execute npm test -- apps/web/src/automations/ligo.test.ts apps/web/src/automations/LigoReview.test.tsx.

## Próximas entregas

1. Testar salvar e reabrir com isolamento de empresas. Persistir a origem e a revisão com deduplicação entre sessões. Conectar grupos a subfluxos versionados.
2. Mapear a ordem de menus e as saídas padrão. Resolver sete destinos entre 65 comparações. Reimplementar 124 scripts por operações permitidas e revisar os 33 blocos de API, com segredos por referência e testes simulados. Adiar integrações Sytel.
3. Conferir 41 regras globais, interrupções, tags, expediente e temporizadores persistentes, com recuperação após reinício. Validar mídias, IA, canais e conectores por cenário.
4. Comparar criação por modelo e por ID, clonagem, versões, personalização do editor e consulta de sessões. A documentação de sessão distingue Webchat, WhatsApp, Messenger, Instagram, Custom, RCS e Google Chat. Para Custom há recebimento de mensagens, status e retorno opcional de encerramento.
5. Validar relatórios por bot, empresa e URA. A tela de bot inclui status em tempo real, histórico, erros, log do criador, central e modelos. O dashboard oferece 25 indicadores entre mensagens, conversas, tempos e tags. Empresa tem dados, mensagens, conversas, consumo e auditoria. URA inclui chamadas, agente de IA, erros, log do criador, template e central.
6. Testar com dados sintéticos e só então comparar jornadas com a Ligo. A presença de um menu não confirma contratação, ativação ou uso.

## Matriz da paleta

| Editor | Categoria | Bloco | Candidato no Broker | Verificação |
|---|---|---|---|---|
| Chatbot | TEXTO E MENU | Texto | message | Comparar comportamento |
| Chatbot | TEXTO E MENU | Menu | menu | Comparar comportamento |
| Chatbot | TEXTO E MENU | Menu IA | ai-classify + menu | Comparar comportamento |
| Chatbot | TEXTO E MENU | Formulário | input | Comparar comportamento |
| Chatbot | TEXTO E MENU | Carrossel | — | Sem correspondência direta |
| Chatbot | TEXTO E MENU | Pesquisa | menu + input | Comparar comportamento |
| Chatbot | TEXTO E MENU | Temporizador | delay | Comparar comportamento |
| Chatbot | TEXTO E MENU | Card | — | Sem correspondência direta |
| Chatbot | MÍDIA E ANEXO | Mídia dinâmica | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Coleta | input | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Imagem | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Vídeo | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Áudio | media | Comparar comportamento |
| Chatbot | MÍDIA E ANEXO | Documento | media | Comparar comportamento |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | Execução de IA | ai-generate | Comparar comportamento |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | ChatGPT | ai-generate | Comparar comportamento |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | Arquivos | — | Sem correspondência direta |
| Chatbot | INTELIGÊNCIA ARTIFICIAL | Assistente | ai-agent | Comparar comportamento |
| Chatbot | CANAIS | SMS | — | Sem correspondência direta |
| Chatbot | CANAIS | E-mail | — | Sem correspondência direta |
| Chatbot | CANAIS | Humano | handoff | Comparar comportamento |
| Chatbot | CANAIS | Identificador Webchat | — | Sem correspondência direta |
| Chatbot | CANAIS | WebView | — | Sem correspondência direta |
| Chatbot | CANAIS | WhatsApp Flow | — | Sem correspondência direta |
| Chatbot | CANAIS | Transferência externa | — | Sem correspondência direta |
| Chatbot | CANAIS | Identificador WhatsApp | — | Sem correspondência direta |
| Chatbot | PROGRAMAÇÃO | API | http | Comparar comportamento |
| Chatbot | PROGRAMAÇÃO | API v2 | http | Comparar comportamento |
| Chatbot | PROGRAMAÇÃO | Script | code | Criação indisponível |
| Chatbot | PROGRAMAÇÃO | Mensagem Customizada | — | Sem correspondência direta |
| Chatbot | ORGANIZAÇÃO | Direcionador | — | Sem correspondência direta |
| Chatbot | ORGANIZAÇÃO | Transfer de bot | subflow | Comparar comportamento |
| Chatbot | ORGANIZAÇÃO | Grupo | subflow | Comparar comportamento |
| Chatbot | ORGANIZAÇÃO | Condicional | condition + switch | Comparar comportamento |
| Chatbot | ORGANIZAÇÃO | Anotação | — | Sem correspondência direta |
| Chatbot | VTEX | Adicionar ao carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Remover item do carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Listar categorias | — | Sem correspondência direta |
| Chatbot | VTEX | Atualizar carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Buscar produtos do carrinho | — | Sem correspondência direta |
| Chatbot | VTEX | Listar catálogo | — | Sem correspondência direta |
| Chatbot | VTEX | Checkout | — | Sem correspondência direta |
| Chatbot | VTEX | Buscar produto | — | Sem correspondência direta |
| Chatbot | ZENDESK | Novo ticket | — | Sem correspondência direta |
| Chatbot | ZENDESK | Listar tickets | — | Sem correspondência direta |
| Chatbot | ZENDESK | Checar ticket | — | Sem correspondência direta |
| Chatbot | ZENDESK | Listar comentários | — | Sem correspondência direta |
| Chatbot | ZENDESK | Inserir comentários | — | Sem correspondência direta |
| Chatbot | ZENDESK | Anexar arquivo | — | Sem correspondência direta |
| Chatbot | ZENDESK | Finalizar ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Criar novo ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Listar projetos | — | Sem correspondência direta |
| Chatbot | JIRA | Tipos de tickets | — | Sem correspondência direta |
| Chatbot | JIRA | Listar status de ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Listar tickets | — | Sem correspondência direta |
| Chatbot | JIRA | Checar ticket | — | Sem correspondência direta |
| Chatbot | JIRA | Listar prioridades | — | Sem correspondência direta |
| Chatbot | JIRA | Listar comentários | — | Sem correspondência direta |
| Chatbot | JIRA | Inserir comentário | — | Sem correspondência direta |
| Chatbot | JIRA | Anexar arquivo | — | Sem correspondência direta |
| Chatbot | JIRA | Finalizar ticket | — | Sem correspondência direta |
| Chatbot | RD STATION | Preparar dados do lead | — | Sem correspondência direta |
| Chatbot | RD STATION | Criador de lead | domain | Comparar comportamento |
| Chatbot | GLPI | Criar ticket | — | Sem correspondência direta |
| Chatbot | GLPI | Listar tickets | — | Sem correspondência direta |
| Chatbot | GLPI | Checar ticket | — | Sem correspondência direta |
| Chatbot | GLPI | Listar comentários | — | Sem correspondência direta |
| Chatbot | GLPI | Inserir comentários | — | Sem correspondência direta |
| Chatbot | GLPI | Anexar arquivo | — | Sem correspondência direta |
| Chatbot | GLPI | Listar grupos | — | Sem correspondência direta |
| Chatbot | GLPI | Finalizar ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Criar ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Checar ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar tickets | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar categorias | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar grupos de operadores | — | Sem correspondência direta |
| Chatbot | TOPDESK | Inserir pedido | — | Sem correspondência direta |
| Chatbot | TOPDESK | Inserir anexo | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar interações do ticket | — | Sem correspondência direta |
| Chatbot | TOPDESK | Listar anexos | — | Sem correspondência direta |
| Chatbot | TOPDESK | Atualizar status | — | Sem correspondência direta |
| Chatbot | TOPDESK | Validação solicitante | — | Sem correspondência direta |
| URA | FUNÇÃO | Áudio | — | Validar telefonia |
| URA | FUNÇÃO | Áudio TTS | — | Validar telefonia |
| URA | FUNÇÃO | Atribuição de variável | — | Validar telefonia |
| URA | FUNÇÃO | Condicional | — | Validar telefonia |
| URA | FUNÇÃO | Condicional variável | — | Validar telefonia |
| URA | FUNÇÃO | Condicional de tempo | — | Validar telefonia |
| URA | FUNÇÃO | Direcionador | — | Validar telefonia |
| URA | FUNÇÃO | Desligar chamada | — | Validar telefonia |
| URA | FUNÇÃO | Grupo | — | Validar telefonia |
| URA | FUNÇÃO | Log | — | Validar telefonia |
| URA | FUNÇÃO | Anotação | — | Validar telefonia |
| URA | FUNÇÃO | Realizar Chamada | — | Validar telefonia |
| URA | FUNÇÃO | Manipulação de lista | — | Validar telefonia |
| URA | FUNÇÃO | Alterar centro de custo | — | Validar telefonia |
| URA | FUNÇÃO | Sleep | — | Validar telefonia |
| URA | FUNÇÃO | Ativar Redial Customizado | — | Validar telefonia |
| URA | FUNÇÃO | Buscar Redial Customizado | — | Validar telefonia |
| URA | INTEGRAÇÃO | API | — | Validar telefonia |
| URA | INTEGRAÇÃO | Webhook - final atendimento | — | Validar telefonia |
| URA | INTEGRAÇÃO | SMS | — | Validar telefonia |
| URA | INTEGRAÇÃO | WhatsApp HSM | — | Validar telefonia |
| URA | INTEGRAÇÃO | Callback WhatsApp HSM – abandono do atendimento | — | Validar telefonia |
| URA | INTEGRAÇÃO | ChatGPT | — | Validar telefonia |
| URA | INTEGRAÇÃO | Voz para Digital Omni - HSM | — | Validar telefonia |
| URA | INTEGRAÇÃO | Voz para Digital Omni - SMS | — | Validar telefonia |
| URA | INTEGRAÇÃO | Gemini | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Menu - Áudio | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Menu - TTS | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Captura váriavel - Áudio | — | Validar telefonia |
| URA | RECONHECIMENTO DE DTMF | Captura váriavel - TTS | — | Validar telefonia |
| URA | RECONHECIMENTO DE VOZ | Transcrição de voz - Áudio | — | Validar telefonia |
| URA | RECONHECIMENTO DE VOZ | Transcrição de voz - TTS | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Bedrock - Áudio | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Bedrock - TTS | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo ChatGPT - Áudio | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo ChatGPT - TTS | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Nama | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Lira | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Gemini - Áudio | — | Validar telefonia |
| URA | COGNITIVO DE VOZ | Cognitivo Gemini - TTS | — | Validar telefonia |
| URA | AGENTE DE IA | Agente de IA | — | Validar telefonia |
| URA | AGENTE DE IA | Retorno agente de IA | — | Validar telefonia |
| URA | AGENTE DE IA | Resumo da conversação | — | Validar telefonia |
| URA | AGENTE DE IA PRO | Agente de IA Pro | — | Validar telefonia |
| URA | AGENTE DE IA PRO | Retorno agente de IA | — | Validar telefonia |
| URA | AGENTE DE IA PRO | Resumo da conversação | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Derivar para fila | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Derivar fila DS | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Dados Fila DS | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Derivar Serviço Omni | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Dados Serviço Omni | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Transfer. Chamada | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Transf. entre URA's | — | Validar telefonia |
| URA | TRANSFERÊNCIA | Transf. SIP REFER. | — | Validar telefonia |
| URA | TOPDESK | Consultar chamado | — | Validar telefonia |
| URA | TOPDESK | Criar chamado | — | Validar telefonia |
| URA | TOPDESK | Grupo de operadores | — | Validar telefonia |
| URA | TOPDESK | Validação solicitante | — | Validar telefonia |
| URA | ZENDESK | Consultar ticket | — | Validar telefonia |
| URA | ZENDESK | Criar ticket | — | Validar telefonia |

## Retomada em 7251ef8 • 14/12/2026

O texto inicial sobre duplicação descreve a versão anterior. A migração 0099 e a criação nativa agora identificam a origem por empresa, bot, grupo e revisão. O hash é do grafo projetado na importação, sem o nome nem os campos privados descartados pelo navegador. Uma nova chave HTTP recupera a definição atual sem sobrescrever edições. Conteúdo diferente na mesma revisão gera 409. O teste PostgreSQL ligo-r2 falhou com dois IDs antes da mudança e passou após a correção. Próximo passo é validar o editor e grupos.

### Importação por bot
POST /v1/automations/ligo/import utiliza a transação do módulo, valida a árvore de grupos e preserva os limites de cada grafo. O teste confirmou rollback em conflito e reabriu os 35 diagramas sem textos (524 nós, 516 ligações, 35 impedimentos de publicação por grafo). GET /v1/automations/ligo/history lista até 200 definições recentes não arquivadas. A seleção de versão do subfluxo continua explícita.

### Revisão de condições e piloto de inatividade
LigoConditions.tsx lê inventario.json localmente com o mapa aberto. Os 65 casos independentes passaram (58 destinos, 7 pendências). A seleção de condição não grava variáveis nem executa scripts. O modelo independente Recepção com expediente e inatividade usa os nós nativos schedule, input, condition, message e end. Sete testes com relógio simulado passaram. Os horários, o fuso e o fechamento exclusivo são hipóteses de trabalho. MENU e SAIR se aplicam às quatro coletas desse modelo.

## Checkpoint de retomada • 14/12/2026

Branch local codex/ligo-r2-persistencia-20261214, HEAD de origem 7251ef8b73a6bdb09df7bdf9273d354db1a7170f em ClaudioHideki/BrokerJRCIA. Sem commit ou push. O checkout inicial da experiência paralela não é a base desta entrega. Não combinar suas migrações. O Git local preserva o histórico recebido e as mudanças estão no diretório de trabalho.

### Conferência

1. Em /automations/new, selecione Revisar mapa da Ligo (R2). Abra mapa.json da Construtora. O lote sem textos importa os 11 diagramas de uma vez. A revisão de origem inicia em r2. Para uma projeção com textos, escolha outra revisão e confirme o diagrama individualmente.
2. Para localizar referências, abra o histórico ou pesquise por nome, tipo e ID na prévia. Em Simular condições do inventário, selecione inventario.json. Use entradas sintéticas. Em Revisar regras globais, selecione regras_globais.json do mesmo bot. Os dois arquivos ficam locais.
3. No editor, configure um bloco pendente. Escolha a operação declarativa, revise os parâmetros e associe cada saída. Em grupos, selecione explicitamente uma versão do catálogo. A adaptação não escolhe automaticamente o destino. Salve, reabra e valide. Não publique.
4. Para testar inatividade sem dados de cliente, use o modelo Recepção com expediente e inatividade em Nova automação. Ele é independente dos três bots. O worker utiliza automation_waits e a identidade de cada espera. O teste de retomada confirmou deduplicação e troca de espera após MENU.
5. Para atualizar o [painel](dashboard/index.html), edite [matriz.json](matriz.json) e execute `node docs/ligo/build.mjs` na raiz. Os 192 registros incluem 142 entradas da paleta, 25 indicadores, 13 áreas e 12 cenários testados. Não representam percentual de equivalência do produto.

### Arquivos e próximos passos

- [Inventário](INVENTARIO_LIGO.md), [matriz](MATRIZ_PARIDADE.md), [arquitetura](ARQUITETURA_BROKER.md), [dados](MODELO_DADOS.md), [motor](MOTOR_EXECUCAO.md) e [integrações](INTEGRACOES.md).
- [Testes](PLANO_TESTES.md), [resultados](EVIDENCIAS.md) e [pendências](PENDENCIAS.md).
- Prioridade seguinte em apps/web/src/automations/ligo.ts e apps/api/src/modules/automations. Vincular as comparações revisadas ao grafo após confirmação de escape e resolução de conflitos. Preservar bloqueios sem evidência. Depois revisar regras por canal, conversões por finalidade e contratos simulados. Sytel e IMBridge adiados.

## Checkpoint visual · 14/12/2026 · seguir daqui

Checkout local BrokerJRCIA-R2-1412, branch codex/ligo-r2-persistencia-20261214, base 7251ef8. Alterações sem commit. O patch visual é cumulativo desde essa base. Não sobrepor ao patch anterior nem aplicar novamente neste checkout. Nenhuma mudança na main ou em produção.

1. Abrir a [galeria](frontend/galeria.html), o [inventário](frontend/INVENTARIO_TELAS.md), a [biblioteca](frontend/BLOCOS.md), a [matriz](MATRIZ_FRONT_BACK.md) e as [evidências](EVIDENCIAS.md). A matriz passa de 192 para 197 cenários, com 17 recortes testados localmente. O total inclui 82 blocos de chatbot e 60 de URA. Existem 23 candidatos de chatbot, dos quais Script e Assistente têm criação bloqueada no catálogo JRC.
2. A partir de /automations, criar Recepção com expediente e inatividade, buscar pelo nome, editar em Configurações, reabrir, localizar Expediente e simular em horário comercial. O teste usa 02/01/2030 às 15h UTC. Consultar [navegação](frontend/FLUXOS_NAVEGACAO.md), [componentes](frontend/COMPONENTES.md) e [design](frontend/DESIGN_SYSTEM.md).
3. Para repetir os quatro testes de navegador, usar a infraestrutura de testes isolada, PostgreSQL e Redis locais, com TEST_DATABASE_ADMIN_URL e TEST_REDIS_URL. Executar npx playwright test bot-workspace.spec.ts ligo-r2.spec.ts. JRC_VISUAL_DIR é opcional e deve apontar para pasta privada existente. Revisar máscaras antes de copiar imagens. Para gerar os relatórios, executar node docs/ligo/build.mjs e, após compilar os contratos, node docs/ligo/catalogo.mjs.
4. Revisar [contratos](backend/CONTRATOS.md), [regras](backend/REGRAS_NEGOCIO.md), [dados](backend/MODELO_DADOS.md) e [eventos](backend/EVENTOS.md). Seguir pela inspeção com sessão autenticada autorizada e pela confirmação das saídas de condição. Validar regras globais por canal, ampliar identidade e comportamento com evidência e reconciliar os 25 indicadores. Não habilitar serviços externos. Sytel e IMBridge permanecem adiados.

## Checkpoint dos cartões · 14/12/2026 · mais recente

A captura fornecida pelo usuário confirma a listagem autenticada. O controle do navegador Codex, o acesso ao Edge e a inicialização do controle do Windows falharam antes da conexão com erro 267. A próxima inspeção depende do funcionamento do controle local. Começar pela aba Bots já autenticada e conferir o menu original, o formulário Criar bot, a regra de Ligado e os perfis de acesso. Não solicitar credenciais. Consultar [inventário atualizado](frontend/INVENTARIO_TELAS.md) e [galeria](frontend/galeria.html).

O Broker abre /automations com Criar bot, busca, cartões e Opções. O percurso por caixa mantém Nova automação. Não extrapolar publicação para disponibilidade de canal. O cenário JRC-198 eleva a matriz a 198 registros, 18 testados localmente. A galeria tem 12 imagens. O patch cards-bots indicado nesta etapa é cumulativo desde 7251ef8 e substitui o visual apenas para reprodução em checkout limpo. Não aplicar cumulativamente os arquivos de patch.

## Retomar aqui · JRC-199 · 14/12/2026

O desenvolvimento permanece em Documents/BrokerJRCIA-R2-1412 na branch codex/ligo-r2-persistencia-20261214, base 7251ef8. O worktree auxiliar ligo-browser/BrokerJRCIA está destacado na base original para diagnóstico. Não usar o auxiliar como fonte do incremento. O patch cumulativo R2-condicoes parte de 7251ef8. Não aplicar sobre o checkout já alterado.

A [matriz](MATRIZ_FRONT_BACK.md) tem 199 registros, 19 cenários testados. Em [navegação](frontend/FLUXOS_NAVEGACAO.md) consta como adaptar condições. Ver [regras](backend/REGRAS_NEGOCIO.md) e [testes](EVIDENCIAS.md). Permanecem 24 condições que não atendem aos critérios. Próxima etapa funcional é classificar ligações extras e saídas sem destino antes de ampliar a conversão. Não inferir destino por ordem. Reavaliar o conflito de revisão sob concorrência.

O erro Windows 267 foi reproduzido na inicialização de processo com o diretório padrão UNC. Um comando de leitura com diretório de trabalho local explícito iniciou normalmente. O navegador integrado e a extensão Edge usam um controlador que falhou antes de selecionar aba. Vincular o worktree auxiliar e reiniciar o controlador não mudou o diretório padrão no turno. Para testar a hipótese iniciar a próxima sessão diretamente na pasta local de desenvolvimento e conferir o diretório padrão antes de abrir a aba Bots. Não exportar a sessão nem copiar credenciais. Seguir pela inspeção do menu Opções e formulário Criar bot. Manter a main e produção intactas, Sytel e IMBridge adiados.

## Retomar aqui · JRC-200 a 209 · 14/12/2026

A mudança para o projeto local Broker JRC resolveu a inicialização do controlador nesta sessão. A pasta de coordenação local é Documents/ChatGPT/New project. O checkout efetivo permanece Documents/BrokerJRCIA-R2-1412, branch codex/ligo-r2-persistencia-20261214, base 7251ef8. A consulta remota mostrou 7251ef8 na referência codex/ligo-r2-20261214 e 0298185 em main. As alterações continuam locais, fora do índice. O patch anterior cobre somente até JRC-199. Não reaplicá-lo.

1. O navegador do Codex abriu Bots autenticado. Consultar [telas observadas](frontend/LIGO_AUTENTICADA.md) e [matriz](MATRIZ_FRONT_BACK.md) antes de repetir inspeções. Há 209 cenários e 22 recortes testados localmente. O modo de ativação é independente da publicação. Acesso e opções visíveis não demonstram a semântica do servidor.
2. Implementadas descrição da identidade de até 150 caracteres com coluna nova 0100, edição com revisão e busca local por gatilho sem acentos. Ver [contratos](backend/CONTRATOS.md), [regras](backend/REGRAS_NEGOCIO.md) e [resultados](EVIDENCIAS.md). A migração só foi exercitada em bancos descartáveis. Conferir a compatibilidade de clientes antigos com respostas estritas antes de promoção.
3. Os mapas têm 30 condições. Seis elegíveis, uma vazia, dez com múltiplas regras, três de regra única sem destino, oito de ligação única e duas com outro operador. O teste de topologia cobre a distribuição. As sete comparações sem destino incluem quatro dentro de uma condição múltipla.
4. Próxima prioridade é validar no editor as saídas das oito condições de ligação única, comparar cadastro por modelo e definir cópia segura por organização. Não inferir uma ligação padrão. Inspecionar blocos individualmente em contexto seguro, sem editar o fluxo publicado. Manter independentes duração da sessão, espera do bloco e disponibilidade humana. Não conectar Sytel ou IMBridge nesta etapa.

Nenhuma imagem foi publicada, nenhum ambiente foi implantado e nenhum fluxo de cliente foi modificado. Digest em execução, CI e homologação operacional continuam sem verificação neste incremento.

## Retomada · 14/12/2026 · JRC-210 e JRC-211

Checkout local BrokerJRCIA-R2-1412, branch codex/ligo-r2-persistencia-20261214, base 7251ef8. Manter alterações locais pendentes e conferir status antes de continuar. Não promover esta base diretamente.

- [Matriz](MATRIZ_FRONT_BACK.md) com 211 cenários e 24 recortes testados localmente. Os 142 itens foram conferidos nas paletas e agora são pesquisáveis no editor. Oito atalhos abrem configurações nativas. Apenas Texto, Menu e Imagem tiveram painéis observados nesta rodada. Consultar [evidência de leitura](frontend/LIGO_AUTENTICADA.md) e [galeria JRC](frontend/galeria.html#biblioteca).
- Menu V2 persiste escolha por número, texto ou sem atribuição. Ver [contrato](backend/CONTRATOS.md) e [testes](EVIDENCIAS.md). Sem alteração de esquema para esse campo. Importação continua conservadora. Gerar com node docs/ligo/catalogo.mjs e node docs/ligo/build.mjs após compilar contratos.
- Próximos painéis em blocos existentes ou ensaio isolado são Formulário, Condicional, Grupo e Temporizador. Prosseguir com a revisão das oito ligações únicas sem inferir escape. Validar a gravação de resposta de Texto separadamente da escolha no Menu. Restam 79 painéis de chatbot e 60 de URA. O fluxo de voz consultado só tinha início. Sem inserções em conta real. Manter Sytel e IMBridge para o final.
- Acesso autenticado funcionou para as paletas. A tentativa posterior de carregar a documentação pública excedeu o prazo. Sem CI, digest em execução, publicação ou homologação de canal nesta etapa.

## Retomada de 14/12/2026 · JRC-212 a JRC-215

Base local 7251ef8 em codex/ligo-r2-persistencia-20261214. Consulta remota mostrou codex/ligo-r2-20261214 em 7251ef8 e main em 0298185. Alterações anteriores e atuais permanecem no checkout, sem commit ou push. Revalidar antes de integrar.

1. A [matriz](MATRIZ_FRONT_BACK.md) tem 215 cenários e 28 recortes testados localmente. [Catálogo](frontend/BLOCOS.md) com 142 linhas e indicador individual do painel observado. Na [segunda rodada](frontend/LIGO_AUTENTICADA.md) foram inspecionados Formulário, E-mail, Humano, API v2, Script, Direcionador, Transfer de bot, Grupo e Condicional. Total de 12 painéis de chatbot. Faltam 70 de chatbot e 60 de URA.
2. [Rotas](frontend/FLUXOS_NAVEGACAO.md) ligam o cadastro oficial ao Flow pela conexão pública. Filtros usam IDs, sem consultar telefone completo. Existem doze atalhos nativos, revisão de caminhos e criação de perguntas encadeadas. Consultar [testes](EVIDENCIAS.md) e [galeria](frontend/galeria.html).
3. Continuar pelos painéis disponíveis de Menu IA, Pesquisa, Temporizador, mídias e WhatsApp Flow. Não criar itens em fluxos ativos para inspecionar propriedades. Para tipos ausentes usar exemplos autorizados ou ambiente descartável. Verificar regras de fuga do formulário e as oito condições de ligação única. Não deduzir o escape pela ordem das arestas. Testar dependências por caixa e conferir a diferença entre Transfer de bot e Grupo.
4. Sem homologação física Meta ou verificação de digest produtivo. Nenhuma alteração na main ou em produção. Manter Sytel e IMBridge por último.

## Retomada · 14/12/2026 · JRC-216 e JRC-217

Checkout BrokerJRCIA-R2-1412, codex/ligo-r2-persistencia-20261214 em 7251ef8. Remotas consultadas no início, desenvolvimento 7251ef8 e main 0298185. Sem commit ou push. Preservar todos os arquivos pendentes.

1. [Matriz](MATRIZ_FRONT_BACK.md) com 217 cenários e 30 recortes locais testados. [Inventário](frontend/BLOCOS.md) com 13 painéis abertos na origem, incluindo Menu IA. Restam 69 de chatbot e 60 de voz. A [terceira rodada](frontend/LIGO_AUTENTICADA.md) não localizou exemplar configurado de WhatsApp Flow. Não inserir nós em conta real para descobrir propriedades.
2. JRC-024 segue sem paridade validada. Há prévia local acessível por busca nativa ou referência, sugestão de caixa autorizada e persistência por empresa. Ver [contrato](backend/CONTRATOS.md), [galeria](frontend/galeria.html#wa-flow) e [resultados](EVIDENCIAS.md). O nó impede publicar e simular. Não remover a proteção para contornar um teste.
3. Próxima etapa é comparar com um exemplo autorizado já configurado ou de ensaio, verificar a relação entre WABA e formulário, implementar correlação e testes de resposta, atraso e repetição antes de habilitar transporte. Avançar na taxa de confiança do Menu IA com casos observados. Priorizar Pesquisa, Temporizador, mídias e identificador WhatsApp. Manter Sytel e IMBridge no fim.
4. Nenhuma modificação na main ou em produção. Sem CI, imagem, digest produtivo ou homologação física neste incremento.

## Retomada • caixas Meta, execução no Playground e atendimento personalizado

14/12/2026 • codex/ligo-r2-persistencia-20261214 sobre 7251ef8, alterações locais preservadas. Este registro atualiza a restrição anterior de simulação. Publicação e transporte reais continuam bloqueados.

1. [Matriz](MATRIZ_FRONT_BACK.md) com 222 cenários e 35 recortes locais testados. 13 painéis de chatbot confirmados, 69 pendentes e 60 de voz pendentes. JRC-024 segue incompleto. [Galeria](frontend/galeria.html#caixas) e [evidências](EVIDENCIAS.md).
2. Banco de desenvolvimento broker_grupo_jrc_local_20261214 no cluster temporário local %TEMP%/ligo-pg14/data, porta 55381. Grupo JRC com proprietário sintético sem acesso, caixas Construtora, Agência e JRC Institucional reabertas, zero conexões. Migrations até 0103. Não confundir com cadastro oficial nem caixa JRConversa.
3. Próximo passo para Meta é integrar catálogo autorizado por WABA, associar espera à execução e à saída transacional, validar assinatura e subscrição e ligar a retomada do motor em laboratório. Tratar vencimento, recibos, duplicatas e resultado incerto antes de liberar o canal. O ensaio prepara payload e processa resposta com dependências injetadas.
4. [HOYA e Samaritano](backend/SYTEL_IMBRIDGE.md) usam atendimento personalizado IMBridge. Obter exportações das versões publicadas e contrato de retorno por instância. Comparar subfluxos e testar texto, mídias, retorno, janela, desconexão e agente, com WebChat do Samaritano adiado. Evolution depois. Sem migração de empresas, deploy, CI ou homologação física.

## Checkpoint atual • canal oficial, Flow e destinos humanos

[Relatório por empresa, arquitetura e fontes](MIGRACAO_WHATSAPP.md) · [galeria](frontend/galeria.html#overview) · [testes](EVIDENCIAS.md).

- 226 cenários, 39 recortes locais testados, 15 atalhos nativos e prévia de WhatsApp Flow. A observação cobre sete bots com WhatsApp ligado em cinco operações. Sendfy Cloud e cinco endereços de atendimento personalizado em todos os sete. Não inferir os IDs da Meta. Contagem de painéis inalterada, 69 de chatbot e 60 de voz por inspecionar.
- O novo modelo de bot combina API v2 e resumo com IA. A biblioteca oferece atalhos para API, API v2, Execução de IA e ChatGPT. O importador opcional de inventario.json só usa método por ID. Rascunhos de API exigem endereço, configuração e revisão das saídas. Os fluxos R2 não foram ativados.
- Priorizar catálogo e worker da Meta, testes de retomada, rotas e variáveis das 33 APIs e reconstrução dos 124 scripts por comportamento. Obter mapas HOYA e Samaritano. Preservar JRConversa, concluir o retorno Sytel em laboratório no fim. WebChat, Zendesk, Evolution e sistemas acessórios adiados.
- Branch local sobre 7251ef8, sem commit, main, CI, push, imagem, deploy ou teste em número real.

## Checkpoint de 14/12 · HOYA e Samaritano

- [Levantamento por diagrama e retomada](FLUXOS_HOYA_SAMARITANO.md). Cinco mapas privados reconstruídos em .private/ligo-hs-141226 na raiz de coordenação New project, fora do repositório. A página index.html funciona offline e aponta para cada mapa.json. Não importar em produção.
- 17 diagramas, 445 blocos, 396 setas. O desenho alcança 242 blocos desde os inícios locais e deixa 203 para revisão de entradas indiretas. 48 ocorrências de API v2, 107 de script e 42 de atendimento humano neste conjunto. Não confundir com o lote anterior de 35 diagramas do kit.
- Quatro novos painéis observados. Acumulado de 17 em 82 de chatbot, 65 de chatbot e 60 de voz por inspecionar. [Catálogo atualizado](frontend/BLOCOS.md). Matriz com 232 cenários e 45 recortes testados localmente.
- O editor permite conferir percursos e ciclos, preparar método de API sem segredos, configurar nota local e gerar ensaios independentes. A suíte verificou 20 menus com 65 opções, tempo esgotado e limite de tentativas. As 17 estruturas ficam bloqueadas para publicação. Ver [evidências](EVIDENCIAS.md).
- Próximo passo em laboratório é confirmar as regras de entrada de Ativa e Medical, vincular opções por evidência, conferir Número da guia versus Revalidação e reproduzir contratos de API e scripts com dados sintéticos. Manter Meta oficial, worker, respostas autenticadas e JRConversa antes de Sytel. Abrir os demais painéis com exemplares ou ambiente de edição isolado. Sem criar blocos na origem.
- Branch codex/ligo-r2-persistencia-20261214 sobre 7251ef8. Alterações locais preservadas. Sem commit, push, merge, CI, publicação de imagem, deploy, migração de número ou homologação física. Digest de produção não verificado nesta rodada.

## Checkpoint de 14/12 · Contratos de API e rotas

- [Inventário por bot, comportamento e limites](CONTRATOS_E_ROTAS.md). A pasta privada .private/ligo-hs-141226 em New project contém contratos.html e Flow-JRC-Contratos-141226.zip. Cada pasta do pacote tem mapa.json e revisao.json. Definir JRC_REVIEW_MAPS para a pasta extraída ao reproduzir os casos locais. O pacote anterior contém apenas mapas.
- Leitura dos 48 POST e classificação funcional dos 107 scripts. Oito configurações de consulta e validação e 11 adaptações nativas de script, incluindo seis ligações à API de mesma finalidade. Duas decisões por resposta exata e uma de expediente adaptadas. Seis horários apenas simulados. Não executar os programas da origem. Os 40 registros externos e 84 scripts de fila ou contexto ficam para Sytel ao final.
- Migração parcial. Conferir campos do provedor em laboratório, origem de variáveis, duas transformações de resultados, dez marcações e regras de entrada de campanhas. Revisar os seis horários e as portas de atendimento antes de habilitar qualquer execução. Manter Meta e JRConversa antes de Sytel. Permanecem 65 painéis de chatbot e 60 de voz. A matriz tem 239 cenários e 52 recortes testados.
- [Validação local](EVIDENCIAS.md) com 248 testes unitários, 28 de integração, 22 de navegador e build. Branch codex/ligo-r2-persistencia-20261214 sobre 7251ef8. Preservar alterações locais. Nenhum commit, push, CI, imagem publicada, deploy, ativação ou homologação física. A imagem efetiva de produção não foi consultada.

## 14/12/2026 · Consultas, perguntas e revisão por diagrama

- Base local codex/ligo-r2-persistencia-20261214 em 7251ef8. Manter o checkout BrokerJRCIA-R2-1412 e as alterações concorrentes. Não usar main como base de escrita. Sem commit, push, CI remoto, imagem publicada, deploy, alteração de número, envio ou homologação física. Digest em execução não verificado.
- Pacote atual na raiz de coordenação New project, em .private/ligo-hs-141226/Flow-JRC-Pedidos-e-Formularios-141226.zip. A pasta rodada4 contém a versão aberta. Defina JRC_REVIEW_MAPS para essa pasta ou para a raiz extraída ao testar. Não versionar o pacote. Os mapas anteriores permanecem separados. [Contratos e rotas](CONTRATOS_E_ROTAS.md) inclui o roteiro consultas4.
- 17 diagramas de cinco bots com 445 blocos e 396 setas visíveis na origem. Revisão de 178 itens, incluindo 14 formulários com 19 perguntas. Uma pergunta de outra OS segue sem saída confirmada. Os rascunhos adaptados acrescentam cinco nós de pergunta. Os 17 grafos completos continuam bloqueados para publicação.
- Das 107 ocorrências de script, 23 têm adaptações locais. Foram adicionadas dez marcações e dois resumos. Das 48 APIs, seis consultas de pedidos e duas de CPF têm ensaios. Os POST de cadastro ainda precisam da identificação da empresa. Não confundir injeção de respostas no simulador com chamada homologada. Ficam para a última etapa 40 APIs de contexto e 84 scripts de contexto ou destino.
- A leitura de mais 35 diagramas não revelou um tipo novo. Continuam 65 painéis de chatbot e 60 de voz sem inspeção. Para ampliar a cobertura, usar exemplos existentes ou editor isolado. Não inserir blocos, restaurar versões ou testar em bots reais.
- Na retomada, conferir entradas de campanha e de outra OS, origem do telefone e do código reutilizado, horários, esgotamento e saídas HTTP. Validar mensagem final, identidade das consultas por empresa e credenciais em ambiente de homologação. Verificar Meta oficial e JRConversa antes de Sytel. A [matriz](MATRIZ_PARIDADE.md) tem 250 cenários e 63 recortes testados localmente. Ver [evidências](EVIDENCIAS.md) e [galeria](frontend/galeria.html#formulario).

## 14/12/2026 · Candidata local de teste do Flow

- Branch codex/ligo-r2-teste-20261214 em worktree separado, a partir de 7251ef8 e da árvore de trabalho de consultas4. Na conferência, main remota estava em 0298185. O checkout original continua separado. Esta candidata não reúne mudanças concorrentes da frente multimotor.
- O gate de dependências de 7251ef8 havia falhado. npm ci instalou minimatch 11.0.10, primeira correção para GHSA-3924-r96c-gp9w após os avisos da versão 11.0.5. npm audit registrou zero vulnerabilidades. O diagnóstico de glob 14.0.6 sobre a faixa 13 do plugin static já existia e requer avaliação antes de uma release comum.
- A conferência inicial encontrou teste da cadeia limitado à migration 0100 e contrato sem duas operações das caixas Meta. Atualizados o teste até 0103, a relação explícita de operações, as políticas de inventário e o OpenAPI. Guia público regenerado pelo projeto, com 37 operações. Nenhuma migration foi renumerada ou aplicada a ambiente compartilhado.
- Testes locais em recortes com sobreposição. 106 casos de auditoria, PDF, migrações, Flow, HTTP e dados passaram. Após sincronizar o contrato, 37 casos de OpenAPI, inventário e baseline passaram. Build TypeScript e Vite, verificação de 32 arquivos do bundle, limites dos contratos públicos, avisos de terceiros e gate de auditoria aprovados. Vite alerta para pacote acima de 500 kB.
- Diretório de entrega local na raiz de coordenação em output/ligo-r2-teste-1412. Conferir images.json e o relatório antes de usar. A montagem OCI local usa a base Linux amd64 do Dockerfile, saída do build Windows e dependências de execução para Linux. Exige validação em Docker. Não presumir publicação, CI verde, homologação de canal ou digest de produção.
- Permanecem as pendências de consultas4. Executar a CI completa autorizada da candidata, validar o contêiner em laboratório, conferir migrações e isolamento com dados sintéticos e testar os contratos externos de cada empresa. Manter Meta e JRConversa antes de Sytel.

## 14/12/2026 · Laboratório isolado do Flow R2

- Branch de teste `codex/ligo-r2-teste-20261214`. A revisão e55a8db corrigiu a abertura do menu Opções antes da conversão de rascunho. A execução [49441412852](https://github.com/ClaudioHideki/BrokerJRCIA/actions/runs/49441412852) bloqueou as imagens com 14 falhas de integração. As verificações continuam obrigatórias.
- Esta revisão confere as políticas das caixas e das esperas de Flow, inclusive as colunas atualizáveis por jrc_app. A referência passa a 0103 em quatro testes. Cenários de promoção histórica verificam a migração 0053 e carregam a coluna da 0100 antes de usar o repositório atual. O cenário de respostas de Flow possui empresas sintéticas próprias para não consumir a cota de outro teste. O teste da central aguarda os efeitos assíncronos. Não houve alteração de limites, permissões ou migrações aplicadas.
- No Dokploy da VM de desenvolvimento, projeto **Broker JRC Flow R2 LAB**, ambiente **laboratorio**, serviço **flow-r2**. A montagem local bcf8ce0 iniciou em rede interna com PostgreSQL, Redis e 103 migrações. API, Web, sandbox e os quatro workers responderam. Console em loopback via SSH. Sem números reais, integrações externas ou dados de clientes.
- No Grupo JRC LAB, três menus sintéticos em rascunho para Institucional, Agência e Construtora passaram na reabertura, validação e nove simulações. Revisões obsoletas retornaram 409. Uma empresa de controle não listou os rascunhos e recebeu 404 nos três acessos diretos e nas três simulações. Não são os fluxos finais das empresas.
- Conferir o relatório local de laboratório em `output/ligo-r2-teste-1412` da coordenação para o SHA definitivo, resultados da CI e digests em execução. A criação das imagens, a instalação e a homologação física são etapas distintas. Permanecem as pendências de consultas4, Meta real, JRConversa e Sytel por último. Sem promoção à main ou produção.

## 15/12/2026 · Navegação e enquadramento no laboratório

Base de teste 60dfd45 na VM. O ensaio da API reabriu os três rascunhos em revisão 2, verificou nove simulações, três caixas sem número e isolamento diante da empresa de controle. A rede do backend é interna. As imagens instaladas antes desta correção correspondem à [execução 49445650431](https://github.com/ClaudioHideki/BrokerJRCIA/actions/runs/49445650431).

- JRC-251. O cálculo anterior considerava o espaço vazio até a origem e cortava diagramas extensos no zoom mínimo. Visão geral usa as dimensões dos cartões e centraliza os extremos. Redimensionar mantém o ajuste automático até o primeiro zoom, foco ou arraste manual. Os testes cobrem origens afastadas, limites de posição, 150 blocos e preservação das coordenadas após salvar.
- JRC-252. Opções → Configurações abre a identidade e os atalhos para o editor, as caixas Meta da empresa e os grupos de blocos presentes no rascunho. O atalho usa a rota já autenticada do editor com o parâmetro node, preserva o contexto da caixa e não altera vínculos. Se houver alteração de identidade, salve ou cancele antes de navegar.
- Evidências da candidata em contêineres descartáveis da VM. Chromium passou em 69 de 72 casos de computador e celular, com três pulados. Dois cenários de resposta do WhatsApp Flow passaram separadamente com a configuração fictícia da Meta. Sem produção, Sytel, ativação ou envio físico.
- Confirmar o SHA da CI, o digest implantado e o aceite visual no laboratório separadamente. Permanecem as lacunas do levantamento anterior, inclusive as regras de HOYA e Samaritano. O novo índice cobre blocos existentes. Não oferece clonagem por ID, gestão global de frases ou edição de forks.

## 15/12/2026 · Consolidação P0 e Flow R05

A candidata local codex/broker-p0-r05-20261215 reúne a API 7181bd0 e o Flow aa8c726. Consulte o [checkpoint de consolidação](../CONTINUIDADE-CODEX.md) e os [resultados](../testing/RESULTADOS.md). Não promover sem rever o histórico das duas migrations 0099.

- JRC-253. A prévia de um menu literal apresenta os destinos do diagrama, preserva cada ligação original e permite escolher uma saída por vez. Nenhuma associação pela ordem gráfica. Limpar a seleção retorna a ligação para revisão. Trocar de diagrama ou retirar a permissão para copiar textos descarta as escolhas da prévia. O ensaio independente não herda destinos.
- JRC-254. Nove ensaios R05 em três rascunhos sintéticos, com reabertura, proteção contra revisão obsoleta e isolamento de uma empresa de controle.
- JRC-255. A regressão de cardinalidade dos menus da Construtora cobre 68 opções em 22 menus. Os destinos comerciais continuam em revisão. Ver [jornadas](07-JORNADAS.md).
- A matriz passou de 252 para 255 cenários e de 65 para 68 cenários testados em recortes específicos. Catálogo de blocos inalterado. Não houve nova inspeção autenticada da Ligo. Permanecem 65 painéis de chatbot e 60 de voz para inspeção. Os cenários novos não contam como painéis inspecionados.

## 16/12 · [Ensaio do Flow](ENSAIO-FLOW-1612.md)

- [x] Testar no simulador 35 regras de script, 6 contratos POST e 176 saídas da captura.
- [x] Conferir as 38 opções de menus individuais na interface de origem.
- [ ] Completar os grupos sem ligações antes de habilitar execução externa.

## 16/12 · [Prévia no servidor e motor nativo](EXECUCAO-GRUPOS.md)

TrialPanel usa grouped-preview com revisão e escopo de empresa. O motor suporta as três regras de script e o worker HTTP v2 valida o perfil de encaminhamento. Conferidas as 176 saídas. Pendem ligações ausentes na origem e homologação do atendimento externo.


### 16/12/2026 · Testar trechos da Construtora

O seletor **Começar por** permite exercitar cada uma das seis sequências de API sem criar conexões ausentes na origem. Os 24 cenários de trechos passaram no servidor local com transporte sintético e os 34 testes focados passaram. Os roteiros desde o início alcançaram três integrações. Confirmar os demais pontos de entrada com a operação antes de qualquer ativação. Ver [execução dos grupos](EXECUCAO-GRUPOS.md).


### 16/12/2026 · Regras globais da Construtora

Conferidas oito regras de palavras-chave com 13 frases, três avisos de inatividade, duração da sessão e grade semanal. Cinco regras levam a blocos. Três exibem mensagens adaptadas para o LAB. O simulador atende cinco das seis sequências de POST desde a conversa e a sexta a partir do bloco de destino. O comportamento é do rascunho, sem agendamento ou envio. A matriz privada tem 186 ensaios, incluindo 42 verificações da escala semanal. Build e 36 testes focados passaram. Confirmar os resultados na imagem da VM. Ver [regras globais](EXECUCAO-GRUPOS.md).


### 16/12/2026 · Conferência do corretor e das reservas

- [x] Conferir na origem os 24 blocos e 23 ligações do grupo do corretor. Confirmada a sequência das três perguntas e a condição para o sexto POST.
- [x] Distinguir no painel o humano que verifica atendentes e o que segue direto. Implementar o formulário de indisponibilidade e a saída para pesquisa.
- [x] Confirmar as reservas sem continuidade em versão publicada e manter a interrupção explícita no LAB.
- [ ] Identificar o evento anterior à primeira pergunta do trecho alternativo. Não há seta de entrada ou gatilho observado para ela. Cinco POSTs seguem alcançáveis pelo início ou por gatilhos.
- [ ] Obter as regras faltantes de reserva antes de ligar os grupos. Nenhum encaminhamento externo foi habilitado.

Ver [evidências, testes e limites](EXECUCAO-GRUPOS.md). Foram 40 testes focados e 202 casos privados locais, com os 35 scripts, seis contratos, 185 ligações e duas verificações adicionais de grupos incompletos.


## 16/12 · Painel do bot e scripts

[Mapa das nove abas, editor, contrato, evidência REA e pendências](PAINEL-SCRIPTS.md). Paridade parcial. O sexto POST depende da condição de horário após captura e a entrada de #78 permanece sem vínculo comprovado. Testes em BotConsole, ScriptDesk, DiagramStudio e grouped-flow.

## Portal de bots por empresa

Ver [Painel, atalhos e homologação](PAINEL-SCRIPTS.md). Indicadores usam famílias carregadas. Nova pesquisa local por menu, atalhos de scripts e APIs, prévia separada de integração real. Pendente validar contratos por cliente e o disparo de entrada de #78.

## Entrada pelo painel da empresa · 16/12/2026

O login do cliente pede apenas e-mail e senha. Depois da seleção da organização o destino é /dashboard. Os três atalhos levam a /channels, /automations e /relatorios. Os atalhos ficam disponíveis mesmo se a consulta dos indicadores falhar. Com sessão válida os links diretos continuam abrindo o módulo. O acesso administrativo permanece separado em /jrc. Validar com App.test.tsx, OrganizationSelect.test.tsx, SessionProvider.test.tsx e AuthorizePage.test.tsx.

## 17/12/2026 · Candidata para teste do Flow

Branch `codex/broker-flow-rc-20261217` a partir de `53a82ac9fe7f3ad73d3301ae77e037b8ff05addc`. Na abertura da candidata, a linha do Flow continha os 40 commits adicionais sobre `029818594b846ed0314d54c79d38239ddf5ec65a` e toda a ancestralidade da main. Inclui R2, R05, estabilização da entrada QR, login pelo painel da empresa, biblioteca, configuração de bot, scripts, testes de conversa e fluxos oficiais da Meta em desenvolvimento. A alteração desta candidata incorpora os testes de edição e persistência. Não muda o runtime, os SQLs, as permissões ou as configurações de clientes.

### Como verificar o incremento

1. Rodar [AutomationStudio.test.tsx](../../apps/web/src/pages/AutomationStudio.test.tsx) com o comando `npm test -- apps/web/src/pages/AutomationStudio.test.tsx`. O caso de criação usa a interface React e transporte simulado. Insere o bloco de Script da biblioteca, conecta duas arestas e reabre duas revisões sem cache. Verifica nome inválido, saída, formatação e descarte das amostras da prévia.
2. Em PostgreSQL exclusivo de testes, executar `npm run test:integration -- apps/api/tests/integration/flow-r05-journeys.test.ts apps/api/tests/integration/r05-consolidation.test.ts --maxWorkers=1`. O [teste de rascunhos](../../apps/api/tests/integration/flow-r05-journeys.test.ts) usa organizações sintéticas, uma conexão nova e o motor do Broker. Confere a resposta das duas regras, rejeição de gravação antiga, isolamento na leitura e na gravação e preservação do segundo bot. As duas suítes independem de arquivos gerados pela outra.
3. No LAB isolado, abrir o painel da organização, escolher Flow e criar um bot fictício separado com permissão de edição. Verificar a reabertura de cada revisão pelo navegador, validar e simular. Manter os rascunhos de clientes intactos. O ensaio anterior em sessão Leitor cobriu a navegação e o simulador, sem gravar na VM.

### Pendências de homologação

- O catálogo completo da candidata apresenta 16 atalhos básicos, uma pesquisa por menu de 1 a 5, uma prévia de WhatsApp Flow conforme o contexto e 64 itens de chatbot só para consulta. No LAB anterior, a pesquisa ainda aparece como consulta. O levantamento detalhado da origem tem sua própria contagem. Ver [painéis e contratos](PAINEL-SCRIPTS.md).
- A Construtora tem 11 diagramas, 178 blocos e 176 saídas, com a ordem de 38 saídas de menu ainda provisória. O ensaio usa 35 scripts adaptados e seis perfis de POST. Confirmar o evento anterior ao bloco 78 e definir a continuidade das duas reservas. [Limites da simulação](EXECUCAO-GRUPOS.md).
- Diagramas salvos, caixas, URLs, números, credenciais e sessões pertencem a cada ambiente. A branch não transfere o conteúdo dos rascunhos. Confirmar os destinos autorizados, as respostas do WhatsApp Flow e o atendimento nos dois sentidos pelo JRConversa. URA e Sytel permanecem adiadas.
- Preservar os dois históricos do banco conforme a [ADR 0011](../adr/0011-consolidacao-r05-e-qr.md). A estabilização de filas em `389e10c` e `7181bd0` tem o mesmo patch no diretório da API. As variantes de reentrada da Branef `46fdb35` e `c0b4d81` são de outra frente. Conferir os workers efetivamente instalados antes de considerar qualquer substituição.
- Para promover uma versão, registrar separadamente a CI do SHA final, digests e assinaturas das imagens, compatibilidade com o Compose e os workers vigentes, implantação autorizada e aceite do atendimento real. Esta branch é uma candidata de teste. A criação da referência não altera os ambientes.
