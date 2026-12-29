# Fila geral da caixa no JRC Conversas

O bloco de atendimento humano oferece uma escolha explícita de fila. O contrato V4 reutiliza o destino da V1 com a empresa, integração, conta, caixa e versões validadas e usa `target.kind = INBOX_QUEUE`. Limpar o campo de agente ou time da V1 continua inválido. V2 é local e V3 usa o diretório. Não há alteração de tabelas nem de fluxos publicados.

O serviço confere a participação de agentes na caixa, vínculo, identidade da conversa, controles e política antes de abri-la. Uma transferência para a fila envia somente a abertura para o JRC. A confirmação requer ler a conversa no escopo certo, aberta e sem responsável ou time. Uma operação incerta admite apenas conciliação por leitura. O Broker preserva intervenções humanas e não tenta desfazer uma atribuição concorrente.

## Evidências da candidata

- O compilador passou. Onze arquivos de teste cobriram 118 casos do motor, editor e atendimento. A segunda rodada de 53 casos incluiu os textos de orientação e repete parcialmente o conjunto anterior.
- Cinco cenários em PostgreSQL 16.15 descartável com JRC simulado confirmaram a espera pela mensagem anterior, efeito único, recuperação após perda da resposta, preservação de atribuição humana, bloqueio de caixa vazia e isolamento de organizações com IDs numéricos iguais.
- Na homologação, verificar visibilidade compartilhada, membros da caixa, atribuição automática nativa e a política de distribuição adicional do JRC. Exigir usuário da integração com papel de administrador. Conferir a pausa do bot, a presença da conversa na fila da equipe e o recebimento de resposta no contato controlado.

## Implantação

Atualizar os leitores da configuração e os consumidores da fila antes de habilitar a opção do editor. A versão anterior do serviço não conhece o novo contrato. Uma reversão que envolva versões V4 em uso exige suspender novas admissões V4 e confirmar que não há efeitos V4 em curso. Preservar o histórico e os registros incertos. Uma implantação de código não concede acesso à linha do WhatsApp nem troca o parceiro de roteamento.

## Espera pela cópia na central para a fila V4

A suíte estendida detectou quatro falhas na revisão b48c5cf ao deixar uma mensagem de entrada ou de saída sem confirmação do espelho. A fila podia ser aberta antes de o último texto ser copiado. A correção só se aplica a conversa individual da Meta no transporte do Broker com fila V4, fora do escopo com a regra específica da BRANEF. Os outros destinos conservam o contrato anterior.

A espera considera mensagens do contato admitidas e consumidas nesta execução e saídas de texto ou mídia desta execução anteriores à transferência. Ignora histórico. Confere o recibo da tentativa com a mesma empresa, integração, revisão de destino, conta, caixa, canal, mensagem e conversa local e remota. Uma atualização de status pendente não anula a confirmação existente. O prazo permanece de 120 s a partir da criação do pedido. O motor não reemite uma ação desconhecida e pede intervenção quando a condição não se resolve.

No laboratório com PostgreSQL 16.15 e cliente de central simulado, os dez cenários de `native-inbox-queue-v4.test.ts` passaram após a correção. Foram incluídas as provas de atraso de entrada e saída, resposta perdida da abertura, conta distinta, histórico, prazo e incerteza. O teste de tipos também passou. Uma confirmação comprova criação remota, sem assegurar a visibilidade da tela do agente ou o retorno de uma mensagem real. Manter o piloto desligado até conferir a chegada de uma primeira mensagem real, a disponibilidade do histórico, a resposta humana, o controle de reentrada e os recibos no canal pretendido.
