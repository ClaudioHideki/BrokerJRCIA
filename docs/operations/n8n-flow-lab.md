# Ensaio isolado de diagramas e n8n

O ensaio cobre o formato de ida e volta no n8n sem processar uma conversa. Usa a [URL de teste do Webhook](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/) em um workflow separado. O aplicativo continua atendendo pelas rotas existentes.

## Diagramas

1. Usar `parseLigo` com mapas de revisão previamente saneados e identificadores substitutos estáveis por empresa. O identificador inicial de cada filho deve coincidir com o do bloco de grupo no pai. Conferir a árvore completa antes de gravar.
2. Passar a árvore para `buildGroupedReview` com os pontos explicitamente associados por grupo e bloco. O campo `n8nReview` só admite integração desativada. Nunca resolver um destino pelo título do bloco ou copiar scripts, senhas, URLs e conteúdo de conversas da origem.
3. Usar `applyReviewedRoutes` apenas com opções confirmadas. Uma ligação por escolha, incluindo repetições. Para horários, testar aberto e fechado. A simulação recebe um booleano e não determina o expediente real. Sem saída padrão, parar no bloco. Manter em revisão os menus com destinos faltantes e variáveis externas.
4. Validar por organização, revisão e estado de rascunho. Conferir a ausência de versões e vínculos. Usar o serviço de automações e executar `previewGrouped` para cada subgrupo e opção de menu. Verificar que a lista de requisições está vazia. Não publicar o mapa de revisão.

## Contrato de laboratório

[Importar o modelo inativo](n8n-flow-lab.json) em um espaço de homologação. Substituir o sufixo do caminho por um UUID próprio. Conferir os dois nós e manter o workflow inativo. Durante a escuta manual temporária, executar o comando compilado a partir do diretório da API, com acesso ao banco pelo papel da aplicação. Usar a configuração de conexão existente em ambiente seguro.

```sh
node dist/commands/n8n-flow-lab.js "$FLOW_LAB_CONFIG"
```

O objeto JSON de configuração contém `origin` HTTPS autorizado, `url` de teste desse domínio, `revision`, `organizations` com os UUIDs permitidos e as contagens esperadas `diagrams` e `points`. Nenhum segredo deve ser incluído nos argumentos. O comando consulta apenas metadados dos rascunhos da revisão e da organização solicitadas. Não grava no banco. Os mapas devem estar sem publicação, vínculo ou versão. Até 32 eventos sintéticos por chamada. Não usar a URL de produção.

O processo envia um POST com identificadores fictícios de organização, sessão e turno e uma referência aleatória do ensaio. Não há envio de IDs internos, nomes de agentes, conversas, contatos, URLs de clientes ou segredos. As operações são AGENT, CONFIRM e CANCEL. O retorno deve ser HTTP 200, identificar o ensaio correto e devolver cada evento em ordem. O comando verifica a resposta do agente e correlaciona os dois estados de transferência simulados.

O transporte usa HTTPS com validação de domínio e endereço, limite de 32 KiB, tempo máximo de 10 segundos, sem redirecionamento ou repetição. VERIFIED indica que o lote sintético foi validado. BLOCKED rejeita a configuração, REJECTED indica resposta incompatível e UNKNOWN exige inspeção da execução antes de outro ensaio. A proteção DUPLICATE existe apenas na mesma instância do verificador. Novas execuções independentes não compartilham esse estado.

## Limites operacionais

Nenhuma chamada aos agentes ativos ou à fila humana. O workflow de ensaio não autentica agentes nem prova entrega pelo WhatsApp. A escuta temporária recebe exclusivamente dados fictícios. Para tráfego real faltam perfis autenticados por empresa, regras de negócio traduzidas, registros duráveis de posse e deduplicação, prevenção de atendimento simultâneo, confirmação do canal oficial e teste de transferência e retorno em fila isolada. O comando fica separado do servidor e dos workers.

O modelo segue a [documentação de importação do n8n](https://docs.n8n.io/workflows/export-import/). Os resultados de campo e as referências das contas permanecem fora do Git.
