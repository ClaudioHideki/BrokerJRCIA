# Consolidação do Broker JRC · 15/12/2026

| Referência | Evidência | Uso |
|---|---|---|
| main remota | 029818594b846ed0314d54c79d38239ddf5ec65a | Ancestral comum. Sem mudança na branch |
| codex/broker-s0-p0-api-20261214 | 7181bd012f9778b9ffef83fef7b0709f72ac7f77 | Base da integração, inclui regras de pausa, mídia QR e compatibilidade dos ciclos Branef |
| codex/broker-s0-p0-live-mirror-20261214 | 389e10c603394c11ad3f6373d4e829713c49e9cf | Mesmo conteúdo da rota integrations e do chatwoot-worker na comparação com a base P0. O restante da árvore difere |
| codex/ligo-r2-teste-20261214 | aa8c726e41b49b77ba2c28e037b9892c006b677e | Cinco commits além da main, incluindo o importador em 7251ef8 e validação de caixas em 60dfd45 |
| codex/broker-p0-r05-20261215 | Candidata local | Integração com 11 conflitos resolvidos e preservação das duas migrations 0099 |
| Instalação R05 da VM | Nove serviços em execução no recorte, API e bancos saudáveis | A nova candidata ainda não substituiu a instalação |

Imagens efetivas da VM verificadas em leitura no projeto Flow R2 LAB. API `sha256:08101e72a65b02e25153b3a4f60b29bcb512ecb53efc9d7bfc2a85c39fb62a2f` e Web `sha256:afa0d84a0c71f1fd5d5a801007e593d339c820135e703526e459a9497c1227ff`. A associação a 60dfd45 e aa8c726 vem do controle R05. Os testes desta entrega usaram contêineres separados.

O checkpoint histórico da frente de estabilidade registra a API 7181bd0 e o live-mirror 389e10c no servidor 0 em 14/12. A revisão efetiva atual de produção não foi verificada nesta rodada. A cronologia do incidente precede esses patches. Não atribuir os sintomas históricos à candidata.

## Materiais

PDF R05, controle de versões e matriz de 252 cenários de origem localizados. Inventariados LigoKit.zip (221 entradas), JRC_Ligo_R2.zip (236) e JRC_Ligo_Broker_20261214.zip (8). A análise complementar da Construtora usa o mapa R2. Os arquivos brutos e os dados de sessão ficam fora do repositório. O documento Diagnostico_Broker_JRC_20261214.md não foi localizado nas pastas de entrega consultadas. Os números históricos vêm do escopo fornecido e dos checkpoints existentes. O inventário dos ZIPs não equivale a revisar individualmente todas as entradas.

## Limites

O checkout anterior com 129 mudanças locais e as outras frentes foram preservados. A compatibilidade do protocolo de atendimento por empresa foi mantida ao incorporar o bloco WhatsApp Flow. Nenhuma regra GLPI foi ativada para o Grupo JRC. Sem reprocessamento, novo fornecedor, pareamento, transmissão real, alteração do LAB em uso ou ação em produção.
