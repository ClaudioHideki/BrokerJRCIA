# Fila geral da caixa no JRC Conversas

O bloco de atendimento humano oferece uma escolha explícita de fila. O contrato V4 reutiliza o destino da V1 com a empresa, integração, conta, caixa e versões validadas e usa `target.kind = INBOX_QUEUE`. Limpar o campo de agente ou time da V1 continua inválido. V2 é local e V3 usa o diretório. Não há alteração de tabelas nem de fluxos publicados.

O serviço confere a participação de agentes na caixa, vínculo, identidade da conversa, controles e política antes de abri-la. Uma transferência para a fila envia somente a abertura para o JRC. A confirmação requer ler a conversa no escopo certo, aberta e sem responsável ou time. Uma operação incerta admite apenas conciliação por leitura. O Broker preserva intervenções humanas e não tenta desfazer uma atribuição concorrente.

## Evidências da candidata

- O compilador passou. Onze arquivos de teste cobriram 118 casos do motor, editor e atendimento. A segunda rodada de 53 casos incluiu os textos de orientação e repete parcialmente o conjunto anterior.
- Cinco cenários em PostgreSQL 16.15 descartável com JRC simulado confirmaram a espera pela mensagem anterior, efeito único, recuperação após perda da resposta, preservação de atribuição humana, bloqueio de caixa vazia e isolamento de organizações com IDs numéricos iguais.
- Na homologação, verificar visibilidade compartilhada, membros da caixa, atribuição automática nativa e a política de distribuição adicional do JRC. Exigir usuário da integração com papel de administrador. Conferir a pausa do bot, a presença da conversa na fila da equipe e o recebimento de resposta no contato controlado.

## Implantação

Atualizar os leitores da configuração e os consumidores da fila antes de habilitar a opção do editor. A versão anterior do serviço não conhece o novo contrato. Uma reversão que envolva versões V4 em uso exige suspender novas admissões V4 e confirmar que não há efeitos V4 em curso. Preservar o histórico e os registros incertos. Uma implantação de código não concede acesso à linha do WhatsApp nem troca o parceiro de roteamento.
