# Jade no Flow · voz e materiais

O piloto inicia desligado. Ele se aplica a uma única versão publicada em uma organização e um canal do Broker. A Conta 1 e a caixa API 62 devem ser conferidas no vínculo do canal antes do teste. O número, o provedor atual e as regras de distribuição na Meta permanecem inalterados nesta etapa.

## Editor

O Simulador de blocos usa o corpo de sucesso dos passos internos da Jade como texto, no mesmo formato devolvido pelo conector nativo. Antes, o simulador mostrava o objeto HTTP no lugar do link e enviava até a identificação positiva para o time humano. Para ensaiar, use um link fictício em `issue_identity`, `VERIFIED` em `wait_identity` e `CLEAR` na consulta. A confirmação da gravação continua por escrito. `DENIED`, falhas e tempo limite preservam o encaminhamento humano. Blocos HTTP comuns continuam com seu contrato anterior. A regressão em `jade-native-package.test.ts` percorre os dois setores e não acessa serviços externos.

No ensaio de 30/12 o Help voltou a perguntar pelo aparelho depois de o cliente informar que usava um telefone IP registrado. A pergunta alternativa ignorava a informação do cliente. O laboratório agora guarda na sessão o tipo de equipamento, o estado de registro e a indicação de falha de recebimento. Mesmo que a IA sugira repetir a pergunta ou que a citação seja descartada, o Help pode distinguir ligações internas e externas. A troca de empresa e uma nova ocorrência limpam essas informações. Os relatos não autorizam ações nem comprovam testes. A regressão em `jade-agent-session.test.ts` inclui uma negativa de registro e uma pergunta técnica precedida do reconhecimento do relato.

O anexo WebM pode chegar como `video/webm` no Windows mesmo para gravações de voz. O seletor da Jade lê as dimensões da mídia antes de enviar o tipo de áudio para o servidor. A presença de vídeo, duração superior a 30 segundos ou tamanho acima de 2 MiB impedem o envio. O servidor verifica o conteúdo WebM/Opus. A regressão está em `JadeLab.test.tsx`.

O Help só pode interpretar “sim” como resolução após pergunta direta e afirmativa sobre a recuperação do serviço, na mesma sequência de suporte. Perguntas negativas ou com alternativas exigem esclarecimento. O pedido de atendente mantém o relato inicial e o resumo atualizado. Os cenários estão em `jade-agent-session.test.ts`.

Em 30/12/2026, um ensaio sintético reproduziu HTTP 503 quando o Help devolveu uma paráfrase como evidência de teste. As duas chamadas à IA responderam HTTP 200. Somente a citação divergente invalidava o contrato. No laboratório, a validação agora descarta evidências sem trecho literal e as conclusões associadas, preserva as evidências válidas e o histórico e usa uma pergunta segura. Nenhum reenvio automático. Estrutura inválida, chaves extras e nomes duplicados continuam bloqueados. Os testes de regressão cobrem a confirmação da empresa, uma resposta com evidências mistas e a rejeição de campos indevidos.

Na área **Testar**, o laboratório do rascunho usa a credencial de IA da empresa. Os turnos passam pela Jade e, conforme o assunto, por Help ou Financeiro. Os três retornam propostas estruturadas. O laboratório só simula os próximos passos e não consulta cadastros, cria chamados, emite cobranças ou transfere conversas. Para ensaiar a identificação, dê um nome fictício à empresa e confirme. Nenhum nome informado no laboratório autoriza acesso a dados.

O contexto é cifrado, restrito à empresa, ao usuário, ao rascunho e à credencial. Expira após quinze minutos de inatividade. Preserva até doze mensagens recentes, resumo, relato inicial, testes citados literalmente e até três perguntas técnicas. Uma mudança de empresa limpa a identificação simulada e os testes da anterior. O pedido de atendente interrompe as perguntas. A auditoria registra a reserva do turno, sem gravar a conversa ou o áudio.

