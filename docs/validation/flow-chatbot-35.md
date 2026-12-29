# Chatbot do Flow · JRC-001 a JRC-035

O editor mantém **18 opções nativas, 16 rascunhos e uma prévia** nesta faixa. Os 16 rascunhos ganharam **Testar bloco localmente**. Cinco permitem conversão explícita de configurações compatíveis em blocos do Flow. O cadastro original continua em rascunho até a confirmação do autor. A conversão substitui somente a instância selecionada no diagrama em edição. **Desfazer** recupera a configuração anterior.

As linhas *Nativo* e *Prévia* registram o contrato já existente e os limites da [matriz de aceite](flow-142-aceite.csv). A verificação nova deste incremento cobre os rascunhos, o motor local e a interface em ambiente de teste. As 35 opções continuam sujeitas à homologação do canal.

| Código | Função e modo | Campos e comportamento conferidos | Limites e validação pendente |
| --- | --- | --- | --- |
| JRC-001 | Texto · Nativo | Mensagem com variáveis e captura opcional. A matriz registra saudação local. | Conferir a alternativa para dados ausentes e a apresentação no canal. |
| JRC-002 | Menu · Nativo | Enunciado, opções numeradas, variável e saídas. A matriz registra três destinos fictícios. | Homologar reordenação, sinônimos, prazo e esgotamento. |
| JRC-003 | Menu IA · Conversão e teste | Pergunta, critério, exemplos por intenção, variável e destinos. O motor foi exercitado com intenções reordenadas e resposta ambígua. Dúvida abre um menu para confirmação. | De 2 a 19 intenções com nomes distintos de até 80 caracteres. A categoria Dúvida fica reservada. Taxa de confiança preenchida impede a conversão. Conferir o modelo, a política de custo e a classificação real. |
| JRC-004 | Formulário · Nativo | Perguntas, tipos, variáveis, tentativas e prazos por campo. | Homologar validação, retomada e conservação das respostas anteriores. |
| JRC-005 | Carrossel · Conversão e teste | Introdução, cartões, títulos, botões e destinos por identificador. Em menu textual, cada botão vira uma escolha e grava a posição do cartão. O teste confere a troca de ordem e rejeita canal incompatível. | A conversão exige ao menos dois cartões e aceita até 30 escolhas textuais com destinos de bloco. A imagem e as ações interativas dependem do canal. |
| JRC-006 | Pesquisa · Conversão e teste | Pergunta, escala, variável e tentativas. As quatro escalas são texto livre, sim ou não, 1 a 5 e 0 a 10. O motor aceitou 0 e 10 e recusou 11 e 01 na escala de 0 a 10. | O vínculo com a pesquisa externa fica de fora. A saída guarda a resposta na conversa. Limite fixo de 1 a 100 sujeito ao espaço no diagrama. Na escala de 0 a 10 cada tentativa usa duas etapas e 14 ligações. Homologar persistência única no serviço externo. |
| JRC-007 | Temporizador · Nativo | Duração e mensagens opcionais de início, espera e término. | Testar reinício do processo e interrupção por atendimento humano. |
| JRC-008 | Card · Conversão e teste | Título, descrição, imagem, botão, valor e destino. O menu de texto mantém os valores configurados ou a posição. Destinos divergentes ou ausentes bloqueiam a conversão. | O menu exige duas opções ou mais e captura ativa. Imagem, link e cópia não são enviados. Verificar suporte do canal aos formatos interativos. |
| JRC-009 | Mídia dinâmica · Teste | Referência, variável de URL ou nome da variável Base64, tipo declarado e legenda. O teste recusa formato incompatível e origem externa ao exemplo. | Sem acesso aos bytes. Homologar custódia, tipo real, tamanho e autorização da origem. |
| JRC-010 | Coleta · Nativo | Tipo de mídia, variável, referências da conversa e tentativas. | Conferir tipo recusado e acesso à referência da mídia. |
| JRC-011 | Imagem · Nativo | Caixa, arquivo autorizado, legenda e saídas de recibo. | Conferir formato, entrega e legenda no aparelho. |
| JRC-012 | Vídeo · Nativo | Caixa, arquivo autorizado, legenda e saídas de recibo. | Conferir tamanho máximo e reprodução no aparelho. |
| JRC-013 | Áudio · Nativo | Arquivo, nota de voz e alternativa textual. A matriz registra configuração da alternativa. | Conferir formato e recibo nas rotas de voz e texto. |
| JRC-014 | Documento · Nativo | Caixa, arquivo e legenda. | Conferir nome do arquivo e recusa de mídia de outra empresa. |
| JRC-015 | Execução de IA · Conversão e teste | Modelo fixo, instruções, contexto, mensagem e variável. A conversão prepara geração de texto. O ensaio compara uma intenção fictícia com a autorizada. | A conversão exige remover as regras adicionais de intenção. O texto fica na variável. Para enviá-lo, configure outra etapa. Homologar modelo, orçamento e intenção por bot. |
| JRC-016 | ChatGPT · Nativo | Modelo, credencial, conhecimento do bot, orçamento e contingência conforme a validação anterior. | Homologar indisponibilidade, limites e fundamentação das respostas. |
| JRC-017 | Arquivos · Teste e preparação de consulta | Operação, coleção, arquivo ou pergunta. O teste descarta o retorno após revogação do acesso. | Consultar admite preparação HTTP. Indexar continua em teste. Homologar autorização, indexação e busca. |
| JRC-018 | Assistente · Teste | Assistente, sessão, mensagem e contexto. O teste bloqueia outra sessão e proposta de executar ferramenta. | Homologar memória, isolamento por contato e ações permitidas. |
| JRC-019 | SMS · Teste | Remetente, destinatário, mensagem e recibo simulado. Recibo incerto fica sem destino automático. | Homologar formato do remetente, entrega e conciliação sem duplicar. |
| JRC-020 | E-mail · Teste | Remetente, destinatários, cópias, assunto, corpo e anexo. O teste mostra HTML como texto e recusa endereços inválidos e quebras no assunto. | Homologar anexos, limites e recibos com o fornecedor. |
| JRC-021 | Humano · Nativo | Caixa, time ou agente. A matriz registra transferência em central simulada. | Homologar indisponibilidade, resumo privado, posse e retomada. |
| JRC-022 | Identificador Webchat · Teste e preparação de consulta | Identificador, contato, empresa, retomada e frase de pré-transferência. O teste recusa divergência de identidade ou empresa. | A retomada é simulada. Validar autenticação e duração da sessão. |
| JRC-023 | WebView · Teste | Título, página, botão, fechamento e retorno. O teste valida a origem e a disponibilidade de fechar. | Sem abertura de página. Homologar navegação e política de origens por canal. |
| JRC-024 | WhatsApp Flow · Prévia | Configuração da caixa, tela inicial e retorno fictício no Playground. | Publicação bloqueada. Homologar a sessão, o formulário oficial e a deduplicação com a Meta. |
| JRC-025 | Transferência externa · Teste | Serviço, fila, sessão, resumo, prazo e recibo. Aceite sem retorno mantém a pausa. Outra sessão ou recibo incerto exige revisão. | Sem transferência real. Homologar controle da conversa e retorno autenticado. |
| JRC-026 | Identificador WhatsApp · Teste e preparação de consulta | Identificador empresarial opaco, empresa e contato. O ensaio funciona sem telefone e rejeita associação divergente. | Homologar o vínculo do identificador com os registros da Meta. |
| JRC-027 | API · Nativo | Método, endereço permitido, credencial, corpo e seleção de campos JSON. | Homologar contrato da resposta e rotas de falha no destino. |
| JRC-028 | API v2 · Nativo | Resposta, projeção de campos e tratamento de escrita sem confirmação conforme a matriz. | Homologar respostas tardias e retorno autenticado. |
| JRC-029 | Script · Nativo | Operações do Flow, variável, regras e revisões. A matriz registra salvamento e reabertura. | Conferir a transformação com amostras autorizadas. Sem JavaScript livre. |
| JRC-030 | Mensagem Customizada · Teste | Canal, modelo, corpo e variáveis. O teste recusa canal ou modelo divergente. | Homologar os formatos e o catálogo de modelos do canal. |
| JRC-031 | Direcionador · Nativo | Destino escolhido por bloco. A ligação permanece no grafo. | Conferir retorno e rejeição de ciclos imediatos. |
| JRC-032 | Transfer de bot · Teste | Bot, entrada, resumo e variáveis explicitamente autorizadas. O teste recusa outra empresa e evita nova ação se o destino já controla a sessão. | Não há troca de proprietário no servidor. Homologar vínculo, versão e exclusividade do processamento do evento. |
| JRC-033 | Grupo · Nativo | Subfluxo, versão publicada, prazo e retorno ao diagrama. | Homologar retorno, dependências e recusa de referências circulares. |
| JRC-034 | Condicional · Nativo | Variável, comparação, valor e saídas Sim e Não. | Conferir valores ausentes, zero, falso e texto no cenário de destino. |
| JRC-035 | Anotação · Nativo | Texto, cor e referência visual sem saída de conversa. | Conferir reabertura e ausência de efeitos em uma versão do bot. |

