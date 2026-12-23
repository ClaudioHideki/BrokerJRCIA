# ADR 0016 · Regras de migração no simulador do Flow

**Proposta de 22/12/2026**

## Contexto

Um script de origem pode calcular variáveis, formatar uma mensagem ou preparar ações em outros serviços. Rodar código importado exporia o ambiente de atendimento a efeitos difíceis de conferir. Além disso, o nome de um bloco pode se repetir ou divergir das ligações do diagrama.

## Decisão

O conversor estático reconhece um conjunto fechado de sequências completas. A saída nativa passa pelo contrato do Flow. Programas mais complexos recebem etapas declarativas revisadas em `reviewProgram`. Condições ordenadas usam `reviewBranches`. Ambos conservam `trial.op = blocked` no rascunho e permanecem restritos à prévia de grupo. A leitura em versões anteriores para nesse ponto. O leitor novo recusa formatos mistos.

Cada etapa lê o estado anterior. Os valores entram em conjunto depois da validação. A simulação usa relógio e identidade fictícios. As consultas trabalham apenas com respostas de exemplo. Uma saída de simulação não comprova autorização de envio, posse da conversa ou deduplicação persistente.

## Consequências

Dados de origem e os parâmetros privados de migração ficam fora do repositório. A revisão deve ser repetida se mudar o mapa. Destinos ambíguos, trocas de empresa, integrações externas e respostas não interpretadas permanecem bloqueados. O motor de atendimento e os vínculos de canal ficam inalterados. Ver [evidências e limites](../operations/flow-regras-isoladas.md).
