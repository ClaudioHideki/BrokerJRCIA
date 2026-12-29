# 0019 · Segundo texto do mesmo turno na central

Proposta em validação local. Sem ativação por padrão.

## Motivo

O processador de automação reserva textos e o de mensagens os entrega. Nos dois atendimentos sintéticos observados, o menu já estava reservado quando a saudação chegou à central. O próximo envio esperou outra volta por todas as empresas. A confirmação da saudação ultrapassou o limite de 900 ms do processamento em lote.

## Decisão

Permitir uma única busca adicional após confirmação canônica, somente em modo contínuo e no escopo exato selecionado pelo operador. A configuração `FLOW_CENTRAL_PAIR_SCOPE` usa quatro segmentos separados por barra na ordem empresa, canal, automação e versão publicada. Os três primeiros são UUIDs e o último é inteiro positivo. O arquivo opcional [compose.central-pair.yaml](../../infra/dokploy/compose.central-pair.yaml) restringe a variável ao processo de mensagens.

O segundo envio exige a mesma execução, espera por evento, turno, conversa, destino, integração, posse e revisões. Tanto a reserva como a confirmação usam o caminho existente e a transação da empresa. Sem prova de primeira entrega, após troca de atendente ou com tentativa prévia do segundo texto, o caminho rápido não inicia outro envio. Nada autoriza reprocessar um resultado incerto. A seleção específica prevalece sobre a configuração mais ampla para a mesma empresa.

## Limites e verificação

O ganho é possível somente quando o segundo texto já foi reservado. Esta mudança não acelera a entrada inicial nem garante prazo. O teste de integração cobre concorrência, versão, escopo, perda de resposta e atendimento humano. Medir entrada, execução, reserva, gravação e recibos separadamente em piloto autorizado. Interromper se houver duplicidade, perda de ordem ou piora das outras filas. Para desfazer o piloto, retirar a configuração no próximo ciclo controlado do worker preservando as reservas. Nenhuma migração.

## Descoberta

A consulta de contexto admite destinos META e mantém o teto de 16 KiB com cursor. A descoberta não concede autoridade para registrar ou assumir o canal. A instalação e a troca continuam sujeitas aos contratos da migração 0055. O registro incompatível é rejeitado antes de gerar o desafio.
