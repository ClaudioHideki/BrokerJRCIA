# Blocos configuráveis do Flow

O menu Blocos reúne Chatbot e URA. Um clique ou arraste cria uma instância. O nome do catálogo continua disponível para criar outra com valores independentes. Os destinos da empresa, a seleção de caixas e as credenciais dependem do contexto autorizado.

As 12 categorias de Chatbot começam recolhidas. Mais blocos JRC agrupa as funções nativas adicionais. Abra uma categoria por vez, use Abrir categorias para comparar funções ou procure um nome entre todas as categorias. Ao limpar a busca, a seção que estava aberta continua disponível. A guia de voz é um espaço de desenho separado.

Em Programação, API e API v2 usam o mesmo editor HTTP. Escolha o método, o endereço autorizado e a variável de resposta. POST, PUT e PATCH habilitam o corpo JSON. Cada instância tem seu próprio payload. Script começa sem modelo e sem variável de saída. O editor permite configurar operações do Flow, editar a regra em JSON e experimentar valores fictícios. A execução de JavaScript arbitrário continua indisponível. A opção Trocar função apresenta uma seleção curta e permite abrir a lista completa.

## Criar e editar

Escolha uma função e preencha o painel Configurar bloco. Um formulário pode pedir o número do pedido e gravar a resposta em `pedido`. Uma mensagem posterior pode usar `{{pedido}}`. Os nomes de saída aparecem nos seletores de variáveis. Confira as referências nas outras etapas quando mudar o nome de uma variável.

Em Próximos passos, escolha um destino para cada saída. A ligação também pode partir do conector no mapa. Opções de menu, intenções, teclas e critérios têm saídas próprias. A ordem de avaliação importa nas decisões.

Duplicar cria outro identificador, copia a configuração e deixa o novo bloco sem ligações. O início permanece único. A cópia de um grupo não recebe a propriedade do diagrama original. Desfazer e Refazer permitem revisar as alterações.

Em Trocar função do bloco, selecione uma operação e confira as advertências. Aplicar nova função mantém o identificador, o nome, a posição e as entradas. A opção Usar campos vazios descarta a configuração específica. Sem essa opção, um texto pode virar uma pergunta mantendo a mensagem. As saídas incompatíveis ficam pendentes de associação. A troca entre serviços não transporta segredos, endereços e autorizações. Duplique antes de trocar se quiser manter duas versões lado a lado.

## Importações e prévia

A opção Configurar ou trocar função oferece adaptações para cada referência importada. Uma sequência de perguntas gera uma cadeia de campos, preservando a continuação no último. Uma decisão importada com critérios ordenados precisa de destinos conferidos após a conversão. Revise os grupos antes de trocar a função, pois o vínculo de navegação depende do nó original.

Regra avançada e Decisão ordenada permitem alterar as etapas do ensaio, acrescentar comparações e editar variáveis. Aplique as alterações no painel antes de salvar o rascunho. Não há execução de código da origem. O [laboratório do Zero](flow-lab-zero.md) valida revisões específicas. Uma edição salva exige conferir a nova revisão antes de incluí-la no manifesto de ensaio.

## Opções do desenho

Cada bloco preserva seus parâmetros ao salvar e reabrir. As opções avançadas registram a intenção do autor. Enquanto houver opções sem suporte de execução, a validação impede publicar o fluxo. Remover opções avançadas apaga os parâmetros daquela seção e mantém a configuração básica. O rascunho de um conector também pode ter campos próprios na seção Opções do rascunho.

| Bloco | Opções para revisar no desenho |
|---|---|
| Texto | Sugestões do webchat, formato da resposta, tentativas, destino de erro, ociosidade e escape |
| Menu | Nome do botão, legendas e sinônimos por escolha, resposta original, variável da opção e destino sem resposta |
| Mídia dinâmica | Referência de URL sem autenticação ou nome da variável de conteúdo Base64. O editor não busca o arquivo. |
| Humano | Calendário, folgas, disponibilidade, destinos de contingência, observação interna e referência do contato. A inclusão de histórico começa desmarcada. |
| API e API v2 | Formato de retorno, mensagem durante a espera, prazo e variáveis. A opção de aproveitar mensagens do retorno aparece só no formato API. |
| Temporizador | Mensagens para o início, para uma interação durante a espera e para o fim |

Use dados fictícios. As configurações variam por canal. Os [conceitos do editor](https://ligocloud.atlassian.net/wiki/spaces/DA/pages/3175317506/Ligo%2BBots%2B-%2BDocumenta%2Bo%2BConceitual) e as referências de [texto](https://ligo.cloud/blog/faq/ligo-bots/como-usar-o-bloco-texto-no-ligo-bots/), [mídia dinâmica](https://ligo.cloud/blog/faq/ligo-bots/como-usar-o-bloco-midia-dinamica-no-ligo-bots/) e [API](https://ligo.cloud/blog/faq/ligo-bots/como-usar-os-blocos-api-e-apiv2-no-ligo-bots/) orientam a comparação. A presença de um item na biblioteca não comprova igualdade de parâmetros, limites ou execução.

## Disponibilidade

- A guia Chatbot contém 82 referências. Dezoito usam tipos nativos conforme o catálogo da empresa, uma usa a prévia de WhatsApp Flow com contexto autorizado e 63 permitem configuração em rascunho. Os tipos nativos adicionais ficam na categoria Mais blocos JRC.
- A guia URA oferece 60 tipos para desenhar percursos de voz. Eles permitem definir campos, variáveis e destinos. Não há ligação com uma central telefônica.
- O filtro Só disponíveis oculta funções sem motor. Um bloco marcado como rascunho impede publicar o diagrama. A conta precisa de autorização específica para usar cada serviço conectado.
- A transferência bidirecional e as chamadas reais de fornecedores dependem de homologação isolada. Mantenha os rascunhos de migração sem vínculo com as caixas dos clientes.
