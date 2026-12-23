# Revisão dos blocos do Flow

Em 22/12/2026 foram conferidos seis fluxos principais, 40 subgrupos, 785 blocos e 749 ligações. A contagem abaixo acompanha só os 439 bloqueios originais.

| Tipo | Prévia existente | Simulador da branch | Em aberto |
| --- | ---: | ---: | ---: |
| Scripts | 148 | 44 | 4 |
| Textos | 0 | 39 | 14 |
| Redirecionamentos | 20 | 0 | 7 |
| Condições | 10 | 7 | 18 |
| Outros | 0 | 0 | 128 |
| Total | 178 | 90 | 171 |

O grupo nativo inclui oito scripts sem ação, preservados como continuação ou encerramento, e uma mensagem fixa. Dos 148, 145 foram reconhecidos pelo tradutor e três foram mapeados individualmente. Os 90 blocos adicionais conservam a trava de revisão no servidor. Assim, 261 dos 439 ainda param na prévia da versão instalada.

## Evidência

- Os dois lotes passaram por ensaio com reversão, gravação e releitura em seis transações por lote. O primeiro alterou 35 diagramas e o segundo alterou 21. Houve 39 diagramas distintos alterados. A releitura final encontrou os mesmos 46 conteúdos e revisões, sem versões publicadas nem vínculos.
- Foram conferidos 153 caminhos de menu em 48 menus, 40 subgrupos e 72 cenários novos de redirecionamento e condição. Casos sem saída confirmada param na prévia. Seis outros menus continuam incompletos.
- Os 115 testes em 15 arquivos incluem o tradutor, simulação agrupada, limites, adaptador de respostas e laboratório. A geração de declarações de contratos e a verificação de tipos dos arquivos alterados passaram. A suíte completa é verificada separadamente no CI.
- O [laboratório](n8n-flow-lab.md) retornou `VERIFIED` em dois lotes independentes. Cada chamada partiu da API no Zero com sete eventos de exemplo. Foram cinco decisões de resposta, uma confirmação e um cancelamento. O workflow permaneceu inativo. Nenhum workflow de atendimento, destinatário, agente ou fila de produção foi acionado.

## Limites para ativação

A prévia usa contexto sintético, nomes e horários explícitos. Conversas reutilizadas requerem validação da origem e do prazo. O protocolo por segundo pode se repetir. Ele não deve ser usado como chave de envio. A normalização de telefone omite a cópia de campos de depuração. A tradução financeira exige identificadores válidos, seleção inteira e JSON estruturado. Links e códigos de pagamento ficam fora da simulação. A consulta de pedidos limita a exibição aos primeiros 40 e não abre links. A equivalência de textos, formatos alternativos e regras de cada prestador ainda requer homologação.

Antes da ativação, conferir as condições divergentes, os campos de formulário, os perfis de consulta e as regras de consentimento. Validar chamadas de agentes em cópias isoladas com dependências externas substituídas. Exigir persistência da correlação e da posse por empresa e caixa. Concluir a transferência e o retorno do IMBridge em fila de homologação quando houver acesso ao ambiente. Manter as rotas reais bloqueadas até comprovar uma única resposta e recuperação de falhas.
