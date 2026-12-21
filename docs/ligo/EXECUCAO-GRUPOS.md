# Execução dos diagramas no servidor · 16/12/2026

## Escopo da evolução

A tela da automação usa **Simular** para solicitar ao Broker a execução dos diagramas salvos. O servidor lê os rascunhos da organização autenticada. O navegador envia identificadores, revisões, horário, respostas fictícias e resultado de teste. Não envia o grafo, endereços externos, cabeçalhos ou segredos. O teste isolado do componente sem conexão pode usar a mesma lógica localmente. Quando há um cliente de API, uma falha do servidor aparece na interface, sem substituir o resultado por cálculo local.

A referência [REA](https://github.com/weltonJRC/reverse-engenharia-/blob/HEAD/README_pt-BR.md) orientou a separação entre hipótese, evidência observada, comportamento implementado e teste repetível. Não houve execução de REA ou de código da plataforma. O material fornecido e o editor autorizado foram as fontes da tradução funcional.

## Rotas confirmadas

Para cada opção foi observado o destino destacado ao focar o campo da alternativa, sem alterar texto ou publicar. Foi conferido um único traço ativo por campo e comparado o conjunto completo de destinos com as ligações capturadas. A conferência cobriu 17 saídas no principal, duas na pesquisa, três no grupo de cobertura e 16 no grupo de lançamento. As 38 associações coincidiram com a hipótese anterior. A confirmação vale para a versão conferida e não valida o atendimento externo.

| Conjunto | Total | Verificação |
| --- | ---: | --- |
| Saídas únicas | 99 | Ligação de origem e destino |
| Condições | 9 | Comparações ou saída padrão local |
| Opções convergentes | 30 | Todas as opções têm o mesmo destino |
| Opções com destinos diferentes | 38 | Foco individual na Ligo, destino e número da opção |
| Inícios ligados | 9 | Contados à parte |
| Total de ligações | 185 | Exercício individual com dados sintéticos |

## Contratos

- O POST em `/v1/automations/{id}/grouped-preview` é somente de leitura e usa autenticação, associação atual e escopo de empresa. A raiz deve vir primeiro. A lista contém de 1 a 32 diagramas sem repetição. Há até 80 respostas de 100 caracteres e 240 passos. Os limites incluem 12 requisições internas e 256 KiB de resposta.
- A prévia reprocessa as respostas em memória sem persistir uma conversa, emitir mensagens ou chamar endereços externos. Um conflito de revisão bloqueia a prévia. Cada grupo é qualificado pela raiz para não confundir o nó de entrada com o grupo pai. Diagramas ausentes ou sem relação não são aceitos.
- O nó nativo de variável aceita `scriptV1` com atribuição literal, tradução ordinal com retorno da própria resposta no caso padrão e montagem JSON a partir de destino e contact. Os valores são dados e não programas. A operação de contexto exige as duas variáveis. A regra anterior sem script continua disponível.
- O perfil HTTP v2 `FORWARD_CONTACT` usa POST com JSON, revisão da credencial, origem autorizada e zero repetições automáticas. A prévia usa o dispatcher do Broker com transporte em memória e credencial sintética. Apenas sucesso leva à próxima etapa. Falha, timeout anterior ao despacho e resultado incerto são distinguidos. Na execução normal o worker mantém as políticas existentes.
- Não há credenciais ou URLs de clientes na imagem. Os seis nós nativos ficam sem destino e credencial no LAB. A validação de publicação permanece ativa. As demais saídas de erro para uso real, origem confiável do contato e mapeamento de respostas externas devem ser homologados antes de ativar o fluxo.

## Evidência e continuidade

A adaptação privada exercitou 65 execuções de script no motor nativo, 24 casos de POST em transporte controlado e 16 jornadas no servidor. O relatório privado lista todas as ligações e os IDs de posição. Os dados da empresa ficam no ambiente autorizado, separados do produto. O servidor compartilha o interpretador de rascunhos com o componente de teste. O serviço de prévia é independente da publicação de versões e da execução de conversas persistentes.

Ainda há dois grupos de reserva sem ligações na captura, divergências entre títulos e valores, mídia omitida, formulário simplificado e horários selecionados manualmente. A simulação de e-mail, mídia e repasse não constitui envio, recebimento ou confirmação de atendimento. Completar estes caminhos e a homologação de WhatsApp separadamente. Sytel e URA permanecem por último. Não foram feitas alterações no schema de banco.


## Como ensaiar uma entrada alternativa

Em **Simular → Começar por**, o início da conversa é o padrão. Para testar um trecho separado escolha o diagrama e o bloco numerado. Uma indicação de API A ou B na lista marca o início de uma sequência de destino, montagem do contexto e POST. A execução de um trecho começa com variáveis vazias e sem respostas anteriores. Começar diretamente no POST sem contexto bloqueia o avanço. Voltar ao início da conversa restaura o roteiro normal.

O parâmetro opcional `start` contém `diagramId` e `nodeId`. A resolução ocorre após conferir empresa, revisões e vínculos. A simulação não altera ligações ou pontos de entrada salvos. Três POSTs foram observados na jornada principal em horário. Os seis foram testados a partir dos respectivos trechos em quatro cenários cada. O teste isolado não demonstra alcance pelo início da conversa nem confirma entrega externa.


## Regras globais na prévia

A aba Comportamento da origem mostrou entradas por palavras-chave que não são arestas do diagrama. A configuração opcional `behaviorV1` do início principal armazena as palavras exatas e a ação de cada regra, a grade semanal em hora local, os avisos e o prazo de expiração. Cada salto aponta para grupo e nó na família já validada. Nenhum identificador de cliente é embutido no código.

- Em **Rota de fuga**, escolha um gatilho ou digite a frase como resposta. A mensagem isolada mantém a pergunta atual. O redirecionamento consome a resposta e a disponibiliza para a condição de destino. Verificar precedência e exceções por bloco na homologação.
- Em **Escala semanal**, selecione dia e hora local. A API recebe `localTime` com dia ISO 1 a 7 e minuto desde meia-noite. A abertura é inclusiva e o fechamento exclusivo. A interface continua aceitando o modo manual. O calendário consultado não listava folgas.
- **Inatividade** envia `idleMinutes` para observar o último ponto de espera. As mensagens são representativas. A prévia não agenda jobs, não mantém relógio de sessão nem cria histórico.
- As rotas globais levaram a duas APIs adicionais. Cinco das seis agora são alcançadas em ensaios desde o início com respostas ou gatilhos. O sexto acesso permanece por teste isolado. A origem de entrada desse trecho e o uso real dos serviços seguem pendentes.


## 16/12/2026 · Condição de atendimento e formulário

A conferência usou a versão publicada da Construtora no editor autorizado, sem salvar ou testar o bot na origem. A visualização inicial do corretor mostrava oito cartões. Após enquadrar o mapa, o editor mostrou 24 cartões e 23 conexões. Os painéis de propriedades revelaram destinos de escape que não aparecem entre as conexões comuns.

| Evidência | Comportamento no LAB |
|---|---|
| O início do grupo já tem destino | Mantida a sequência que chega ao primeiro POST do grupo |
| A primeira pergunta do segundo trecho não tem seta de entrada | Atalho de teste isolado. Nenhum salto acrescentado ao fluxo principal |
| Nome, e-mail e telefone levam à comparação de horário | Na igualdade com verdadeiro, segue para a fila, montagem do JSON, sexto POST e humano imediato. Fora do horário, pergunta a motivação |
| Dois humanos com o mesmo escape e estados diferentes da verificação de disponibilidade | Apenas o imediato consulta a opção de disponibilidade. A simulação sem atendentes usa o formulário após sucesso do POST |
| Formulário com três campos | Nome livre, e-mail e telefone validados. Após três erros no e-mail ou telefone, a pesquisa recebe o controle. Resposta válida segue para e-mail simulado, mensagem e pesquisa |
| Vista289 com sete cartões e nenhuma conexão | Aviso de início desconectado. Condição sem comparações, mensagem final vazia e dois direcionadores sem destino nem último checkpoint |
| Gate Residence com apenas um cartão | Aviso de grupo contendo somente o início |

A API de prévia aceita o booleano opcional `agentsOnline` e considera a equipe disponível se o campo não vier. O grafo salvo determina se o nó deve consultar essa opção e qual destino pode receber a conversa. A validação local usa e-mail do Zod e telefone de 10 a 15 dígitos com pontuação usual. Os limites exatos do validador telefônico da origem não foram comprovados. Os blocos de texto com último checkpoint habilitado ficam em limite de tentativas se o trecho isolado não tiver checkpoint anterior. O formulário tem saída explícita para pesquisa.

A resposta inclui o diagnóstico de grupo vazio ou de início desconectado e erros de validação por campo. O replay interrompe a transferência em resultado HTTP incerto, falha ou timeout. A disponibilidade, o formulário, o e-mail e a pesquisa fazem parte do ensaio do rascunho. Não há consulta a presença real ou comunicação externa.

O início alternativo ainda exige a confirmação da regra que o invoca. Antes de publicação, obter o evento de entrada ou uma versão autorizada que o vincule. Para as duas reservas é preciso definir a jornada pretendida. Preservar os diagramas sem gerar decisões comerciais artificiais.
