# Entrega e recuperação

| Etapa | Regra da candidata | Comprovação ou limite |
|---|---|---|
| Entrada Evolution | Resolver empresa e canal, autenticar, verificar vínculo, validar projeção e hash, persistir antes do ACK | Teste de admissão concorrente com Fastify e PostgreSQL |
| Estado da conexão | Rejeitar relógio anterior ou repetido. Gravar transição aceita na mesma transação | [Diagnóstico QR](07-EVOLUTION.md) |
| Espelhamento | Conferir trabalho vencido após recuperar leases. Ordem de bloqueio, prioridade e consulta final são preservadas | [Experimentos](05-POSTGRESQL.md) |
| Reserva e inspeção de recibo | Espera máxima de trava de 1 s e 5 s por instrução na reserva. Adiar a disputa após rollback confirmado | Contenção com dois workers e um único envio simulado |
| Confirmação | Reconciliar pelo recibo exato da mesma organização, caixa, contato e conversa | Queda sintética após POST não causa reenvio cego |
| Resposta pública humana | Exigir autenticidade, conteúdo e origem canônica antes de admitir a saída. Nota privada continua excluída | Suite chatwoot-human-intents com provedor simulado |
| Saída WhatsApp | Diferenciar intenção, aceite HTTP, recibo físico e leitura | Dois processos disputando uma saída. Um único POST ao simulador e UNKNOWN preservado na falha antes da confirmação |
| Grupos e histórico | Preservar escopo e pausas por organização. Respeitar a espera do catálogo após falha | Testes de central e de catálogo. Atraso sob tráfego misto ainda requer teste |
| Flow | Motor, agendador e worker de efeitos separados. Rascunhos não disparam efeitos externos | [Jornadas de referência](../ligo/07-JORNADAS.md) |

O ciclo normal contínuo de espelhamento tenta até quatro trabalhos e verifica o prazo de cinco segundos entre operações. No modo individual o cursor alterna destinos. A fila de solicitações ao provedor, os trabalhos de status e as reconciliações possuem semânticas distintas. Não tratar a duração de uma tentativa como garantia de entrega.

## Operação e observação

- Confirmar idade do trabalho mais antigo elegível, tempo de planejamento e execução, bloqueios, pressão do pool, quantidade de UNKNOWN e latência da admissão por empresa. Usar identificadores internos e não registrar corpos.
- Correlacionar emissão de origem, admissão, reserva, tentativa e recibo com os identificadores da mesma operação. Em suspeita de queda após envio, conferir a prova nativa. Não repetir um POST de resultado incerto.
- O teste existente de 12 trabalhos por configuração mediu p95 de 9.282,4 ms até a tentativa na linha comum e 9.038,7 ms com linha dedicada na bateria final de espelhamento. Na bateria anterior, 8.826,1 e 7.781,1 ms. Há variação entre rodadas e disputa de recursos. A melhora de uma consulta não comprova melhora global da fila.
- A topologia por serviço em produção, réplicas, limites efetivos, uso de Redis e pool por processo precisam de um novo recorte operacional autorizado. Não dimensionar concorrência pelos limites do YAML.

## Entrega futura

Para uma futura candidata de LAB, usar CI no SHA final, confirmar artefatos assinados, validar a [origem do banco](../adr/0011-consolidacao-r05-e-qr.md), comparar flags e Compose e testar os dois sentidos com uma caixa dedicada. Interromper a promoção se houver falha de isolamento, duplicata, recibo incorreto ou regressão de fila. Manter a referência de imagens anterior por serviço para reversão apenas após comprovar compatibilidade do esquema. Não desfazer DDL nem reprocessar o histórico. Ver [operação Dokploy](../operations/dokploy-saas.md) e [observabilidade](../operations/observability-alerts.md).
