# 0026 · Imagem dos workers e gravações de disponibilidade

30/12/2026 · Decisão técnica para homologação

## Contexto

Os quatro processos principais gravavam um sinal em cada visita a uma empresa. Cada sinal abria uma transação e atualizava uma coluna indexada, inclusive sem mudança de estado. As leituras do Flow consideram o sinal válido por 45 segundos. A observação de CPU sozinha não atribui o custo a essa consulta.

O Compose de referência omitia o espelho individual e o inventário de conexões não representava os dois espelhos. A versão em uso pelo executor isolado ainda podia encerrar durante uma solicitação.

## Decisão

- Usar uma referência imutável para a API e os dez processos do backend. Manter web, banco, Redis e motor em imagens próprias. Onde existir a configuração legada de workers, conferir a referência efetiva antes de implantar. Não ativar espelhos em empresas sem destinos conferidos.
- Reduzir a frequência das transações de sinal de estado estável para no máximo uma a cada cinco segundos por instância e empresa. O controle é local, limitado a 4.096 empresas, com relógio monotônico. Primeiro sinal, mudança de estado e nova tentativa após falha de gravação são imediatos. O cache só é preenchido após a transação retornar. Uma entrada removida por limite de memória volta a gravar na visita seguinte.
- Manter a busca por tarefas, a reserva transacional, a janela de disponibilidade, a ordem, os recibos e a proteção de resultados incertos. Os espelhos continuam com destinos separados do atendimento geral, podendo disputar uma tarefa comum por meio das reservas existentes.
- O executor deixa de admitir novos trabalhos quando recebe o sinal de saída. Mantém as requisições aceitas até a conclusão, com prazo para fechar conexões residuais. A primeira troca de um executor antigo exige drenar seu tráfego antes da retirada.

## Validação e retorno

O teste de sinal percorre três organizações e quatro componentes em 60 ciclos simulados. Espera 720 visitas e 144 gravações. Conferir também erro de commit, retorno ao estado anterior, isolamento e reinício. A redução de gravações não é uma estimativa de CPU. Comparar a idade dos sinais e das filas por empresa. Verificar a continuidade dos recibos e a ausência de novos resultados incertos.

Os testes de Compose conferem modos de seleção de alvos e perfis. O ensaio de capacidade inclui os dois espelhos e as sobreposições temporárias em uma troca. A execução isolada usa dublês nos testes de encerramento.

Para publicar, validar a imagem e a prévia de cada serviço. Confirmar a saúde antes de prosseguir. Em falha, interromper a sequência, voltar apenas o serviço afetado para sua referência e configuração conferidas anteriormente e revalidar a fila. Sem alteração de esquema, repetição automática de entregas ou limpeza de dados. A implantação e as medições reais têm registro separado.
