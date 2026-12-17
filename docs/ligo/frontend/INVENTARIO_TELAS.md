# Catálogo visual por módulo · 14/12/2026

[Galeria local do Broker](galeria.html) · [Componentes](COMPONENTES.md) · [Navegação](FLUXOS_NAVEGACAO.md) · [Matriz](../MATRIZ_FRONT_BACK.md)

## Criação e biblioteca de blocos · 17/12/2026

Em uma consulta de leitura ao construtor da Ligo, conferimos 82 nomes de chatbot e as 12 categorias em ordem, com as buscas `sc`, `api` e `formulario`. O [quadro completo do Broker](../BIBLIOTECA-BLOCOS.md) indica a adaptação, os itens só para consulta e as dependências. A conferência da lista não implica abertura de todos os formulários.

## Atualização autenticada

Consultar [inventário autenticado](LIGO_AUTENTICADA.md) para o estado atual. Ele substitui as limitações da coleta inicial nos controles efetivamente inspecionados. Cadastro e Configurações agora incluem descrição e contador de 150 caracteres.

## Evidência e limites da primeira coleta

O navegador integrado do Windows falhou ao iniciar com erro 267. No Chromium isolado, [Bots](https://bots.digitalcontact.cloud/bots) abriu o acesso público. Foram identificados e-mail, senha, recuperação, criação de conta, confirmação, idioma português do Brasil e política de privacidade. Não houve submissão. Formatos aceitos, mensagens de erro, recuperação e adaptação móvel do login ficaram sem teste.

O [kit](../INVENTARIO_LIGO.md), o [registro anterior](../CONTINUIDADE.md) e os [contratos públicos](../backend/CONTRATOS.md) servem de referência funcional. A disposição, hierarquia, rótulos, botões, estados, validações e responsividade **internos da Ligo** continuam sem inspeção direta nesta sessão. A coluna de verificação abaixo descreve o que observar com acesso autorizado. As imagens registram somente o Broker local com massa sintética.

## Jornadas do Broker inspecionadas em Chromium

| Área | Estrutura e interação | Estados, validação e dependência | Desktop e celular |
|---|---|---|---|
| Bots | Cabeçalho, atalhos, abas, campo de busca, estado e cards com revisão, data, blocos e ações | Aguardar organização e permissões. Carregamento, vazio, erro ou próxima página. Busca literal e filtro antes do cursor | [Grade](capturas/bots.png) e [coluna única](capturas/bots-mobile.png) |
| Cadastro | Voltar, revisão R2, arquivo JSON, modelo, nome e criação | Importação depende do formato. Novo modelo abre rascunho. Cancelar retorna à coleção | [Formulário](capturas/criar.png) e [campos empilhados](capturas/criar-mobile.png) |
| Configurações e identidade | Diálogo nativo, nome editável, ID, revisão e versão em leitura | Cancelar, salvar, ocupado, conflito e falha. Requer acesso de edição | [Diálogo](capturas/configuracao.png) e [versão estreita](capturas/configuracao-mobile.png) |
| Editor e biblioteca | Barra de ações, abas, localizador, paleta, canvas, inspetor e próximos passos | Buscar no fluxo seleciona um nó, buscar na paleta procura tipos. Zoom e visão geral ajudam em mapas grandes | [Três áreas](capturas/editor.png) e [rolagem vertical](capturas/editor-mobile.png) |
| Simulador | Playground com entrada, respostas, variáveis, execução, etapas e erros | Relógio UTC, resposta de teste, espera e conclusão sem envio | [Desktop](capturas/simulador.png) e [celular](capturas/simulador-mobile.png) |

O Broker mantém a organização ativa e o menu lateral JRC no desktop. No celular, o menu recolhe e as ações quebram em linhas. O canvas mostra parte de fluxos largos ao abrir. Usar Visão geral para ver o mapa inteiro ou localizar um bloco para ler em 100%. A comparação direta com as telas internas permanece pendente. A imagem do usuário permite comparar a listagem.

## Referências e roteiro de inspeção autenticada

| Módulo | Evidência disponível | O que verificar na interface Ligo |
|---|---|---|
| Dashboard | Continuidade, 25 indicadores | Cartões, gráficos, recorte temporal, fuso, troca de bot e ausência de série |
| Lista de bots | Rota protegida | Ordenação, pesquisa, setor, arquivados, estados vazios e paginação |
| Cadastro | Escopo solicitado | Campos obrigatórios, modelos, duplicidade, cancelamento e primeiro acesso |
| Configurações | Documentação de atendimento | Seções, salvamento parcial, permissões e saída com mudanças |
| Identidade | Escopo solicitado | Nome, imagem, limites e prévia sem copiar ativos |
| Canais | Contrato de canal customizado | Vínculo, estado, falha e permissões, sem reconexão |
| Atendimento humano | Abertura e resposta documentadas | Seleção de fila, transferência, retorno e encerramento |
| Comportamento | Kit com regras e timers | Escopo de gatilhos, sobreposição e precedência |
| Integrações | Mapas e contratos | Campos ocultos, referências, validação e feedback sem chamadas reais |
| IA | Paleta anterior | Provedor, parâmetros, consumo e falha sem expor chaves |
| Fraseologia | Escopo solicitado | Idioma, interpolação, textos padrão e substituições |
| Forks | Escopo solicitado | Origem, divergência, permissões e comparação |
| Editor visual | Mapas R2 | Zoom inicial, seleção, atalhos, conectores, salvamento e conflitos |
| Biblioteca | Paleta anterior | Categorias, busca, inserção e indisponibilidade contextual |
| Chatbot | 82 linhas individuais JRC-001 a 082 | Para cada bloco verificar propriedades, portas, erro, repetição e variações por canal |
| URA | 60 linhas individuais JRC-083 a 142 | Inspecionar formulários e saídas separadamente. Telefonia adiada |
| Variáveis | Contratos por estado de sessão | Escopo, tipo, duração, valor ausente e edição |
| Tags | Indicador de frequência | Criação, atribuição, remoção e contagem |
| Simulador | Referências de preview | Reinício, mensagens, esperas, rastros e isolamento |
| Versionamento | Mapas e revisões | Comparar rascunho, publicação e restauração sem mutações |
| Relatórios | Portal público | Empresa, setor, bot, processamento, exportação e erro |
| Histórico | Registro anterior | Filtros, ordenação, paginação e retenção |
| Logs | Registro anterior de erros e criador | Correlação, acesso, ocultação e detalhes |
| Administração | Escopo solicitado | Empresas, setores, usuários, papéis e limites |

Antes de arquivar capturas, utilizar massa de teste ou mascarar dados identificáveis, IDs, credenciais e ativos protegidos. Vincular cada evidência a uma linha da matriz e registrar a largura inspecionada.

A [biblioteca de 142 blocos](BLOCOS.md) detalha os controles candidatos do Broker, a disponibilidade de criação, as portas obtidas do contrato e a verificação pendente de cada item.

## Bots · referência visual fornecida pelo usuário em 14/12

A captura mostra um recorte autenticado. A barra vertical de ícones fica à esquerda. A área principal contém título, subtítulo, botão Criar bot no topo à direita, campo Procurar bots e cartões em duas colunas na largura registrada. Em cada cartão aparecem imagem circular, selo de estado no canto superior direito, título, texto secundário e Opções com seta. Um nome longo aparece truncado. Não se observa o menu aberto, a regra do selo Ligado, a validação do cadastro ou um segundo tamanho de tela. A captura original e os dados dos cartões não foram incorporados ao repositório.

O Broker usa inicial tipográfica e o estado persistido de rascunho, publicação ou arquivo. Publicação não garante canal operacional. O texto secundário exibe contagem de blocos, versão e revisão. O nome completo quebra em linhas. A grade adapta a largura. Editar continua acessível diretamente. O conteúdo de [Opções no desktop](capturas/opcoes.png) e [no celular](capturas/opcoes-mobile.png) reúne ações nativas do Broker sujeitas aos papéis e capacidades existentes.

## Condição binária · JRC-199

[Desktop](capturas/condicao.png) e [celular](capturas/condicao-mobile.png). O operador revisa a condição, informa uma variável e um valor nativos e confirma a segunda ligação. A prévia permite desfazer. O inventário local confirma a topologia de seis casos. A interface original da Ligo permanece sem inspeção direta.

## Revisão de 14/12 · Biblioteca

A [observação das duas paletas](LIGO_AUTENTICADA.md) confirma 142 nomes e três painéis. O [catálogo](BLOCOS.md) lista individualmente origem, controle nativo candidato, portas e roteiro. A [galeria](galeria.html#biblioteca) mostra somente o Broker com dados sintéticos. A comparação de tamanho móvel com a Ligo continua pendente.

## Segunda rodada de chatbot

A [revisão autenticada](LIGO_AUTENTICADA.md) amplia a amostra para 12 painéis individuais. Há 70 de chatbot e 60 de voz pendentes. Ver também a [galeria Meta](galeria.html#meta) e a [navegação](FLUXOS_NAVEGACAO.md). A tela de contas oficiais foi construída no console JRC a partir dos contratos existentes. As capturas usam respostas sintéticas.

## Terceira rodada · WhatsApp Flow

A [observação autenticada](LIGO_AUTENTICADA.md) inclui agora Menu IA. A busca também abrangeu os três grupos da Agência e sete grupos institucionais, sem localizar o painel de WhatsApp Flow. A [galeria de prévias](galeria.html#wa-flow) registra o componente independente do JRC em dois perfis. Naquela etapa a contagem de painéis vistos na origem era 13 de chatbot, com 69 de chatbot e 60 de voz pendentes.

## Atendimento humano personalizado

Bots → Opções → Canais → Atendimento humano. Seleção de plataforma e campos de início, encerramento, mensagens, status, filas e validação de agente. Ação Salvar seguida da seção de dados do cliente. Não foram testados gravação, erros, permissões de escrita nem layout móvel da origem. O Broker já organiza caixas por número em WhatsApp oficial. Falta o editor de perfil de atendimento com referência segura a cada destino. [Comparação](../backend/SYTEL_IMBRIDGE.md).

## Última contagem em 14/12

A [rodada de mapas visuais](../FLUXOS_HOYA_SAMARITANO.md) acrescentou Pesquisa, Vídeo e os dois painéis de RD Station. Total de 17 inspecionados, 65 de chatbot e 60 de URA pendentes. [Controles e limites](LIGO_AUTENTICADA.md).


## 16/12 · Painel do bot e scripts

[Mapa das nove abas, editor, contrato, evidência REA e pendências](../PAINEL-SCRIPTS.md). Paridade parcial. O sexto POST depende da condição de horário após captura e a entrada de #78 permanece sem vínculo comprovado. Testes em BotConsole, ScriptDesk, DiagramStudio e grouped-flow.
