# Broker JRC | Publicação da API e da migração 0104

**Candidata local de 22/12/2026. Publicação pendente.** Usar a branch codex/broker-producao-login-meta. Descartar para este ambiente o Broker-JRC.patch da main e a tentativa baseada em 98 migrações. O patch e o bundle de produção representam a mesma mudança. Usar apenas um deles, sobre a base exata.

## O que foi conferido no Zero

- Base 118e17178dddf8220ffb57b8fb2e93141df58823. Os 443 JS do dist da API compilada antes das mudanças coincidiram com os do contêiner observado por SHA-256 do conteúdo concatenado em ordem de caminho, 879b418bd23310894f0562ed1a0fcb49d5e240ec43c0c587595bb48d154e17c9. A comparação não identifica o digest da imagem inteira nem as versões de web e workers.
- O diário tem 104 entradas até 0103_meta_flow_waits. SHA-256 dos pares hash:created_at em ordem cronológica unidos por vírgula igual a 4475e164a05d38697cafe4ac0e24fe9af6dfd9e9680f569005ff3527d2517bf6. A main examinada tinha 98.
- Seleção de organização com espera de 199 s em consume_login_selection. Reprodução local com leitura concorrente. A 0104 troca o bloqueio exclusivo da organização por FOR SHARE. Preserva os bloqueios de usuário e associação, impede reutilização da seleção e respeita suspensão. Não exclui outras causas de lentidão.
- Grupo JRC, Operadora, destino de atendimento READY, transporte META/BROKER_TRANSPORT. A conexão do Broker ficou PENDING com META_AUTHORIZATION_RECHECK_REQUIRED desde 17/12. Houve evento de conta, sem prova da causa da pendência. A Graph confirmou número CONNECTED na WABA, conta APPROVED, saúde AVAILABLE, aplicativo esperado em subscribed_apps, assinatura messages e callback esperado. Zero modelos listados. primary_funding_id retornou HTTP 400 código 10. Conferir cobrança no WhatsApp Manager. A aprovação da conta não comprova a aprovação do aplicativo.
- A API antiga tenta assinar de novo ao consultar a prontidão. A candidata usa [GET para consultar a assinatura](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-account/subscribed-apps-api/), exige o ID do app e conserva o POST no cadastro. A consulta usa a primeira página. Se o app não aparecer, conferir paginação antes de qualquer alteração. Só tenta registrar com PIN explícito e status PENDING do telefone. Estados desconhecidos exigem revisão. A atualização pelo serviço ainda grava estado local e pode liberar tráfego ou revogar um token inválido.

## Procedimento no Dokploy

1. Revalidar base, diário, filas, conexões, titular da função, versão dos serviços e saúde dos espelhos. A API respondeu 200 em /ready, mas individual-mirror-worker apareceu unhealthy. Investigar antes da janela. Confirmar recuperação disponível e registrar os digests anteriores em ambiente restrito. Parar em caso de divergência ou ausência de retorno seguro.
2. Em CI, revisar o commit e usar images.yml com component=api, publish=false e include_recovery=false, Node 24.19.0. Após aprovação de publicação, gerar a imagem revisada com publish=true e guardar o digest imutável. Validar em homologação o início da API e os workers antigos contra a 0104. A referência de runtime acompanha a 0104. A prova estrutural permanece compatível com os objetos de 0103. Nunca usar o migrador genérico para essa janela.
3. Em tarefa efêmera isolada da imagem, substituir o entrypoint por node. Fornecer apenas à tarefa MIGRATION_DATABASE_URL, UPGRADE_DATABASE, UPGRADE_ORGANIZATION_ID, UPGRADE_ORGANIZATION_COUNT e UPGRADE_INVENTORY_SHA256. A contagem é de **todas** as organizações. O hash cobre UUIDs em texto ordenados por id, unidos por vírgula, UTF-8 e SHA-256 hexadecimal minúsculo. Validar inventário aprovado de fonte independente. Manter segredos fora dos logs e do Compose.
4. Executar `node apps/api/dist/db/upgrade-0104.js --check-shared`. Esperar PENDING e só o hash e4a6d48ed2a7b323193f1a8b609fcb98a16e3e0b811aa12b65405c2a4b8a7d42. Se CURRENT, não reaplicar. Após autorização e na janela, fornecer o hash revisado em APPROVED_0104_SHA256 e executar `node apps/api/dist/db/upgrade-0104.js --apply-shared`. Conferir CURRENT com nova consulta. Bloqueios de tabelas usam NOWAIT, demais esperas de lock têm limite de 1 s. Em erro, conferir diário antes de nova tentativa. Nunca cancelar transações de clientes.
5. Definir JRC_REVIEWED_API_IMAGE com repositório e @sha256 do artefato. Combinar o Compose efetivo com infra/dokploy/compose.api-0104.yaml por último. Comparar o resultado em ambiente protegido. A única diferença permitida é services.api.image. Preservar JRC_API_IMAGE compartilhada, redes, web, filas, volumes e workers. Publicar apenas api sem recriar dependências. Se o painel não permitir essa seleção, interromper. Uma réplica única pode ter indisponibilidade na troca. Usar troca gradual já validada ou janela de manutenção acordada.
6. Conferir /ready, login e seleção com a conta existente, isolamento, taxa de erros, webhooks, filas, latências e espelhos. Em regressão, suspender a troca e voltar a API ao digest anterior. Para desfazer a mudança de lock, usar migração corretiva revisada que restaure a definição anterior e valide proprietário e permissões. Não apagar o diário nem restaurar o banco compartilhado por cima de tráfego novo.
7. Com a fila avaliada e autorização operacional, revalidar a conexão existente da Operadora pelo Broker sem PIN. Não forçar READY no banco. Se persistir PENDING, registrar somente motivo sanitizado e conferir ativos, permissões, assinatura, saúde e cobrança. Validar entrada no atendimento, retorno enviado ao aparelho autorizado, recibos e um único envio por ação. Não reutilizar mensagens reais dos clientes.

