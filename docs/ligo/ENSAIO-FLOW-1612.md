# Ensaio de atendimento no Flow · 16/12/2026

## Como testar no LAB

1. Entre com e-mail e senha. Selecione a organização autorizada. Em **Visão geral**, escolha **Flow**. Caixas de entrada e Relatórios também ficam no painel. O login não escolhe o módulo.
2. Abra o mapa completo, depois **Simular**. O ensaio usa os rascunhos salvos da árvore da empresa. O leitor também pode testar. Use dados fictícios. Fechar o painel encerra o ensaio.
3. Em horário, escolha Comercial, Financeiro ou Atendimento. Volte e compare sucesso, erro, tempo esgotado e entrega incerta. Só o sucesso simulado permite chegar à transferência.
4. Fora do horário, escolha lançamentos, preencha os campos de teste e percorra os menus até a pesquisa. Tente também credenciamento. Veja **Variáveis** e a sequência de passos no painel.
5. Em **Blocos**, pesquise por categoria. Script oferece atribuição de variável. API v2 abre o bloco HTTP nativo vazio para configuração autorizada. Em Detalhes de um script adaptado, um editor pode ajustar a atribuição ou as traduções e salvar o mapa. Salvar a configuração é distinto de executar a ação no canal.

## Evidência e limites

Aplicamos a comparação de entradas, saídas e estados descrita no [material REA](https://github.com/weltonJRC/reverse-engenharia-/blob/HEAD/README_pt-BR.md). Evidência de referência vem do pacote autorizado e dos controles visíveis no navegador. Nenhum extrator, código da plataforma ou ativo visual externo foi incorporado. Os dados do cliente e a associação dos menus ficam fora do repositório.

| Cenário | Implementação | Verificação | Limite |
| --- | --- | --- | --- |
| Login e escolha de empresa | Login, OrganizationSelect, AutomationStudio | Contexto ativo e lista por organização | Contagens da página, sem somar clientes |
| Biblioteca | LigoPalette e FlowCanvas | Teste percorre 82 entradas de chatbot e 60 de voz | 16 atalhos nativos, prévia de WhatsApp Flow depende do contexto. Demais itens de consulta |
| Script e variável | TrialFields e trial.ts | 20 atribuições, 9 traduções e 6 contextos | Operações declarativas no ensaio, sem JavaScript de terceiros |
| POST | Dois serviços lógicos com destino e contato sintético | 6 contratos, quatro resultados por contrato | Sem URL, credencial, envio, confirmação do provedor ou repetição |
| Mapa | DiagramStudio e TrialPanel | 11 diagramas, 178 nós, 185 ligações. Nove inícios e 176 saídas | 99 únicas, 9 condicionais, 30 opções convergentes. 38 opções de 13 menus têm ordem provisória |
| Rascunho | GET e PUT /v1/automations/{id}, revisão e organização | Comparação dos 11 grafos antes e depois | Sem alteração de esquema ou worker. O dado trial é interpretado apenas no ensaio local |

O teste isolado exercita cada ligação com contexto sintético. Isso não comprova alcance a partir do início. Os 16 cenários incluem os nove andares, três entradas em horário, dois outros empreendimentos, credenciamento e três erros consecutivos. Verificar ainda a ordem das 38 saídas com evidência do simulador de origem. Dois grupos de reserva não têm ligações na captura. Há títulos e valores de empreendimento divergentes na origem. Não inferir novas filas.

O motor da conversa real continua bloqueado para blocos de revisão. Faltam a execução no servidor com política de saída, autorização dos destinos, autenticação, reconciliação de respostas, sessões, mídia, e-mail, formulário campo a campo, critérios de expediente, atendimento humano e testes físicos. Uma edição que mude a topologia exige nova conferência. A validação aqui não libera publicação. Voz e Sytel ficam para a última etapa.
