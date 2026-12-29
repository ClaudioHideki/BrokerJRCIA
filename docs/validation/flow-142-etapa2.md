# Flow · verificação das 142 opções no editor

Esta etapa parte da revisão `e27e2c8`, que inclui a recepção assinada da central e a migração `0105_flow_authors`. Os ajustes de simulação e conversão abaixo pertencem à etapa seguinte, na branch `codex/flow-catalogo-etapa2-2812`. Para conferir o que está publicado, compare a revisão da imagem com a da branch.

## O que o autor de um bot consegue verificar

| Faixa | Cobertura | Limite de execução |
| --- | --- | --- |
| [JRC-001 a 035](flow-chatbot-35.md) | 18 opções nativas, 16 rascunhos com ensaio local e uma prévia de WhatsApp Flow | Cinco rascunhos têm conversão explícita. A conversão de IA precisa de credencial e política da empresa. A conversão de cartões para menus é textual. |
| [JRC-036 a 082](flow-conectores-47.md) | 25 consultas convertíveis em HTTP, 21 escritas simuladas e uma captura local | A consulta exige endpoint e configuração do autor. A escrita simulada não é enviada ao fornecedor. O adaptador deve verificar a identidade e o vínculo com a empresa. |
| [JRC-083 a 142](flow-voz-60.md) | 60 operações de voz com cenários e variáveis locais | A prévia usa respostas fictícias. Não faz chamadas, gravações nem transferências em telefonia. |

O catálogo mantém cada opção editável no desenho. As funções simuladas permitem verificar entradas, decisões e destinos. Só o motor autorizado pela empresa pode executar ações reais. A [matriz de aceite](flow-142-aceite.csv) registra o levantamento inicial. As três tabelas acima detalham as verificações e os limites atuais por código.

## Reproduzir o teste do editor

Em uma cópia com dependências instaladas e código já registrado no Git, execute na raiz do Broker.

```sh
npm run build
npm run build:native-flow-editor -- --out .sessions/native-flow-editor
node scripts/test-native-flow-editor.mjs .sessions/native-flow-editor --catalog
```

O teste usa um servidor temporário em 127.0.0.1 e uma central fictícia. A sessão tem edição, sem autorização para publicar. A cada código, o teste confere busca, título, inclusão, alteração de nome, desfazer, refazer e retorno ao desenho inicial. Falha se o editor tentar uma gravação, habilitar publicação, carregar recurso externo ou cruzar o escopo da sessão. Os testes dos motores e dos formulários cobrem as regras específicas de configuração.

## Banco e compatibilidade

O teste de integração em `apps/api/tests/integration/r05-consolidation.test.ts` também parte de um banco vazio migrado até a 0104. Mantém uma transação concorrente na tabela de vínculos, verifica que a tentativa de migração falha sem alteração parcial, libera a transação, migra e executa o migrador de novo. Confere o histórico, a criação única do gatilho e a tabela de permissões vazia. O teste de autoria exercita duas empresas, a revisão concorrente e a revogação durante a edição.

A leitura de prontidão da revisão anterior exige os objetos que já existiam. A da nova revisão exige também a tabela de permissões. O ensaio em PostgreSQL 16 confirmou as duas prontas depois da migração. A verificação do histórico completo continua estrita por revisão. Uma reversão da aplicação deve preservar o histórico e a tabela nova, sem executar o migrador da imagem antiga.

## Pendências antes de ativar fornecedores

- Conferir cada adaptador com uma conta autorizada, dados de teste e recibos correlacionados. Validar separadamente a entrega, a deduplicação e a transferência para uma pessoa.
- Homologar telefonia e áudio com transportes disponíveis e permissões por empresa. Registrar a evidência do canal por operação.
- Manter as escritas bloqueadas até existir suporte para recibos e reconciliação. Uma resposta incerta deve ser consultada antes de qualquer nova tentativa.
- Medir a abertura do editor em dispositivos com menos memória. A compilação web sinalizou o tamanho do pacote principal acima de 500 kB. A medição local da segunda etapa foi de aproximadamente 332 kB com gzip.
