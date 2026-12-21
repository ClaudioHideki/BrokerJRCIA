# Motor e execução

O modelo de recepção em packages/contracts/src/idle-reception.ts compõe blocos nativos. São quatro esperas sucessivas de 300, 300, 300 e 60 segundos. MENU após normalização reinicia a coleta e SAIR conclui. Uma mensagem normal conclui o exemplo. O expediente é avaliado na abertura. O relógio controlável e os feriados são testados pelo simulador existente. O caso do worker usa a coleta sem a etapa de calendário para independer do relógio da máquina.

O piloto não instala interrupções universais nem precedência por canal. LigoRules mantém regras no navegador, destaca colisões e não escolhe entre Group e StartPoint homônimos. LigoConditions avalia comparações sem executar código, sem continuar automaticamente no escape e sem registrar valores enviados ao backend. Nenhum dos dois painéis altera o grafo por conta própria.

Na continuação JRC-199, LigoConditions ganhou adaptação explícita de uma comparação binária. O teste ligo-session.test.ts percorre os dois destinos no simulador do motor para igualdade e diferença. A validação usa massas sintéticas, com um bloco final nativo. Conferir [regras](backend/REGRAS_NEGOCIO.md) antes de aplicar.
