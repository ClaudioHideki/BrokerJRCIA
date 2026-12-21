# Preparação para migrar as caixas e o Flow

## Caminho da mensagem

O canal identifica a empresa e a instância QR ou conexão Meta. A entrada deduplicada consulta o responsável da caixa. O motor usa a versão fixada do bot, mantém o estado por conversa e agenda as operações de saída. O worker do canal reconcilia a entrega com os recibos. O atendimento humano precisa de um destino válido daquela caixa. O retorno do JRC Conversas precisa identificar a mesma conversa e o autor para não produzir ciclos.

A web apresenta dois caminhos para a mesma operação. O usuário pode partir de um bot publicado e escolher caixas, ou abrir o número e escolher o bot. O vínculo comum usa `PUT /v1/channels/:id/automation`. Modelos com departamentos usam `POST /v1/automations/:id/bindings` e exigem perfil por destino. Conferir versão e revisão do responsável. Trocar uma caixa não atualiza as outras. A publicação de uma nova versão não deve deslocar uma versão anterior já escolhida. Somente a simulação pode usar caixas fictícias.

## Verificação antes de propor uma versão compartilhada

| Etapa | Evidência necessária | Estado em 17/12 |
|---|---|---|
| Inventário | Empresa, papel, caixa, provedor, ID estável, número mascarado, responsável e revisão, versão vinculada, central, equipe, rotas de API e fila | Sessão de uma única empresa. Administração global pendente |
| Compatibilidade | Origem, comando, permissões e correções de cada digest, Compose efetivo, flags, eventos, sessões e contratos de filas | Sete referências de imagem distintas no repositório do backend em 11 serviços. Comparação por serviço pendente |
| Banco | Conferir cada hash e instante no manifesto com 104 entradas e uma única execução de migração autorizada | Ler a [ADR 0011](../adr/0011-consolidacao-r05-e-qr.md). Não renumerar as duas 0099. A linha de 103 registros R05 requer reconciliação explícita se e somente se for o histórico reconhecido |
| Regressão | Entrada e resposta na mesma caixa, isolamento de empresa e de versão, deduplicação, timeout e transferência nos dois sentidos | Cenários sintéticos. Homologação com aparelhos e central pendente |
| Publicação | CI do SHA final, assinaturas, digests e matriz de compatibilidade das imagens, plano de retorno por serviço | A web isolada do LAB não pode ser promovida por inferência |
| Operação | Contrato de latência, volume, intervalo de medição, filas, erros e entrega por recibo | Repetir medição de p95 abaixo de 500 ms em condições representativas |

## Preservação e ativação futura

1. Manter os IDs de empresas, caixas e destinos existentes. Conferir escopos de credenciais por referência. Preservar o GLPI exclusivo da Branef, mídias, instâncias, sessões Evolution e bancos. Revisar por organização as exceções de mídia QR, grupos e histórico automático.
2. Ensaiar com dados sintéticos a coexistência das versões e a sequência de troca de serviços. Verificar cada contrato parceiro e direto, o painel incorporado, Meta, JRC Conversas e operações pendentes. Parar se a versão antiga não conseguir ler os registros gerados pela nova.
3. A futura implantação autorizada deve preservar vínculos e versões. Os mapas não estão dentro da imagem. Importar em rascunho, validar e aprovar cada jornada antes de publicar e fixar em uma caixa de teste. Usar nova leitura do vínculo e dos recibos se a resposta de escrita for incerta.
4. Pilotar a Construtora. Manter JRC Institucional e Agência em caixas independentes do mesmo Grupo JRC. Confirmar isoladamente as operações HOYA e Samaritano conforme o [inventário por operação](MIGRACAO_WHATSAPP.md). Manter cada jornada na origem até validar os seus destinos. Sytel e URA ficam para o fim.
5. Interromper o avanço se houver envio ambíguo, perda de sessão, divergência de proprietário, regressão de latência, falha de assinatura, fila crescente, duplicação ou retorno humano incorreto. Reconciliar as operações antes de repetir uma escrita. O retorno à imagem anterior exige esquema compatível. Trocar o código não desfaz DDL.

A lista não concede autorização para implantação, migração, pareamento ou envio. Guarde o inventário operacional fora do repositório, sem payloads, tokens ou números brutos.
