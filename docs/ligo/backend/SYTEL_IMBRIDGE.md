# Canal oficial e transbordo ao Omnichannel

## Evidência em 14/12/2026

Consulta pela interface autenticada, sem gravar configurações, consultar filas reais ou acionar webhooks. Os endereços e dados de contatos ficam fora deste repositório.

| Origem | WhatsApp | WebChat | Atendimento humano | Encerramento configurado |
|---|---|---|---|---|
| HOYA LENS BRAZIL | Ligado | Desligado | Personalizado, cinco endereços IMBridge | Não visível no campo |
| Plano Hospital Samaritano | Ligado | Ligado | Personalizado, cinco endereços IMBridge | Não visível no campo |

Cada um dos cinco campos preenchidos tem valor diferente entre os dois bots. A tela não comprova disponibilidade, autenticação, fila efetiva, WABA, envio ou compatibilidade do binário. Não copiar valores entre empresas. As caixas Construtora, Agência e JRC Institucional pertencem ao Grupo JRC no ensaio local. HOYA e Samaritano ficam separados em cenários de teste. Confirmar os respectivos cadastros antes de qualquer migração.

## Caminho funcional

1. Entrada Meta com assinatura validada. Resolver organização e canal pela associação prévia do número e da WABA. Carregar somente o bot e a versão daquela caixa. Para WebChat, preservar a sessão própria do canal.
2. O nó de atendimento humano resolve um único perfil por organização e caixa. A fila e o perfil vêm de configuração interna. A UI não fornece uma URL arbitrária ao transporte. Sem correspondência ou com ambiguidade, interromper.
3. A [API do cliente da Ligo](https://docs.bots.digitalcontact.cloud/#/endpoint-cliente) distingue consulta das filas por serviço (GET), disponibilidade por identificador da fila (GET), início com histórico (POST), mensagens (POST) e status (PUT). Há ainda encerramento por expiração (POST) cujo endereço não estava preenchido nas telas. Validar o comportamento dessa lacuna em laboratório.
4. O adaptador deve transformar os dados internos em contrato da instância. Associar conversa, bot, canal, contato, horário, histórico permitido e sessão. Manter a chave da fila e a chave da sessão no servidor. Confirmar separadamente recebimento técnico, criação da sessão, entrada na fila e aceite pelo agente. Um HTTP 200 isolado não comprova essas etapas.
5. O caminho de volta documentado em [API de atendimento](https://docs.bots.digitalcontact.cloud/#/endpoint-boteria) usa POST em /human/message, /human/status e /human/finalize. Precisamos confirmar se o IMBridge aceita base de retorno configurável ou se exige adaptação no plugin. Enquanto o retorno apontar à Ligo, mudar só a entrada pode deixar cliente e agente sem comunicação.
6. O Broker deve deduplicar por sessão e mensagem, enviar pelo canal de origem e devolver recibos. Em resultado incerto, reconciliar antes de repetir. Após finalização autenticada, retomar o bot uma única vez conforme a política do fluxo. Expiração da sessão do bot e janela de atendimento da Meta precisam de controles próprios.
7. [Transferência externa](https://docs.bots.digitalcontact.cloud/#/endpoint-transferencia-externa-cliente) e [retorno externo](https://docs.bots.digitalcontact.cloud/#/endpoint-transferencia-externa-ligobots) têm contratos próprios, inclusive eventos, tags e troca de integração. Não misturar com o bloco de atendimento humano observado.

## Evidência dos anexos

- Sytel_JRC_Inventario_Tecnico_2026-12-14.pdf, 5 páginas. As coletas históricas distinguem Workflow, Scripter, IMBridge, plugin de canal JRC.WhatsApp.dll e Gateway de campanhas. Em setembro a Agência tinha fila_agencia associada ao script Live Atendimento_Whats_Agencia_popup.3 e uma rota Virtual separada. Não reutilizar isso como mapeamento atual. Evidência de campanha ativa não valida o caminho receptivo. Arquivos de mesma versão tiveram conteúdo diferente.
- Nos três ZIPs de binários, inspeção estática. Sytel.IMBridge 11.1.1396.52820 (prefixo SHA-256 fa16d2fc9ff8), JRCCode7Plugin 1.0.0.0 (697c76eb419c) e símbolos (527c22102833). Metadados públicos incluem BoteriaController, CheckAgentFila, PostStart, PostMessage, PutMessageStatus e modelos de sessão, fila, histórico e finalização. Isso sustenta o mapeamento lógico. A identidade com JRC.WhatsApp.dll, as rotas HTTP, credenciais, instâncias em uso e versões instaladas permanecem não verificadas.
- O escopo SYTEL-8589 registra perda de comunicação bidirecional após retorno. Repetir o teste com duas sessões concorrentes, interrupção, reconexão e textos distintos em cada ponta. Verificar a tela do operador e o dispositivo do cliente.
- Documentacao_API_Sytel.zip contém sete PDFs, 104 páginas, catálogo público 10.6 e índice de cobertura. O índice avulso traz o mesmo texto. O volume 07 distingue HttpSDMPBridge e ScripterBridge. Falta o contrato específico da instalação 11.1 do IMBridge.

## Implementação e aceite

omnichannel.ts e handoff-rehearsal.ts ensaiam as cinco operações por transporte injetado, apenas texto. O perfil identifica o destino, o transporte de teste normaliza a confirmação. O estado em memória não suporta reinício. Sem HTTP externo, instalação, credenciais, alteração no servidor ou troca do roteamento atual. O retorno ainda precisa de autenticação, sessão durável, fila de saída, reconciliação, expiração, tratamento de mídia e validação com a instância real. Preservar box-routing-service e JRConversa.

Antes da migração, para cada empresa, levantar exportação autorizada e versão publicada, entradas, subfluxos, variáveis, horários, mensagens, templates, integrações, mídias e exceções. Confirmar número, WABA, autorização Meta, assinatura e subscrição, formulário publicado, janela, destino, retorno e política de encerramento. Reproduzir os casos de sucesso, indisponibilidade, erros, duplicidade, timeout e retomada em ambiente isolado. Verificar evidência por conversa desde a entrada até a resposta no aparelho, incluindo fila interna, Screen Pop e agente. WebChat do Samaritano fica adiado por decisão de escopo. Preservar histórico e canal antigo até a validação e definir reversão sem envio duplo. Evolution fica depois desse aceite.
