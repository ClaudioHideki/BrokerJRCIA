# Jade · acesso direto ao KSYS

O adaptador em [ksys.ts](../../apps/api/src/modules/jade-identity/ksys.ts) executa três operações do suporte. A referência funcional é a exportação KSYS v3.13 fornecida à JRC. O adaptador não executa os scripts exportados. As consultas e a gravação passam pelo transporte HTTPS do Broker e pela credencial da empresa.

## Identificação e autorização

A entrada `customerRef` deve ser o código numérico da empresa de origem no KSYS, confirmado pela integração de identidade para aquela organização e conversa. A ponte precisa validar a correspondência dos cadastros antes de entregar esse código. É inseguro supor que os códigos de duas bases diferentes coincidam. Documento, nome, dados ditados ao bot e chave de um atendente não substituem esse vínculo.

O código da origem e a empresa que recebe o chamado têm funções diferentes. Se os chamados de várias empresas forem registrados na mesma operação, configure `targetCompanyId`. O adaptador inclui um identificador da empresa de origem no título e na descrição. Reconhece também o identificador `COD_EMPRESA_CLIENTE` da referência da Jade. O protocolo de outro cadastro jamais deve retornar ao cliente. Quando o chamado legado usa apenas documento para distinguir a origem e há semelhança, o resultado exige conferência humana.

## Parâmetros do servidor

Para usar o adaptador direto, configure `JADE_NATIVE_CONFIG_JSON.profiles.driver` como `CORE_V1`. Preencha `profiles.ksys` com os campos abaixo e `profiles.btv` com a configuração homologada do Bem-te-vi. Os dois adaptadores devem pertencer à mesma organização do Broker.

| Campo de `KsysConfigSchema` | Configuração |
| --- | --- |
| `organizationId` | UUID da organização no Broker. |
| `baseUrl` | Diretório HTTPS homologado terminado em `/php-helpdesk`, sem usuário, senha, parâmetros ou fragmentos. |
| `credentialId`, `credentialRevision` | UUID e revisão positiva da credencial ativa no cofre da mesma organização, com autorização para a origem HTTPS escolhida. |
| `authMode` | Para uma credencial única do KSYS, use `CUSTOM_AUTH` sem os campos de seleção de uma segunda credencial. |
| `bemteviCredentialId`, `bemteviCredentialRevision` | No modo anterior, sem `authMode`, a API e a empresa têm dois registros Bearer diferentes. Esses dois campos indicam o segundo registro. |
| `clientPages` | Objeto opcional em que cada chave é um código de empresa KSYS e cada valor é a página conhecida, de 1 a 20. O padrão é a página 1. |
| `targetCompanyId` | Código numérico da empresa que recebe as solicitações. Omitir somente quando for a própria origem. |
| `writeEnabled` | A gravação fica desligada por padrão. Somente `true` permite preparar a abertura. |
| `requesterId` | Código do solicitante aprovado. Obrigatório para gravação. |
| `typeId`, `itemId`, `serviceId` | Códigos de tipo, item e serviço homologados para a classificação. Obrigatórios para gravação. |
| `priorityId`, `statusId` | Prioridade inicial, com padrão 1, e status inicial opcional. |

## Cadastro único no Broker

Em **Credenciais → Criar credencial → KSYS**, use os dois campos protegidos ou **Colar JSON**. Ambos gravam uma única versão da credencial. O formato segue o [contrato do Helpdesk](https://api.ksys.net.br/php-helpdesk/openapi.yaml). Exemplo fictício para o modo JSON

```json
{
  "headers": {
    "Authorization": "Bearer TOKEN_DA_API",
    "Authorization-Bemtevi": "Bearer TOKEN_DA_EMPRESA"
  }
}
```

Os dois valores precisam ser diferentes. Os campos protegidos acrescentam o prefixo Bearer. No JSON, inclua o prefixo em ambos. A origem da credencial fica restrita a `https://api.ksys.net.br`. A Jade usa o diretório `/php-helpdesk` e apenas os endpoints de clientes, tickets e abertura autorizada. Os valores não entram na configuração dos blocos. O cliente e o agente de IA não escolhem a URL, a credencial ou a empresa de destino.

O cadastro e a verificação local não comprovam acesso externo. Antes de ligar a Jade, configurar e revisar o vínculo do perfil com a empresa e a revisão da credencial, conferir a versão do worker de I/O e homologar uma consulta autorizada. A abertura continua desligada por padrão. Os vínculos com pares antigos não são migrados automaticamente.

## Operações e critérios de aceite

1. **Localizar o cliente.** `KSYS_FIND_CLIENT` chama `clientes.php` com GET, página conhecida e limite de 200. Exige resposta de sucesso, página correta e um único cadastro com o código esperado. O fluxo exportado não demonstra filtro de busca direta por código. Se o cadastro mudar de página, revisar o índice de mapeamento. Não percorrer a base inteira durante o atendimento.
2. **Conferir duplicidade.** `KSYS_CHECK_TICKET_DUPLICATE` usa GET em `tickets.php` com `cod_empresa`, página e limite de 200. A leitura bloqueia em caso de erro, divergência ou evidência incompleta. Aceita até 50 páginas e interrompe a varredura se o orçamento de 15 segundos já foi consumido antes da próxima consulta. Desconsidera chamados encerrados, inclusive status 5 a 8. Compara as palavras relevantes de títulos e descrições sem acentos, com limiar de 35%. Em uma empresa compartilhada, um pedido semelhante sem prova da origem requer análise.
3. **Abrir com confirmação.** `KSYS_CREATE_TICKET` exige o UUID da confirmação do cliente e a reserva durável da intenção no Broker. O adaptador verifica o cliente, registra em memória os protocolos anteriores, confere duplicidade e revalida a autorização da conversa antes de enviar uma única vez o objeto `solicitacao` a `criar_solicitacao.php`. A operação inclui uma chave de idempotência e um marcador opaco para conciliação. O controle de repetição depende do recibo do Broker, independentemente do suporte do fornecedor ao cabeçalho.
4. **Confirmar o efeito.** Após dois segundos, uma nova consulta de tickets procura um único chamado aberto que não constava na leitura anterior. Verifica a origem, o assunto, o marcador, o solicitante, o encaminhamento para grupo ou analista e o vencimento. Um protocolo retornado no POST precisa coincidir com o registro encontrado. Se houver perda da resposta ao POST, somente essa leitura integral pode confirmar a abertura. Sem evidência suficiente, manter a intenção em conciliação e não reenviar.

Cada chamada tem prazo de cinco segundos, sem redirecionamento e sem tentativa automática adicional. As consultas admitem até 256 KiB de resposta. Respostas incompletas ou grandes demais não autorizam a emissão de protocolo. O adaptador não envia nome, documento ou telefone como campos de identificação. O fluxo chamador deve minimizar e revisar o texto livre de suporte antes de encaminhá-lo.

## Validação antes de habilitar

A [suíte local](../../apps/api/tests/unit/jade-identity-ksys.test.ts) usa dados sintéticos e transporte simulado. Para homologar, confirmar a credencial e a correspondência entre cadastros, consultar uma empresa autorizada e conferir a classificação com o responsável pelo suporte. Uma abertura real controlada precisa provar que o fornecedor preserva os marcadores e devolve o protocolo, solicitante, grupo ou analista e prazo no GET posterior. Até essa evidência, manter a criação automática desligada.
