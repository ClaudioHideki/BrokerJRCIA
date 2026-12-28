# 0017 · Canal oficial por caixa da central

A WABA continua pertencendo a uma organização. O titular autoriza o uso de um canal específico em outra empresa sem transferir o token, a propriedade do canal ou o acesso a outras caixas. Um canal nativo não admite um segundo consumidor de retransmissão.

O recurso POST /v1/integrations/chatwoot/control/meta-lines/{inboxId} usa a autenticação de controle existente e o ator externo. O comando status lê a situação de um vínculo local, inclusive a proteção de saída. Habilitar uma nova linha exige configuração explícita em JRC_META_LINE_GRANTS no serviço e no processador, aprovação dos responsáveis pelas organizações e janela de ativação. Por padrão a lista é vazia. A revisão da central é conferida novamente.

Cada autorização inclui owner (titular), business (empresa atendida), host (organização da central), channel, key (UUID da chave de controle), origin, account, inbox, revision, waba, phone (ID da Meta), since e until em UTC, mode e templates (pares de nome e idioma separados por dois pontos). Não armazenar chaves, dados operacionais nem identificadores de clientes no repositório.

- NATIVE mantém o caminho de mensagens atual e permite consultar a situação da linha. O envio de modelo parte de uma conversa já vinculada e elegível.
- RELAY permite leitura paginada das novas entradas de texto e resposta pública vinculada à conversa da linha. Requer uma caixa de API dedicada sem outro emissor e sem vínculo nativo concorrente. Repetir a leitura com sobreposição e deduplicar pelos IDs no destino.
- Só conceder acesso após validar que o contato é elegível pela política da empresa. A entrega de modelo exige consentimento no Broker, autorização do modelo e validação pelo processador. Os códigos de recusa e de limitação suspendem novas tentativas conforme a política da linha.
- Remover a autorização de todos os processos para revogar. Verificar filas antes de encerrar. A proteção do observador continua soberana e nenhum comando assume controle de conversa na Meta.

A migração de campanha existente, o compartilhamento de tokens e as alterações de roteamento externo ficam fora da ativação automática. Validar novamente o canal, os recibos e a reversão com contato controlado antes de mudar o responsável pelo atendimento.
