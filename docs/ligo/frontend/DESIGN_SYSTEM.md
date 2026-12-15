# Sistema visual JRC para bots

A extensão local está em apps/web/src/automations/bots.css. A navegação e a tipografia são herdadas do Broker. Os seletores se limitam às superfícies de bots e ao editor.

| Elemento | Regra aplicada |
|---|---|
| Cores | Texto #153047, auxiliar #496278, contorno #d5e1ed, ação #115fb9 e fundo suave #edf5ff |
| Ritmo | Unidade de 4 px, raio de referência 12 px, títulos destacados e explicação curta próxima ao campo |
| Cards e indicadores | Grade fluida de cartões, identificação textual do estado, revisão e versão publicada. A cor é complementar |
| Ações e ícones | Ação principal azul, secundárias com contorno e rótulo. Reutilizar os ícones do shell JRC. Zoom tem nome acessível |
| Inputs e dropdowns | Label visível ou nome acessível, busca nativa e select. Manter foco discernível e ação desabilitada durante gravação |
| Modal | Dialog nativo, título associado, Escape quando ocioso, tabela de propriedades em lista de descrição e alerta na falha |
| Drawer e tabelas | Reutilizar o painel de detalhes do teste e as tabelas do Broker. Em grades extensas manter cabeçalhos e rolagem interna |
| Editor e blocos | Separar busca de instâncias da busca da paleta. Inspetor exibe nome e próximos passos. Conservar zoom, erros e atalhos de navegação |
| Estados | Mostrar carregamento, resultado vazio, erro recuperável e conflito. Nunca interpretar falta de retorno como sucesso |
| Responsivo | Até 680 px reorganizar filtros e ações. O canvas mantém navegação própria. Os testes verificam largura da página em dois perfis |

A [galeria](galeria.html) mostra os componentes em contexto. Faltam auditoria ampla de acessibilidade e ensaio físico por toque.

A biblioteca usa o contorno, o foco e os campos do editor. Em larguras até 850 px, ocupa a linha inteira e aumenta a área rolável quando aberta. Categoria, ID, total e aviso de consulta permanecem visíveis na versão compacta. A lista usa rolagem própria. A primeira opção deve caber no painel após a pesquisa.

Em WhatsApp oficial, os filtros reaproveitam variáveis de superfície, borda e raio JRC. Ações de Flow e de manutenção da autorização ficam em grupos separados. Até 600 px, os atalhos ocupam uma linha por ação. IDs longos podem quebrar linha. No editor, os diagnósticos de caminho permanecem visíveis no modo compacto e levam ao bloco pelo teclado ou clique.

A prévia de WhatsApp Flow usa as cores de superfície e ação do console, uma faixa de identificação JRC e o texto do botão centralizado. É uma representação local estática. O botão desenhado no cartão não é interativo. Os controles de edição ficam fora dele. No inspetor estreito, quebras de linha e largura máxima evitam expansão pelo conteúdo e pelo JSON.

## Caixas oficiais

Grade fluida com mínimo de 15rem, um cartão por área, título, estado textual, seleção explícita pelo ID e botão de vínculo. Em tela estreita os cartões ficam empilhados. A ação de criação fica desabilitada sem nomes. [Visual](galeria.html#caixas).
