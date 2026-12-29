# 0021 · Jade nativa, validação de identidade e transferência

**Decisão em homologação.** Usar o motor do Flow, as versões de subfluxo, a fila de efeitos e o cofre por organização já existentes. O pacote contém a Jade, Identificação, Suporte, Financeiro, Comercial e Transferência. As entradas numéricas funcionam mesmo quando a classificação não está disponível. O agendamento afeta o aviso da equipe humana. O caminho automático fica disponível todos os dias.

## Limites da autorização

A IA classifica ou responde com o material autorizado. O servidor decide qual remetente está na conversa, qual ERP consultar e qual operação pode ocorrer. Os blocos internos usam `jadeConfigVersion: 1`. A política da versão publicada deve corresponder à organização, ao canal, à integração, à conta, à caixa, à revisão do destino e a três times diferentes. O pacote exportado não leva chaves, times, números, páginas de clientes ou credenciais. Revalidar publicação e vínculos após cada alteração de versão.

No modo direto da Operadora, um único cadastro com CNPJ válido identifica a empresa. O telefone é uma indicação opcional de contato reconhecido. O remetente da conversa ainda vincula o desafio ao canal e à execução. Acesso a dados privados e operações pede autorização assinada independente, limitada à execução e ao setor.

A página de identidade recebe o documento no corpo de uma requisição de origem permitida. O token vai no fragmento do link. A abertura da página e uma prévia do mensageiro não confirmam o cadastro. Armazenar somente os resumos autenticados do desafio e as referências autorizadas nas novas tabelas. O link, que pode constar na conversa e no estado do fluxo, é sensível até expirar. Proteger os históricos e nunca incluir links reais nos relatórios, nem habilitar registro de corpos HTTP no proxy. O provedor de transcrição trata o áudio antes da filtragem de texto.

## Efeitos com recibo

O formulário reclama o desafio uma vez. Uma nova validação exige nova solicitação. O resultado só retoma a mesma execução, no mesmo setor, durante a espera, sob controle do bot. Uma cobrança ambígua vai para o Financeiro. O cliente confirma por mensagem escrita após a pergunta. A emissão e a abertura têm nova verificação de acesso e reserva durável. A confirmação no ERP precisa ter origem e correlação válidas. Em caso de resposta incerta a operação permanece em revisão. Não reenfileirar sem conciliação com o fornecedor.

As equipes usam as atribuições nativas do JRC. A resposta livre exige uma janela aberta pelo cliente. O aceite humano explícito pode solicitar um único modelo de utilidade aprovado após o vencimento, com opt-in comprovado. Reatribuição automática e recibo do modelo não constituem nova entrada. As duas pontas precisam concordar sobre o relógio original, o canal e a sessão.

## Consequências

- Uma instalação sem configuração continua com a automação anterior. O cadastro da linha na Meta por si só não comprova entrega.
- As políticas deste piloto autorizam uma versão por vez. Drenar atendimentos em curso antes de substituir o escopo. Um material importado é uma cópia. A alteração da fonte requer revisão e nova publicação.
- As interfaces normalizadas de [ERP](../operations/jade-erp.md) exigem adaptação e teste contra os contratos dos fornecedores. O [guia de voz](../operations/jade-voice.md) descreve os limites dos materiais, custos e acesso ao transcritor.
- A migração aditiva precisa de ensaio em banco descartável, validação do livro de migrações, privilégio mínimo e compatibilidade das revisões. A reversão operacional desliga a versão e reconcilia as pendências. Preservar tabelas, recibos e histórico.
- A troca de mensagens exige a [lista de verificação](../operations/jade-migracao.md). Nenhum teste sintético autoriza a substituição de tráfego ao vivo.
