# Regras de negócio

1. Cada troca de organização recria a área de bots. A consulta, os cartões, a caixa de diálogo e o cursor pertencem à organização atual. A API deriva o escopo da identidade autenticada.
2. A busca aguarda 250 ms. Nome e ID admitem trechos literais sem diferenciar maiúsculas. Um estado explícito prevalece sobre a opção local de mostrar arquivadas. Sem estado explícito, a ocultação de arquivadas atua sobre a página recebida. Uma página filtrada vazia pode ter continuação.
3. A identidade editável inclui nome e descrição do bot. O formulário remove espaços nas extremidades e recusa valor vazio, inalterado ou maior que 120 caracteres. A versão em atendimento permanece ativa. Após conflito, atualizar a lista antes de editar novamente.
4. Na importação R2 o arquivo é analisado no navegador. Preservar bloqueios de nós incompatíveis. Uma reimportação idêntica não desfaz mudanças feitas no Broker. Consultar [persistência](MODELO_DADOS.md).
5. O localizador altera foco e ampliação do canvas. Somente a edição seguida de salvamento deve alterar o grafo persistido. Uma simulação não autoriza publicação, envio ou alteração de canal.

Pendentes de comparação autenticada estão permissões por setor, identidade ampliada, precedência entre eventos globais e blocos, saídas sem destino, comportamento de forks e arquivamento de origens.

Durante os 250 ms de espera da busca, a lista e a paginação ficam indisponíveis. A interface mostra Buscando bots e descarta respostas da consulta anterior. Abrir Opções é uma interação local. Publicado indica uma versão publicada, sem afirmar conexão do canal.

## Condição binária revisada

Uma adaptação local exige uma comparação == ou != com destino registrado, duas ligações para nós distintos do mesmo diagrama e confirmação da outra saída pelo operador. Condição sem destino, comparação múltipla, mais de duas ligações, tipo não suportado ou outra origem permanecem em revisão. O valor e a variável da fonte servem somente à simulação local. O operador informa novos valores do Broker. Não inclua dados pessoais ou segredos.

A projeção preserva ID, posição e IDs das arestas. O nó nativo condition recebe field, operator (equals ou not_equals) e value. A ligação da comparação recebe yes, a alternativa confirmada recebe no. A escrita usa o POST de rascunho existente. A prévia pode ser desfeita. Trocar mapa ou inventário descarta adaptações. O lote sem textos fica indisponível enquanto houver adaptações. Reimportar projeção diferente requer outra revisão.

O motor JRC compara texto com distinção de caixa e espaços. Diante de variável ausente, o motor usa texto vazio. O simulador isolado do inventário requer a variável. Antes de ativar uma regra, verificar a presença e o tipo da variável no fluxo. A escolha não resolve precedência de múltiplas comparações.

A prévia de gatilhos por palavra aplica minúsculas, decomposição Unicode e remoção de marcas de acentuação. Preserva a pontuação e a grafia exibida. Duas regras correspondentes continuam em conflito. Esta regra não altera comparações de condição, motor publicado ou prioridades de canal.

## Chatbot por caixa oficial

- O estado READY da conexão não representa ativação de um bot. PENDING permite preparar rascunho. REVOKED não oferece atalho no cartão. As permissões e o vínculo efetivos continuam no servidor.
- Apenas a saída de sucesso de uma captura pode receber uma nova pergunta automaticamente. O temporizador da captura anterior não se estende à nova. Uma rota de fuga sem correspondência explícita exige revisão.
- O mapa de verificação mostra as arestas declaradas e os diagnósticos do contrato. Uma conexão com porta inválida pode existir no desenho e bloquear a publicação. Conferir portas antes de interpretar alcançabilidade.

Uma prévia de WhatsApp Flow não autoriza ativação. A conexão sugerida pelo parâmetro da URL precisa aparecer na lista autorizada e ser escolhida explicitamente. PENDING admite preparação. Em caso de revogação, remover a seleção ou escolher outra conexão para salvar. O ID do número não substitui o ID do formulário. A correspondência entre o formulário e a conta não é verificada externamente neste estágio.

## Escopo de caixa e resposta

Um nome por empresa sem diferenciar maiúsculas e minúsculas. Um vínculo por conexão READY, sem substituição silenciosa. A remoção do canal libera a caixa. A resposta é válida somente na espera aberta para aquele número, remetente e empresa, antes do prazo. Só o campo escalar configurado chega ao destino. Atender no Omnichannel exige validação separada de fila e agente.
