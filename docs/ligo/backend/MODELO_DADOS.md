# Entidades por jornada

| Entidade Broker | Utilização | Invariante |
|---|---|---|
| automation_definitions | Lista, identidade, rascunho, grafo e origem | Organização e revisão condicionam a escrita. Coordenadas do canvas pertencem ao grafo. A busca usa as colunas existentes |
| automation_versions | Versão ativa e histórico | Uma edição do rascunho preserva a versão publicada |
| automation_waits | Coleta e vencimento | A retomada precisa corresponder à espera ainda vigente |
| Estado local React | Filtros, seleção, zoom e prévia R2 | Sem coluna adicional ou persistência compartilhada entre empresas |

A migração 0099, as quatro colunas opcionais de origem, o índice único parcial e a deduplicação estão descritos em [persistência R2](../MODELO_DADOS.md). O recorte de listagem e identidade não exige nova migração. Dados de telas autenticadas da Ligo não foram inferidos como tabelas.

## Identidade · migração 0100

automation_definitions.description é varchar(150) anulável. Os registros anteriores continuam sem descrição. RLS, organização, índice de origem e controle de revisão existentes permanecem em vigor. A descrição é metadado da definição, fora do grafo executável e do hash da projeção R2. Aplicada somente em bancos locais de teste.

O ID público da caixa oficial corresponde a meta_connections.id. O transporte usa messaging_channels.id, resolvido por meta_connections.channel_id e organização. O vínculo ativo ou pausado usa automation_bindings.channel_id. A inserção de pergunta altera nodes e edges no grafo de rascunho da definição, sem migration.

A definição salva o nó whatsapp-flow no JSON do rascunho. connectionId é vazio ou o ID público de meta_connections da empresa. A transação consulta a relação com messaging_channels ao criar ou alterar o rascunho. Os campos do bloco não incluem credencial, destinatário ou token de sessão.

## Incrementos 0101 a 0103

meta_inboxes referencia organização e conexão por chave composta. 0102 inclui a tabela no catálogo do ciclo de vida. meta_flow_waits guarda ID de espera, empresa, conexão, campo, nó, prazo e HMACs do remetente e do recibo. RLS forçada e catálogo de exclusão. Sem JSON integral da resposta. Para ativação ainda faltam vínculo durável à execução, retenção, rotina de vencimento e gestão de chaves.
