# Homologação isolada do Flow no Zero

## Escopo da revisão 9

O operador executa um comando sob demanda. A projeção de laboratório não entra nas imagens de atendimento, no editor publicado ou nos workers. O comando depende de um manifesto privado com a identidade, revisão e resumo do grafo de cada rascunho. As configurações e os exemplos específicos de cada empresa ficam fora do repositório.

1. Conferir integridade e sintaxe do pacote no diretório da revisão. Usar `sh run.sh offline` nesse diretório. O comando usa a imagem já em execução e termina ao final do ensaio.
2. O leitor usa uma conexão com limite de tempo e transações somente para leitura, separadas por organização. Exige rascunhos sem versões nem vínculos e verifica o conteúdo com o manifesto. Uma divergência interrompe o ensaio. Revisar a mudança e gerar outro manifesto antes de repetir. Nunca sobrescrever uma edição para fazer a verificação passar.
3. Fechada a conexão, o comando testa a cópia em memória. `projectFlowLab` interpreta um conjunto fechado de exemplos por organização. Uma pergunta sem variável disponível para a simulação bloqueia o percurso. Os marcadores de documento são fictícios. A seleção de cobrança espera uma resposta inteira válida. A repetição de consulta ou resposta na mesma caminhada é bloqueada.
4. Para o teste conectado, conferir os dois nós do [workflow de homologação](n8n-flow-lab.md), salvo e inativo. Abrir a escuta manual de teste e usar `sh run.sh n8n` uma vez. Isso refaz a leitura e os testes offline antes de emitir um lote sintético. O endereço temporário e os dados do manifesto ficam restritos ao operador.
5. Exigir `FLOW_HML9_OK`, `read_only=on` e, no teste conectado, `VERIFIED DUPLICATE`. Conferir o resultado no n8n e o estado inativo. A segunda tentativa no mesmo processo não chega à rede. O bloqueio não sobrevive à criação de um processo novo. Em caso de erro, interromper a escuta e conferir a etapa indicada antes de repetir.

## Resultado de 22/12/2026

Os 46 rascunhos continuam inativos. A revisão atualizou 23 e a conferência final encontrou os 46 conteúdos esperados. Foram preservados 785 nós e 749 ligações. Os totais a seguir usam os [439 bloqueios originais](flow-regras-isoladas.md) como referência.

| Grupo | Resultado |
| --- | --- |
| 178 em prévia nativa | Preservados nos rascunhos |
| 90 da revisão anterior | 83 programas e sete condições, com 189 verificações no Zero |
| 83 dos 171 em aberto | 25 coletas, um resumo, seis decisões, sete pontos de contrato, dez consultas fictícias, 11 textos parciais e 23 ações omitidas |
| 88 dos 171 em aberto | Interrupção conferida em cada bloco sem regra ou contrato seguro |

A matriz verificou 153 escolhas de menu e 40 subgrupos. Foram 29 formulários com 35 campos, incluindo quatro formulários de fora das 171 pendências. As seis decisões receberam 33 testes de saída. Três decisões têm divergência entre painel e desenho. A cópia segue a hipótese do painel somente para o ensaio.

Sem rede externa, os sete pontos de integração bloquearam o avanço. Os 17 percursos offline fazem parte dos 22 percursos do lote conectado. As cinco respostas de exemplo foram consumidas uma vez cada por percurso. Houve ainda uma confirmação e um cancelamento simulados. Parte dos percursos começa em blocos intermediários e testa a parada esperada. O resumo das estatísticas serve para comparação de execuções e não substitui a verificação do grafo.

A homologação externa de fornecedores, os agentes reais e a transferência bidirecional seguem pendentes. Antes da ativação, resolver destinos, comprovar posse e deduplicação persistente e ensaiar o retorno em fila isolada. Nenhum cliente deve ser vinculado ao pacote de laboratório.
