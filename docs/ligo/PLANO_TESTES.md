# Reprodução em laboratório isolado

Usar Node 24.19.0, dependências do lockfile e a revisão fixada de upstream/evolution-api. Definir TEST_DATABASE_ADMIN_URL para uma instância descartável e TEST_REDIS_URL para Redis de teste. LIGO_R2 aponta para a pasta privada JRC_Ligo_R2. Sem ela, os casos de captura não são exercitados.

```sh
npm run build
npm test -- --maxWorkers=5
npm test -- --maxWorkers=3 ligo FlowCanvas NewAutomation AutomationStudio SubflowEditor automation-data-v2 http-query-simulation business-hours scheduler-input-timeout
npm run test:integration -- --maxWorkers=1 ligo-r2 automation-input-timeout automation-subflow-persistence flows-storage
npx playwright test ligo-r2.spec.ts
node docs/ligo/build.mjs
git diff --check
```

Usar apenas uma conta sintética com o módulo habilitado. Conferir que uma segunda gravação abre o mesmo ID, que outra organização não o vê e que alterações importadas com a mesma revisão geram conflito. Nenhuma publicação ou ativação é necessária para revisar os mapas.
