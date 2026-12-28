# 0016 · Observação por linha e proteção de saída

Uma linha atendida por outro parceiro pode compartilhar mensagens com o Broker. Processar essas cópias como entradas ao vivo acionaria uma segunda automação e poderia permitir respostas concorrentes.

O escopo identifica organização, canal, integração, caixa, revisão, WABA e telefone da Meta. A proteção de saída persiste independentemente da janela de coleta. Ecos e recibos usam o histórico idempotente. A central recebe apenas a representação necessária para exibir a conversa. Sem credencial e destino aprovados, a observação não deve ser ativada.

O aceite operacional exige confirmar o provedor original, a ausência de outra URA e uma única cópia por mensagem na caixa autorizada. Ver [procedimento](../operations/meta-standby.md).
