# 0024 | Credenciais por empresa e operações HTTP por bloco

## Decisão

A empresa cadastra uma vez a URL HTTPS e a autenticação. O cofre guarda a chave. O bloco API v2 referencia a credencial por identificador e revisão, define a operação, mapeia variáveis e seleciona o que guardar da resposta. O catálogo não oferece atalhos de fornecedores internos. Os nomes de registros existentes continuam pertencendo à organização que os cadastrou.

O formulário aceita Bearer, chave em cabeçalho, Basic e um objeto JSON de cabeçalhos de autenticação. O caminho base limita o destino pelo segmento completo, tanto na publicação quanto no envio. Para trocar de destino é necessário criar outra credencial. O editor pede confirmação para substituir uma URL incompatível. Criar, importar ou salvar um rascunho rejeita marcadores de autenticação no conteúdo HTTP. Essa verificação é complementar e não identifica todo valor opaco. Nunca insira chaves na URL, em parâmetros ou no corpo.

GET, POST, PUT e PATCH descrevem a operação. A prévia usa dados locais. Uma falha após possível envio de uma escrita exige conciliação antes de repetir. Autenticação com renovação OAuth, assinatura proprietária, XML e envio de chave na query exigem avaliação separada.

## Modelos

Em 29/12/2026, revisamos o [catálogo](https://developers.openai.com/api/docs/models/all) e as [descontinuações](https://developers.openai.com/api/docs/deprecations). O contrato compartilhado lista modelos de conversa estáveis compatíveis com Chat Completions e saída estruturada, sem data de desligamento anunciada. A tela sugere GPT-5.4 mini em novas conexões. Voz e transcrição têm políticas separadas. Verificar acesso consulta o modelo do projeto sem gerar conteúdo. Essa verificação não comprova saldo, geração, voz nem acesso a todos os modelos do catálogo.

Em uma conexão salva, Alterar modelo cruza os modelos da chave com o catálogo revisado. A gravação valida o modelo exato no provedor antes de atualizar a política por empresa, identificador e revisão. O segredo criptografado permanece intacto. A troca exige rever fluxos que usam a revisão anterior. O orçamento de testes é compartilhado com Verificar acesso. Não há substituição automática de modelo por erro de acesso.

## Compatibilidade e aceite

- Não regravar segredos, fluxos antigos ou credenciais durante a entrega. Revisar os modelos legados antes da data de desligamento.
- O catálogo só devolve a base adicional quando solicitada pela nova interface. Clientes anteriores podem continuar com seu contrato. Validar o isolamento por empresa e o bloqueio de destinos divergentes.
- Confirmar a versão do executor de E/S antes de habilitar as operações. Validar voz com o executor de automações atualizado em piloto separado. A implantação do cadastro não ativa atendimento nem faz consultas aos ERPs.
