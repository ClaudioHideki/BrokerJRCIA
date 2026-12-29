# Jade e Bem-te-vi

O [adaptador BTV](../../apps/api/src/modules/jade-identity/btv.ts) segue os contratos de cliente, titularidade e segunda via observados na exportação v3.9. O Broker consulta o fornecedor por HTTPS com uma credencial do cofre da própria empresa. O Flow e a IA recebem apenas os resultados previstos pela operação. O fluxo exportado não é executado.

## Compatibilidade com o JRC Conversas

Na revisão cd92dce78 do Grupo JRC, o cliente do ERP usa o cabeçalho `token` e lê o CNPJ de `cpfcnpj`. O código externo pode vir de cod_cliente, codcliente ou cli_clientes_codcliente. O adaptador direto aceita os três e rejeita códigos contraditórios. O cabeçalho é restrito ao perfil Bem-te-vi controlado pelo servidor, com credencial HTTP_HEADER no cofre e origem permitida. Validar a configuração efetiva com um cadastro interno antes da ativação. Telefones podem vir de uma consulta separada na central. A Jade não exige essa consulta para identificar a empresa.

## Identidade e escopo

O cliente informa apenas o CNPJ no formulário protegido. A Jade valida os dígitos verificadores, remove a formatação e consulta `GET /cliente` com o parâmetro `cpfcnpj`. A empresa só é identificada quando o ERP devolve um único cadastro com o mesmo CNPJ válido e um código de cliente positivo. A Jade recusa CPF, nome, resultado ambíguo ou CNPJ divergente.

O telefone é opcional. Se a empresa configurou `phoneField` e o número do cadastro coincide com o remetente, `recognizedContact` vale `true`. O adaptador reconhece números brasileiros com DDD e números internacionais com DDI explícito. Quando o campo estiver ausente, inválido ou diferente, o contato fica sem reconhecimento e a identificação da empresa continua normalmente. O arquivo de referência não documenta busca por telefone.

Identificar uma empresa ou reconhecer o contato não concede acesso aos dados financeiros. Para listar cobranças ou emitir uma segunda via, o Broker exige uma concessão válida para aquele atendimento e valor booleano verdadeiro no campo financeiro homologado do cadastro. O Suporte usa o código KSYS correspondente à empresa identificada. Quando faltar uma autorização ou o vínculo entre os sistemas, encaminhar ao atendimento humano sem exibir dados do ERP.

## Parâmetros do servidor

O perfil `CORE_V1` agrupa `btv` e `ksys`. Estes são os campos de `btv`.

| Campo | Condição |
| --- | --- |
| `organizationId` | UUID da organização do piloto, igual ao do perfil KSYS e do vínculo verificado. |
| `origin` | Origem HTTPS do Bem-te-vi autorizada no cofre, sem caminho, parâmetros ou barra final. |
| `credentialId`, `credentialRevision` | UUID e revisão positiva da credencial da empresa naquele ambiente. A integração de referência usa autenticação por cabeçalho HTTP. |
| `documentField` | Nome do campo direto de CNPJ no cadastro. Obrigatório para identificar a empresa. |
| `phoneField` | Campo opcional de telefone para reconhecimento do contato, sem efeito sobre permissões. |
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
- A consulta por CNPJ usa parâmetro GET por exigência do contrato do fornecedor. Confirmar que proxy, monitoramento, histórico de requisições e registros do fornecedor omitem a query string. Manter telefone, documento, endereço de entrega, referência de resgate e chaves fora do chat da IA e dos logs.
- Com `READ_ONLY`, conferir identificação da mesma empresa com telefone reconhecido, diferente, internacional e ausente. Conferir a recusa de CPF e CNPJ divergente, a ausência de concessão financeira, cobrança quitada e cobrança de terceiro. Verificar que o usuário recebe encaminhamento apropriado quando uma verificação falha.
- Com autorização específica e conta controlada, verificar confirmação da cobrança escolhida, uma emissão única, resgate apenas pelo fluxo autorizado, expiração e repetição da mesma confirmação. Conferir que nenhum envio acontece para outra empresa ou linha.
- Para ativar a escrita real, revisar origem, cofre, acesso do Financeiro, vínculo do piloto, custódia, recibos e autorização explícita no Flow. Até essa validação, manter `READ_ONLY` e o atendimento na fila definida pela empresa. A reversão da emissão é retornar a `READ_ONLY` e reconciliar eventuais recibos pendentes.

A [suíte do adaptador](../../apps/api/tests/unit/jade-identity-btv.test.ts) usa transporte e dados sintéticos. A aprovação local comprova o comportamento desses cenários. A resposta real do ERP, o mapeamento dos campos e a entrega de um documento real ainda dependem da homologação autorizada.
