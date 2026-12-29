# 0022. Conversa e voz no rascunho da Jade

O Playground normal continua determinístico. No rascunho salvo da Jade, o administrador pode testar a conversa em português com uma credencial de IA da própria empresa. Só o envio explícito de texto ou de uma gravação chama o provedor e pode gerar custo. A interface informa que a voz é sintética.

O laboratório usa a orientação do bloco de resposta do rascunho, preserva até seis pares da conversa por quinze minutos de inatividade e vincula o contexto cifrado à empresa, ao autor e às revisões do fluxo e da credencial. Não há histórico em disco no navegador. O registro do teste no banco contém identificadores, modo e limite estimado. A ordem de reserva impede a repetição de um turno com o mesmo identificador, inclusive após falha incerta. O limite mensal do teste considera a estimativa de texto e o uso operacional existente. Voz tem limite de chamadas separado. Esses limites são locais e não representam a fatura do provedor.

Uma entrada por voz segue transcrição, resposta e síntese quando o conteúdo permite. Respostas que precisam de leitura ou falhas de síntese mantêm o texto. O console pede acesso ao microfone apenas com ação do operador no documento do Playground. O laboratório não tem acesso a ERP, filas, envios, ferramentas ou à caixa de atendimento. A validação do roteamento, das operações com identidade e das respostas de WhatsApp continua separada.

## Verificação

Testes de contrato HTTP, integração com PostgreSQL descartável, OpenAI simulada, restrições do servidor web e interface do Playground. Homologar voz real com conteúdo fictício e credencial autorizada. Manter os rascunhos sem vínculo e o controle do número inalterado.
