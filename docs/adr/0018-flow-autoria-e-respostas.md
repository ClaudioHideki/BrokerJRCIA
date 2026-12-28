# 0018 · Controle de autoria e respostas do Flow

Proposta implementada na candidata, em validação local.

## Contexto

O console precisa oferecer uma biblioteca de funções, com configurações por instância. Operadores de empresas diferentes podem usar a mesma central. Uma permissão de criação não pode implicar controle de caixas, credenciais ou recuperação manual de mensagens.

## Decisões

- Unir a revisão de recebimento assinado da central com a do editor configurável. Conservar as decisões anteriores de observação da Meta, reentrada e credencial por empresa.
- No console do Broker, proprietário e administrador concedem a cada operador acesso de consulta, edição com simulação ou edição com publicação. As concessões valem para os bots da empresa e são independentes da delegação por caixa do editor incorporado. Leitores continuam apenas com leitura. A consulta padrão preserva o comportamento anterior.
- Exigir papel ativo e autorização na transação de gravação, inclusive após verificações remotas de publicação. Proteger alterações simultâneas com revisão, registrar auditoria e retirar a autorização em mudanças de papel ou status do vínculo. Uma edição de rascunho não troca a versão publicada.
- Adotar a migração aditiva 0105. A regra de acesso do banco usa a empresa da transação. A aplicação não atualiza as colunas de identidade. A versão anterior ignora a tabela adicional. A reação a um recuo é desabilitar as concessões de operador e voltar a imagem depois de conferir a compatibilidade. Não apagar dados ou o histórico das migrações.
- O modo opcional de seleção de campos na consulta HTTPS aceita até 16 destinos exclusivos. A credencial e a origem HTTPS permanecem fixas. Uma resposta incompleta de escrita ou aceite assíncrono sem comprovante fica em revisão. O modo antigo continua disponível. A consulta selecionada não conserva os cabeçalhos ou o JSON completo no resultado retomado.
- O conhecimento individual acompanha o bloco de geração de texto e a versão publicada. A execução verifica empresa e bot, respeita orçamento e exige evidência no conteúdo aprovado. A resposta de contingência evita improvisar quando falta evidência. O texto de referência é disponibilizado ao modelo autorizado da empresa. Usar somente informações próprias para esse destino.
- A primeira mensagem de áudio depende de adesão no início do fluxo. A transcrição pronta da central é opcional. Gravações de voz exigem formato válido e alternativa por texto.
- Deixar o processamento de várias saídas desligado por padrão. O piloto é delimitado por empresa, com uma reserva por vez. Outra tentativa no mesmo ciclo exige confirmação da saída anterior. A janela de 900 ms limita o início de novo trabalho, sem interromper um envio em curso.
- O simulador da URA não disca. A existência de uma função no catálogo não substitui a verificação do provedor, permissões e recibos.

## Consequências

A ativação requer uma migração revisada, verificação de compatibilidade e aceite separado por canal. Não ativar em empresas de produção durante os testes. Registrar resultados e limites na [validação](../validation/flow-multiempresa-142.md).
