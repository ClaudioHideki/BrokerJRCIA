# Arquitetura e caminho do evento

A interface React de /automations/new monta LigoReview. parseLigo valida grupos e arestas locais. buildLigoDraft produz AutomationGraphV1. O Fastify em apps/api/src/http/routes/automations.ts exige JWT, vínculo atual e papel OWNER ou ADMIN. O serviço verifica a organização ativa e flow_features na transação do tenant. O editor AutomationStudio consome a definição nativa, usa FlowCanvas e delega validação e simulação ao módulo automations.

O caminho de produção começa apenas com versão válida e vínculo explícito. O roteador admite o evento, a execução usa versão imutável e dependências de subfluxo, engine.ts gera efeitos e esperas, o worker persiste o turno e o outbox, e scheduler-worker libera prazos. Os workers de IO e mensagens mantêm os efeitos externos separados. O importador não cria versões, bindings, execuções ou mensagens. O módulo flows legado e a delegação do JRC Conversas foram preservados.

Redis participa da limitação de requisições no teste web. PostgreSQL mantém os dados de execução. Mídia privada depende de catálogo e storage. Evolution, Meta, Chatwoot, IA, armazenamento, Docker, Dokploy, Traefik e CI de produção não foram acionados. O painel local não é monitoramento de produção.