## Retirada da Evolution

Não encontrei requisito nominal de desinstalação do servidor no [App Review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review/) ou no [guia de Tech Providers](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers/). Isso não autoriza o uso de integrações não oficiais. Os [termos do Business App](https://www.whatsapp.com/legal/WhatsApp-Terms-for-WhatsApp-Business-App) restringem aplicações que interagem com o serviço sem consentimento prévio por escrito. A [política de mensagens](https://business.whatsapp.com/policy) prevê restrições. [Baileys](https://github.com/WhiskeySockets/Baileys) usa WhatsApp Web. A [coexistência oficial](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/) trata de Business App e Cloud API e pode desvincular dispositivos.

- A amostra mostrou 23 canais Baileys em cinco organizações, 23 instâncias e uma tarefa de saída. Desligar o motor agora pode interromper clientes. A Operadora já tem transporte Meta. A 0104 mantém a instalação compartilhada e não certifica conformidade.
- Usar infra/dokploy/evolution-inventory.sql com psql -X -v ON_ERROR_STOP=1 e acesso autorizado de leitura global. A consulta é agregada e falha se RLS limitar visibilidade. Erro ou resultado parcial bloqueia o desligamento. Distinguir histórico retido de dependência ativa sem apagar registros.
- Suspender novas adesões ao transporte não oficial mediante aprovação. Por organização, confirmar consentimento, propriedade, elegibilidade, recursos sem equivalente, grupos, mídia, automações e histórico. Definir janela e alternativa de atendimento. Validar número e WABA oficiais, entrada, saída, entrega, modelos e roteamento antes de cortar cada canal. Evitar processamento duplo. Se falhar, pausar e manter atendimento por alternativa autorizada.
- Só retirar o motor após reconciliar todas as tarefas e resultados incertos, zerar dependências ativas, conferir agendamentos, callbacks e réplicas e obter aceite de cada responsável. Remover de fato QR, sessões, rotas e dependências do produto oficial. Revogar segredos obsoletos após a transição, manter histórico conforme retenção e auditar tráfego residual. Não ocultar funcionalidades do revisor.

## Prova para a Meta

Usar o usuário existente e a caixa Operadora. Para [App Review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review/), anexar uma explicação e um vídeo separado por permissão. O [guia de Tech Providers](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers/) pede demonstrar o envio e a criação de modelo.

1. whatsapp_business_messaging — criar uma mensagem no Broker em conversa de teste autorizada e mostrar o recebimento no cliente WhatsApp. Correlacionar entrega com webhook, sem expor tokens, números de terceiros ou histórico.
2. whatsapp_business_management — criar um modelo de teste no Broker, mostrar o retorno real e a listagem. Distinguir criação e aprovação do modelo.
3. Conferir no painel verificação empresarial, [verificação de acesso](https://developers.facebook.com/docs/development/release/tech-providers/), permissões avançadas necessárias, política de privacidade, exclusão de dados e instruções de revisão. Sem envio, criação, gravação ou submissão reais nesta preparação.

## Evidência local

239 testes passaram e um foi omitido. Node 24.18.0 local, Vitest 4.1.12, PostgreSQL descartável e tráfego Graph simulado. Suítes direcionadas, sem execução integral do repositório.

| Verificação | Resultado |
|---|---|
| API, contratos HTTP, webhooks, mensageria, diário e planejador | 72 em 10 arquivos |
| PostgreSQL, sessão, login, isolamento, Meta, modelos e recibos Chatwoot | 157 em 7 arquivos. O caso de rollback para worker anterior depende de TEST_PRE_DISPATCH_PREVIOUS_WORKER, ausente |
| Renderização do Compose com valores sintéticos | 9, incluindo igualdade integral exceto imagem da API. O Docker local exigiu localizar o plugin no perfil isolado |
| Fixação de imagens no Compose | 1 |
| npm run typecheck e npm run security:contracts | Passaram |
| Ensaio 0103 → 0104 com duas organizações sintéticas | Recusou hash e inventário divergentes e lock concorrente. Preservou 104 entradas no erro. Aplicou uma vez e repetiu com 105 |
| Consulta de inventário | Executada em banco local sem vínculos legados. Os zeros locais não representam a produção |

Sem push, CI remoto, imagem publicada, alteração de produção ou teste externo de escrita. A validação da imagem, do serviço de espelhamento e das permissões efetivas continua pendente.
