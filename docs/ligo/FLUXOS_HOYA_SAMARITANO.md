# Revisão dos fluxos de HOYA e Samaritano · 14/12/2026

Na [lista de bots](https://bots.digitalcontact.cloud/bots), abrir Opções → Editar fluxo, ajustar a visualização e entrar em cada grupo. Foram consultados os cinco cadastros abaixo. Os cartões mostravam Lens e Samaritano ligados, Ativa, Medical e Financeiro desligados. O indicador do cartão não confirma estado da versão, canal ou posse do número. Tratar as empresas separadamente das três caixas do Grupo JRC.

O inventário conta ocorrências, incluindo um início por diagrama. As setas correspondem às conexões desenhadas entre blocos. O alcance é o número de blocos alcançados a partir do início local, incluindo o próprio início, sem entrar em outros grupos. A contagem não inclui transferências implícitas. O nome Medical mantém a grafia Resove observada. Nenhuma transcrição de conversas, identificadores de origem, URL privada, credencial ou código de terceiros.

| Bot | Diagrama | Blocos | Ligações | Alcance | API v2 | Script | Menu | Humano |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| HOYA Lens Brazil | Principal | 63 | 52 | 37 | 5 | 21 | 3 | 5 |
| HOYA Lens Brazil | Consulta Pedido | 45 | 48 | 38 | 7 | 12 | 5 | 1 |
| HOYA Lens Brazil | Fluxo Menu Financeiro | 36 | 28 | 7 | 5 | 10 | 1 | 5 |
| HOYA Lens Brazil | Ativo Whats Cobrança | 44 | 38 | 27 | 6 | 12 | 0 | 6 |
| HOYA Ativa | Principal | 33 | 32 | 1 | 1 | 2 | 4 | 1 |
| HOYA Ativa | Retorno WhatsApp Ativo | 11 | 15 | 11 | 1 | 2 | 1 | 1 |
| HOYA Resove Medical 8007 | Principal | 22 | 22 | 1 | 1 | 2 | 1 | 1 |
| HOYA Resove Medical 8007 | Retorno WhatsApp Ativo | 11 | 12 | 10 | 1 | 2 | 1 | 1 |
| HOYA Financeiro | Principal | 44 | 33 | 21 | 5 | 11 | 2 | 5 |
| HOYA Financeiro | Ativo Whats Cobrança | 44 | 38 | 27 | 6 | 12 | 0 | 6 |
| HOYA Financeiro | Fluxo Menu Financeiro | 36 | 28 | 7 | 5 | 10 | 1 | 5 |
| Plano Hospital Samaritano | Principal | 31 | 30 | 30 | 0 | 1 | 4 | 0 |
| Plano Hospital Samaritano | Outras opções | 5 | 4 | 5 | 1 | 2 | 0 | 1 |
| Plano Hospital Samaritano | Guia médico | 5 | 4 | 5 | 1 | 2 | 0 | 1 |
| Plano Hospital Samaritano | Segunda via boleto | 5 | 4 | 5 | 1 | 2 | 0 | 1 |
| Plano Hospital Samaritano | Número da guia | 5 | 4 | 5 | 1 | 2 | 0 | 1 |
| Plano Hospital Samaritano | Status guia | 5 | 4 | 5 | 1 | 2 | 0 | 1 |
| Total | 17 | 445 | 396 | 242 | 48 | 107 | 23 | 42 |

## Percursos e validações

- **Lens** apresenta menus dentro e fora de horário com consulta de OS ou expedição, SAC, Hiperprêmios, financeiro e coleta. Conferir espera, identificação e captura de documento com entradas sintéticas. Consulta Pedido contém normalização de telefone e alternativas por OS, últimos 30 dias e pedidos em aberto. Verificar as sete ocorrências de API individualmente, incluindo ausência de pedido, múltiplos resultados e indisponibilidade. Há alternativas para nova consulta, SAC e encerramento.
- **Financeiro e cobrança** aparecem tanto em Lens quanto em cadastro próprio. Conservar diagramas separados mesmo quando as contagens coincidem. Conferir negociação, reembolso, substituição, especialista, faixas rotuladas 5, 30 e 60 e horários. A unidade das faixas e os destinos dependem das condições originais.
- **Ativa e Medical** têm início isolado nos mapas principais. Revisar regras globais, mensagens de campanha, reentrada e retorno de contato ativo antes de criar enlaces. Assuntos incluem produto, garantia, campanhas, lançamentos, visitas e congressos. Validar datas, consentimento, pesquisa em Ativa e transferência de bot em Medical.
- **Samaritano** apresenta horário, privacidade, protocolo, identificação e responsabilidade financeira. A leitura do menu indica status da guia, revalidação, segunda via de boleto até 60 dias, guia médico e outras opções. Conferir ordem numérica, sugestões, legenda do botão, três tentativas e ociosidade. O grupo Número da guia termina em bloco humano com título de revalidação. A associação exige confirmação.
- **Cinco destinos do Samaritano** mostram início → script de roteamento → script de preparação JSON → API v2 de contexto IMBridge → humano. O desenho não comprova persistência, entrada na fila nem aceite humano. Na última etapa, validar separadamente cada retorno, incluindo falha, tempo esgotado e duplicidade. Não encaminhar simultaneamente a JRConversa e Sytel. A [documentação pública](https://docs.bots.digitalcontact.cloud/) em API e referências distingue criação, mensagens, status, disponibilidade, filas e encerramento. A lista de contratos não especifica a configuração dos 65 painéis pendentes.

## Reprodução no Flow e limites

O conjunto privado local tem cinco pastas (lens, ativa, medical, financeiro e samaritano), cada uma com mapa.json, e um index.html autônomo para navegar por bloco, tipo, grupo, entradas e saídas. Identificadores, posições, perguntas e rótulos para ensaio são reconstruções JRC. Os arquivos ficam fora do Git. A variável JRC_REVIEW_MAPS aponta para a pasta extraída e habilita os testes opcionais. Não misturar o conjunto com o kit R2 anterior de 35 diagramas.

1. Abrir a organização de laboratório correta, Flow → novo bot → Revisar mapa da Ligo (R2). Escolher o arquivo do bot. Conferir caminhos mostra o menor percurso visível, ciclos, entradas e saídas. Conferir também os 203 blocos sem percurso desde o início local. Não os remover por inferência.
2. Importar sem textos para gravar um rascunho por diagrama com revisão e identidade por empresa. Sem ligação automática a um canal. Repetir a revisão para reabrir sem duplicidade. Ao modificar a origem, criar outra revisão.
3. Para testar um menu, reler o arquivo, habilitar os textos revisados e criar ensaio de menu. O rascunho independente guarda a escolha numérica e encerra cada saída. Três tentativas e cinco minutos são parâmetros de ensaio JRC. Vinte menus permitem esse teste, com 65 opções no total. Três menus de opção única requerem revisão. As saídas do original continuam sem associação presumida.
4. Para cada API v2 escolher explicitamente o método confirmado e configurar credencial, endereço, mapeamento, erros e estados incertos no ambiente autorizado. Scripts continuam bloqueados. Reimplementar por contrato com testes de entrada e saída. A pesquisa local usa nota de 1 a 5, sem alegação de equivalência à escala da origem.
5. Verificar [painéis observados](frontend/LIGO_AUTENTICADA.md), [catálogo de 142 blocos](frontend/BLOCOS.md) e [pré-requisitos por operação](MIGRACAO_WHATSAPP.md). A migração operacional continua pendente.

## Atualização da revisão técnica

O [levantamento de contratos e rotas](CONTRATOS_E_ROTAS.md) complementa o desenho com os cinco arquivos revisao.json e o catálogo contratos.html. As 396 ligações correspondem à estrutura visual anterior à expansão das respostas que compartilham destinos. A preparação por plano é opcional. Os mapas originais permanecem utilizáveis isoladamente.