Com uma entrada de áudio, o laboratório pede uma leitura da resposta aprovada. Quando o áudio diverge, expira ou fica indisponível, o texto continua disponível com o motivo. Informações sensíveis ficam por escrito. O prazo total do laboratório é de 55 segundos. O proxy permite 60 segundos só nessa rota. O teste usa a API do provedor e pode consumir créditos. Ele não valida o transporte de áudio pelo WhatsApp.

1. No início do fluxo, ative a entrada por áudio e selecione a resposta no formato da última mensagem. O contrato usa `audioInputVersion=1` e `audioReplyMode=MATCH`. Com `TEXT` a resposta fica por escrito. Com `PREFERENCE`, a preferência vem da variável `preferenciaResposta` preenchida com “áudio”.
2. Em **Jade · informação da empresa**, selecione o modelo da empresa, ative **Usar conhecimento deste bot** e abra **Materiais deste bot**. Adicione um arquivo TXT ou Markdown em UTF-8, ou copie o texto e as perguntas de outro bloco de geração deste mesmo bot. Revise o conteúdo e a resposta padrão. A cópia mantém a personalidade e as restrições do bloco que recebe o material.
3. Para aproveitar material da empresa, clique em **Consultar bots publicados**, selecione o bot e a versão, escolha o bloco de origem e pressione **Adicionar material publicado**. A origem precisa constar no catálogo de subfluxos autorizado e ter uma base válida. O editor confere a empresa, o bot, a versão e o checksum da publicação. O limite é de 16 KiB para o conjunto e 20 perguntas por bloco. Publique apenas material aprovado para envio ao modelo. A cópia acompanha a versão do fluxo e fica fora do pacote portátil. Atualizações do original exigem nova importação e revisão. Não há indexação ou sincronização automática.
4. Os blocos internos de ERP mostram a ação e a variável de destino. Trocar o nome da variável exige revisar quem a lê. Consultar e emitir são operações diferentes. A ação fica vinculada à etapa do pacote. O editor não fornece acesso aos segredos do fornecedor.

## Ativação restrita em homologação

Confirme o mesmo valor de `JADE_VOICE_SCOPE_JSON` no processo que encaminha a entrada canônica ao Flow e no `automation-worker`. Este exemplo usa identificadores sintéticos. Substitua os IDs e as revisões pelos valores verificados na homologação. A cota é um exemplo.

```json
{
  "organizationId": "10000000-0000-4000-8000-000000000001",
  "channelId": "10000000-0000-4000-8000-000000000002",
  "automationId": "10000000-0000-4000-8000-000000000003",
  "version": 1,
  "credentialId": "10000000-0000-4000-8000-000000000004",
  "credentialRevision": 1,
  "inputNodes": ["clarify", "menu", "continue", "support_detail", "sales_detail"],
  "replyNodes": ["answer", "continue"],
  "maxMonthlyCalls": 50
}
```

