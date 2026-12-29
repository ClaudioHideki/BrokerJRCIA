# 0020 · Agente de homologação e fila geral do Flow

Candidata de 29/12/2026. Sem alteração de esquema ou ativação de canal.

## Motivação

A transferência para a fila geral perdia sua intenção ao exportar um pacote ou aplicar a seleção de um agente em lote. Uma chamada de chatbot também precisa distinguir o texto do cliente da identidade da empresa, conversa e turno. Uma resposta de outro turno ou após a tomada de controle por um atendente não deve continuar o bot.

## Decisão

- Conservar no pacote a versão 4 e o alvo `INBOX_QUEUE`. Remover o destino, inclusive as revisões de origem. No editor da empresa receptora, selecionar a caixa novamente e confirmar a fila. Entradas inválidas bloqueiam a importação. O assistente de configuração em lote respeita essa escolha. Pacotes antigos já convertidos em V1 precisam de reexportação ou escolha manual.
- Usar o bloco HTTP v2 existente. O perfil `N8N_AGENT_HML` limita o ensaio a POST com o texto atual, sem parâmetros, cabeçalhos livres ou repetição. O editor importa o perfil, sem criar uma nova família de blocos. A autorização é independente do arquivo importado.
- Só usar em instalação isolada. A API e o worker de I/O leem a mesma lista de concessões em `FLOW_N8N_AGENT_LAB_JSON`. Ausente por padrão. A API impede publicar sem autorização e vincular a um canal diferente. O worker recusa endereços fora de `/webhook-test/<nome>`, exige segredo Bearer do cofre e revisão correspondente, aplica política de origem, prazo, limite de resposta e proibição de redirecionamentos. Um nome de workflow ou uma indicação de ambiente no JSON não prova isolamento.
- Conferir a concessão contra empresa, versão publicada, bloco, canal, conversa, integração, conta, revisão do destino e caixa. Conferir a posse pelo bot antes do POST e de novo na transação de retomada. A execução deve estar aguardando o mesmo bloco e a credencial deve continuar ativa. A chave do turno é o identificador da saída reservada pelo banco, usado também em `x-request-id`. A reserva passa para `UNKNOWN` antes da chamada. O processo libera a transação durante a espera HTTP.
- Verificar conversa e turno retornados, campos repetidos e conflitos entre as ações. O normalizador recebe o recibo original e projeta apenas `kind`, `texto`, `complemento`, `setor` e `grupo`. A transferência exige rota autorizada e pedido pendente. O Flow ainda precisa obter o recibo da fila. Uma orientação de espera, destino desconhecido, resposta incompleta, mudança de autoridade ou falha incerta não agenda outra saída. Preservar a pendência para revisão.
- Não habilitar em um canal público. Uma autorização para uma conversa de teste limita o POST, mas não limita o roteamento inicial do canal a essa conversa. Usar somente entrada sintética isolada. A política de produção, a integração dos serviços de suporte e cobrança e a validação do retorno de um atendente são etapas independentes.

## Consumo da resposta

O perfil de agente conserva a espera de integração quando alguém tenta retomá-la manualmente, mesmo com a chave de um turno válido. A decisão consulta o nó na versão publicada sob o bloqueio da execução. O fluxo HTTP comum mantém o comportamento anterior. Quando uma resposta ou encerramento inclui um seletor de destino preenchido, o adaptador retém a decisão para revisão. O turno permanece sem nova saída.

## Verificação e recuo

Usar os testes de [contrato](../../apps/api/tests/unit/n8n-agent-dispatch.test.ts), [decisões](../../apps/api/tests/unit/jade-response.test.ts), [concorrência com PostgreSQL](../../apps/api/tests/integration/n8n-agent-dispatch.test.ts) e [fila geral](../../apps/api/tests/integration/native-inbox-queue-v4.test.ts). O teste de banco exemplifica o formato da concessão com dados sintéticos. Não incluir credenciais, dados de produção ou identificadores reais em arquivos de exemplo.

Para retirar o piloto, suspender novas entradas no laboratório, revisar operações incertas sem reenvio e remover o vínculo e a concessão específicos. Preservar os registros, a versão anterior e os demais canais. Não ativar o provedor anterior em paralelo com um emissor novo.
