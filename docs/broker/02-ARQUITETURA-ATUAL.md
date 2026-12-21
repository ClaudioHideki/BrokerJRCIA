# Caminhos do Broker compartilhado

```mermaid
flowchart LR
  E[Evolution · QR] -->|evento autenticado| I[Fastify · empresa e canal]
  M[Meta oficial] -->|webhook assinado| I
  J[JRConversa] -->|resposta pública autenticada| I
  I --> T[(PostgreSQL · RLS)]
  T -->|commit| A[Resposta ao webhook]
  T -->|trabalho durável| W[Worker de mensagens]
  W -->|reserva e prova de recibo| J
  W -->|saída conforme canal| E
  W -.->|exige homologação por número| M
  U[Editor React JRC] -->|rascunho e revisão| F[API de automação]
  F --> T
  T --> X[Execução de versão publicada]
  X --> O[Worker de efeitos]
  X --> H[Agendador de prazos]
  H --> T
  O --> T
  F --> P[Playground isolado]
  R[(Redis)] --- W
```

## Fronteiras

O diagrama representa o desenho lógico. Uma seta não atesta a habilitação de uma integração em determinada empresa. O Broker conserva autenticação, canal, vínculos, regras de isolamento e fila. Redis não substitui a prova de persistência. Ver [arquitetura original](../architecture/system-overview.md) e [contratos](../ligo/backend/CONTRATOS.md).

No ingresso QR, o estado de conexão tem um relógio por vínculo. O novo evento de auditoria usa a mesma transação. A reserva de um espelhamento precede o efeito remoto. O recibo idempotente, o escopo de caixa e conversa e a validade do lease protegem a finalização. Uma operação com resultado incerto não equivale a falha comprovada. A fila de resposta do JRConversa e o recibo de saída do provedor são evidências diferentes.

Na importação, o navegador lê o mapa, mantém os IDs dentro do diagrama e só inclui textos quando marcados. O operador pode escolher as ligações de menu, voltar para revisão, criar o rascunho e reencontrar os destinos no editor. O servidor valida o grafo e a revisão da organização. O ensaio no Playground não publica uma versão. Para executar de verdade ainda é preciso validar transportes, regras externas e atendimento humano.

## Próximas dependências

Manter um responsável pelo transporte de cada número. Validar separadamente a assinatura de entrada, a associação à empresa e caixa, as respostas do WhatsApp Flow, a expiração, o identificador de saída e o recebimento pelo agente. Sytel e voz permanecem posteriores. Não associar serviços externos às caixas sintéticas.