- A primeira mensagem usa o início publicado do fluxo. Os IDs em `inputNodes` permitem voz apenas em perguntas V2 de texto do fluxo principal. Mantenha as confirmações de abertura e emissão por escrito. Se importar novamente o pacote, confira os IDs no grafo publicado antes de usar o exemplo.
- No `automation-worker`, o mesmo piloto deve estar descrito em `JADE_NATIVE_CONFIG_JSON`. São necessários organização, canal, automação e versão idênticos aos da voz, além dos campos `integrationId`, `accountId`, `inboxId` e `destinationRevision`. O vínculo precisa permanecer aprovado e pronto. A leitura desses campos para voz dispensa a chave de assinatura da identificação.
- O trabalhador de automações precisa do armazenamento privado de mídias e do acesso ao cofre do Broker. Autorize uma credencial ativa `AI_PROVIDER` desta empresa, origem `https://api.openai.com`. A política gerenciada usa `gpt-transcribe` e `gpt-audio-1.5`. Revise credenciais legadas que autorizem `gpt-4o-mini-transcribe` e `gpt-4o-mini-tts` antes da [descontinuação](https://developers.openai.com/api/docs/deprecations). Confirme o suporte do executor antes do piloto. O servidor consulta o cofre por ID e revisão. Nenhum segredo vai no grafo ou no JSON acima.
- A cota de voz conta separadamente transcrição e síntese, por organização e mês UTC. Uma reserva em `automation_io_audit` com tipo `JADE_VOICE` consome uma chamada inclusive em caso de falha. O limite é por chamadas, sem conciliação monetária com o orçamento de tokens de texto. Confira também o limite de gasto configurado no fornecedor.
- O transporte aceita notas OGG Opus mono de até 2 MiB. A síntese aceita até 900 caracteres, mantém links, protocolos, documentos, números e cobranças por escrito e valida a mídia antes de registrá-la. A geração e o armazenamento ocorrem antes de enfileirar uma única resposta. Uma falha de síntese antes da fila preserva o texto. Uma gravação incerta na fila requer conciliação.
- O áudio original precisa chegar ao provedor de transcrição antes da filtragem. Na Jade nativa, o motor oculta padrões de documentos, sequências de dígitos e links na entrada e no contexto que prepara para a IA de conversa. A IA recebe apenas o conteúdo permitido para a operação. O link gerado no servidor continua disponível para envio ao cliente. A filtragem por padrões tem limites, especialmente com números ditados por extenso. Revise acessos e retenção, pois o canal de origem conserva a mensagem original. Informe ao cliente que a voz é gerada por IA.
- O recebimento de uma nota da Meta e a disponibilidade do arquivo são etapas distintas. Durante os primeiros 12 segundos após o registro da mídia, a fila deixa o áudio pendente para a próxima passagem e atende as outras conversas. Essa espera não consome uma tentativa. Se o arquivo já estiver disponível, a Jade pode processá-lo imediatamente. Se o download falhar ou o prazo expirar sem arquivo, o fluxo pede texto. O prazo limita a espera pelo arquivo, sem garantir o tempo total da resposta.

## Comparação controlada

Use ambiente isolado e entradas sintéticas. Para a comparação inicial, mantenha a concessão ausente e registre a saída de um fluxo de referência em texto. Para a segunda execução, habilite somente a concessão do piloto, mantenha a mesma versão e repita os casos. A configuração seleciona o canal inteiro. Testar apenas um contato em um número ativo exige isolamento adicional no ingresso.

| Caso | Critério |
| --- | --- |
| Texto, áudio, texto | O assunto permanece na conversa. Só as respostas autorizadas ao áudio usam voz. |
| Anexo vazio, inválido, atrasado ou sem transcrição | Solicitar texto, manter a pergunta e impedir que uma transcrição tardia avance a conversa. |
| Ouvir “sim” na confirmação de uma cobrança | Nenhuma emissão. A confirmação exige o caminho escrito autorizado. |
| Falha de voz antes da saída | Conferir um único envio em texto. |
| Repetição do mesmo webhook ou recibo incerto | Conferir a chave canônica no Broker e o recibo antes de qualquer reconciliação. |
| Início de transferência durante a síntese | Descartar a resposta tardia. Conferir o time e o histórico na mesma conversa. |
| Outra organização, versão, caixa, grupo ou canal | Nenhum uso do provedor de voz do piloto. |

Meça a latência mediana e o percentil 95 da entrada ao primeiro recibo e compare também filas e tempo de resposta de outros canais. A chamada externa ocorre fora da transação SQL, mas ocupa o trabalhador enquanto espera a resposta. Homologue a concorrência antes de aumentar o tráfego.

Para encerrar o piloto, suspenda novas entradas do canal de teste, confira a fila de saídas e os casos incertos, depois remova a concessão dos processos em conjunto. Só retome após conferir a versão ativa. Nenhuma dessas etapas exige trocar a rota de produção.

## Testes locais

```powershell
node node_modules/vitest/vitest.mjs run --maxWorkers=1 apps/api/tests/unit/jade-voice.test.ts apps/api/tests/unit/jade-privacy.test.ts apps/api/tests/unit/voice-note.test.ts apps/api/tests/unit/automation-media-capture.test.ts apps/web/src/automations/node-editors/JadeEditor.test.tsx
```

Esses testes usam dados sintéticos e transporte injetado. A compatibilidade do áudio real com o fornecedor, o recebimento e o envio pelo número oficial, a mídia na caixa 62 e a transferência humana exigem homologação ponta a ponta.