## Como repetir a validação

1. Abra o bloco no editor, configure a variável de saída e conecte os destinos. Em **Testar bloco localmente**, preencha apenas amostras fictícias. O teste mostra o destino e os valores calculados na tela. Ele não grava os exemplos, envia mensagens, faz chamadas ou comprova a entrega.
2. Para o Menu IA, use exemplos separados por linha. O teste local procura frases inteiras, sem distinguir acentos e maiúsculas. Com duas correspondências, nenhuma correspondência ou confiança abaixo do limiar, o resultado pede esclarecimento. A escala local de confiança vai de 0 a 1. Essa regra de teste independe do classificador do fornecedor.
3. O teste de páginas e links usa a origem fictícia `https://portal.example.invalid`. Para mídia use `https://midia.example.invalid`. O ensaio aceita nomes de referência e metadados, sem buscar os arquivos.
4. Para converter Pesquisa, Card ou Carrossel, abra **Revisar integração**. Para Menu IA e Execução de IA, escolha **Converter para blocos de IA**. Leia os avisos e confirme. O editor confere os tipos disponíveis na empresa. Nenhuma credencial é atribuída automaticamente. A configuração incompleta impede a publicação.
5. Na conversão de IA, revise modelo e orçamento. Erro e tempo limite levam à saída Falha. Resultado desconhecido interrompe o percurso simulado. Uma operação remota incerta continua exigindo conciliação.

## Evidência local

Os testes abaixo foram executados com `npm.cmd test -- --maxWorkers=1` seguido dos caminhos selecionados. A execução local utilizou dados sintéticos.

- [Conversões locais](../../apps/web/src/automations/local-draft-activation.test.ts) · 15 casos, incluindo regressões anteriores.
- [Conversões de IA no motor](../../apps/web/src/automations/chatbot-ai.test.ts) · 6 casos com retorno sintético e validação dos caminhos.
- [Teste dos rascunhos](../../apps/web/src/automations/chatbot-trial.test.ts) · 18 casos para as 16 funções.
- [Painel e histórico de edição](../../apps/web/src/automations/ChatbotDraftTools.test.tsx) · 7 casos com React e DOM simulado.

As provas do conjunto integrado, da integração contínua, da imagem, da implantação e dos fornecedores são etapas independentes. Este relatório não registra autorização de publicação ou ativação por empresa.
