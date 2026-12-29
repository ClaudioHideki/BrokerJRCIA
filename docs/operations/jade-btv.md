# Jade e Bem-te-vi

O [adaptador BTV](../../apps/api/src/modules/jade-identity/btv.ts) segue os contratos de cliente, titularidade e segunda via observados na exportação v3.9. O Broker consulta o fornecedor por HTTPS com uma credencial do cofre da própria empresa. O Flow e a IA recebem apenas os resultados previstos pela operação. O fluxo exportado não é executado.

## Identidade e escopo

O arquivo de referência permite consulta de cliente por documento, código e nome. Não há consulta por telefone documentada nesse arquivo. O modo `CORE_V1` do Broker começa com um [vínculo assinado de curta duração](../../apps/api/src/modules/jade-identity/core-directory.ts) entre o remetente e os códigos de cliente. A origem desse vínculo deve ser um cadastro verificado. Para Suporte, o código da empresa no KSYS precisa estar vinculado ao registro BTV correspondente.

O cliente informa o documento no formulário protegido. A Jade consulta `GET /cliente` com `cpfcnpj` e exige exatamente um cadastro, documento com dígitos verificadores válidos, telefone coincidente e código positivo. O telefone deve vir como texto brasileiro com DDD, com ou sem DDI 55. Não há tentativa por apelido, nome parcial, últimos dígitos ou inclusão e remoção do nono dígito. O resultado precisa corresponder ao vínculo assinado inicial.

O Financeiro exige autorização financeira explícita nesse vínculo e valor booleano verdadeiro no campo homologado do cadastro. O Suporte pode seguir sem permissão financeira. Se a consulta não devolver os campos necessários ou houver mais de um titular possível, encaminhar ao atendimento humano sem exibir dados do ERP.

## Parâmetros do servidor

O perfil `CORE_V1` agrupa `btv` e `ksys`. Estes são os campos de `btv`.

| Campo | Condição |
| --- | --- |
| `organizationId` | UUID da organização do piloto, igual ao do perfil KSYS e do vínculo verificado. |
| `origin` | Origem HTTPS do Bem-te-vi autorizada no cofre, sem caminho, parâmetros ou barra final. |
| `credentialId`, `credentialRevision` | UUID e revisão positiva da credencial da empresa naquele ambiente. A integração de referência usa autenticação por cabeçalho HTTP. |
| `documentField`, `phoneField` | Nomes distintos de campos diretos do cliente, confirmados com o fornecedor. Obrigatórios para validar o formulário. |
| `billingField` | Campo direto distinto que retorna `true` para autorização financeira. Sem ele, nenhuma emissão. |
| `mode` | `READ_ONLY` por padrão. `EXECUTE` só após aprovação da empresa para a origem e a credencial do ambiente escolhido. |
| `documentOrigin` | Origem HTTPS exata que disponibiliza o documento ao titular. Obrigatória em `EXECUTE`, igual à origem autorizada no serviço de resgate. |

Os nomes dos campos de documento, telefone e autorização financeira não foram comprovados pelo arquivo exportado. Validar uma resposta controlada antes de configurar o perfil. Não usar campos como conta ativa ou cliente encontrado para representar autorização financeira. Em particular, se o ERP não expuser uma autorização inequívoca, manter o encaminhamento ao Financeiro.

## Leitura e emissão

1. `BTV_FIND_CLIENT` busca por `codcliente` em `GET /cliente` e aceita somente o código esperado.
2. `BTV_GET_CLIENT_CONTEXT` confirma o cadastro financeiro e busca `GET /cobrancas` com `codcliente` e `abertas=1`. A operação devolve até cem identificadores únicos. Páginas parciais sinalizadas, cobranças alheias, quitadas ou repetidas impedem a operação.
3. `BTV_SECOND_COPY` exige confirmação específica do usuário para aquela cobrança. Antes da reserva do recibo, o adaptador consulta novamente o cadastro e a relação de cobranças abertas. A [camada de operações](../../apps/api/src/modules/jade-identity/operations.ts) controla autorização, escopo e idempotência. O envio usa um único `POST /cobranca/segundaVia` com `codcliente` e `codcobranca` inteiros. O transporte não segue redirecionamentos nem repete a requisição.
4. Antes do envio e da custódia da resposta, o adaptador confirma que a autorização continua válida. Aceita um único endereço HTTPS da origem aprovada. A [custódia](../../apps/api/src/modules/jade-identity/documents.ts) protege o endereço e emite uma referência de uso único válida por dez minutos. Linha digitável, código de barras e Pix não são alternativas de entrega pelo Flow.
5. Timeout, resultado contraditório, ausência de URL confiável ou falha de custódia após o POST deixam a operação sem confirmação. Conferir o recibo e o fornecedor antes de qualquer nova ação. Não repetir a emissão automaticamente.

## Homologação e ativação

- Em homologação, selecionar origem e credencial exclusivas do ambiente isolado. A exportação original exige ambiente de produção para escrita. No Broker a autorização é por empresa, perfil e destino, com leitura como padrão. Não reutilizar credenciais reais em simulações.
- A consulta por CPF ou CNPJ usa parâmetro GET por exigência do contrato do fornecedor. Confirmar que proxy, monitoramento, histórico de requisições e registros do fornecedor omitem a query string. Manter telefone, documento, endereço de entrega, referência de resgate e chaves fora do chat da IA e dos logs.
- Com `READ_ONLY`, conferir identificação, troca de remetente, ausência de permissão, cobrança quitada e cobrança de terceiro. Verificar que o usuário recebe encaminhamento apropriado quando uma verificação falha.
- Com autorização específica e conta controlada, verificar confirmação da cobrança escolhida, uma emissão única, resgate apenas pelo fluxo autorizado, expiração e repetição da mesma confirmação. Conferir que nenhum envio acontece para outra empresa ou linha.
- Para ativar a escrita real, revisar origem, cofre, acesso do Financeiro, vínculo do piloto, custódia, recibos e autorização explícita no Flow. Até essa validação, manter `READ_ONLY` e o atendimento na fila definida pela empresa. A reversão da emissão é retornar a `READ_ONLY` e reconciliar eventuais recibos pendentes.

A [suíte do adaptador](../../apps/api/tests/unit/jade-identity-btv.test.ts) usa transporte e dados sintéticos. A aprovação local comprova o comportamento desses cenários. A resposta real do ERP, o mapeamento dos campos e a entrega de um documento real ainda dependem da homologação autorizada.
