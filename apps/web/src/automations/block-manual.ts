import type {LibraryBlock} from './block-library.js';
import {getDraftDefinition} from './block-draft.js';

type Guide = {steps:string[]; example?:string; verify:string};
const http:Guide={
 steps:[
 'Escolha uma credencial da empresa e um endereço HTTPS permitido por ela. Guarde a autenticação no cadastro da credencial. Deixe senhas e tokens fora do mapa.',
 'Use GET para consultar sem corpo. Para enviar um objeto JSON, selecione POST, PUT ou PATCH. A gravação tem uma tentativa. Configure os parâmetros e o tempo limite de acordo com o contrato do serviço.',
 'Em Corpo JSON, escreva o objeto ou insira uma referência usando Variável do corpo. O nome pedido vira {{pedido}}. Sozinha, a referência mantém o tipo do valor. Dentro de uma frase vira texto.',
 'Abra Testar corpo JSON, forneça valores fictícios e use Visualizar payload. A prévia não faz requisições. O corpo aceita até 32 KiB. Escolha a parte da resposta a guardar e dê um nome à variável de destino.',
 'Ligue o caminho de sucesso e trate as falhas nas saídas disponíveis. Teste no simulador com um retorno fictício antes de usar o serviço da empresa.'
 ],example:'{\n  "id": "{{pedido}}",\n  "descricao": "Pedido {{pedido}}"\n}',
 verify:'Use {"pedido":42} como valores fictícios. O campo id deve ser o número 42 e a descrição deve exibir Pedido 42. Confira separadamente as permissões, o formato da resposta e o serviço de destino.'
};
const script:Guide={
 steps:[
 'Capture um valor antes deste bloco. Por exemplo, no Texto marque Salvar resposta e informe nome como variável.',
 'Abra Editar script, preencha Salvar resultado em com saudacao e escolha Compor texto com variáveis. Em Modelo de texto, escreva Olá, {{nome}}! ou use Adicionar variáveis.',
 'Use Valor fixo para gravar um valor, Traduzir opção para associar uma escolha à lista de alternativas ou Montar contexto para reunir os dados do atendimento. Preencha os campos exibidos na operação escolhida.',
 'Em Editar JSON você pode configurar a regra diretamente. O motor aceita as operações do editor e rejeita código JavaScript livre. Confira os valores fictícios dos campos de teste.',
 'Use Aplicar ao bloco, conecte um Texto com {{saudacao}} e salve o mapa. A edição da regra e o salvamento do rascunho são etapas separadas.'
 ],example:'{\n  "op": "template",\n  "variable": "saudacao",\n  "template": "Olá, {{nome}}!",\n  "transform": "none"\n}',
 verify:'Informe Ana em Teste · nome e confira Olá, Ana! no resultado. Os valores do teste ficam fora do mapa.'
};
function guide(verify:string,...steps:string[]):Guide{return {steps,verify}}
const guides:Record<string,Guide>={
 'JRC-001':guide('Envie Oi e confira a mensagem. Se pediu uma resposta, envie um valor e confira a variável no bloco seguinte.',
 'Escreva a mensagem. Para mostrar um dado salvo use {{nome}}. Sem captura, a conversa segue diretamente.',
 'Ative Salvar resposta para fazer uma pergunta. Defina a variável sem chaves e escolha Validar resposta por tipo se precisar de formato específico.',
 'Para uma resposta inválida, ajuste o aviso e as tentativas. Ligue Sem tentativas ou crie uma mensagem de escape. Se ativar o temporizador, configure o destino quando vencer.'),
 'JRC-002':guide('Simule um número aceito, outro ausente e o fim das tentativas. Teste o caminho de tempo limite avançando o relógio.',
 'Defina o enunciado e a variável. Configure de 2 a 30 opções no editor atual. Use Inserir abaixo para colocar uma nova alternativa entre as existentes.',
 'Conecte cada número a um destino. A ordem visual pode mudar sem trocar a ligação do número.',
 'Para personalizar o erro, ative Limitar respostas inválidas. Defina o aviso, as tentativas e se quer guardar o número ou o texto da escolha. Conecte Sem tentativas.',
 'Ative Ligar temporizador apenas se precisar de prazo. Escolha de 0,5 a 360 minutos e um destino ou encerramento. Uma resposta inválida não reinicia o prazo.'),
 'JRC-004':guide('Teste a última pergunta, um erro seguido de correção e o fim das tentativas. Confira se todas as variáveis chegam ao próximo passo.',
 'Configure a primeira pergunta com variável própria. Use Adicionar pergunta para compor até 15 no formulário.',
 'Valide quando necessário. Para datas brasileiras, use DD/MM/AAAA. Para manter zeros no início, selecione o inteiro sem sinal.',
 'Conecte a saída após a última resposta. As tentativas e o prazo pertencem a cada pergunta.'),
 'JRC-007':guide('Simule a entrada e avance o tempo até o vencimento. A saída de continuidade deve ocorrer uma única vez.',
 'Defina o tempo em segundos e ligue a próxima etapa.',
 'As mensagens inicial, durante a espera e final são opcionais. Uma mensagem aceita durante a pausa mantém o relógio original.'),
 'JRC-010':guide('Use a mídia fictícia no simulador e confira uma tentativa com formato incorreto.',
 'Escolha imagem ou documento e defina a variável. O resultado identifica a mídia na conversa, sem download ou cópia para outro serviço.',
 'Defina o limite de tentativas e ligue sucesso e erro.'),
 'JRC-024':guide('Confira o retorno fictício da tela e a saída escolhida. Publicação depende da homologação da Meta.',
 'Escolha a configuração de Flow da caixa autorizada e informe a tela inicial conforme a configuração disponível.',
 'Use o Playground para simular a resposta. Prévia não envia um WhatsApp.'),
 'JRC-027':http,'JRC-028':http,'JRC-029':script,
 'JRC-031':guide('Siga o caminho no simulador e confira o próximo bloco. Desvios que criam ciclos imediatos impedem a validação.',
 'Em Bloco de destino, selecione o nome do próximo passo. A ligação fica salva sem desenhar uma seta de saída.',
 'Use um nome claro e único para localizar o destino.'),
 'JRC-034':guide('Teste um valor correspondente e um diferente. Para uma comparação numérica, teste também a igualdade no limite.',
 'Em Campo, indique a variável sem chaves ou a mensagem. Selecione uma comparação e o valor. Para listas, separe itens por vírgulas.',
 'Ligue Sim e Não. Adicionar regra avalia outra condição quando esta falha e mantém o destino alternativo na última saída negativa.'),
 'JRC-035':guide('Simule o mapa e confira que o texto interno não aparece na conversa.',
 'Escreva uma observação e escolha a cor. Use Editar texto para ampliar a edição.',
 'Selecione Referência visual para associar o lembrete ao mapa. A linha de referência não conduz a conversa.'),
 'native-rating':guide('Teste as notas 1 e 5 e uma entrada inválida.','Configure o texto da avaliação, a variável e os cinco destinos. Este menu grava uma nota simples na conversa.'),
 'native-variable':guide('No próximo Texto, exiba {{nome}} e confira o conteúdo.',
 'Em Variável, informe nome sem chaves. Em Valor, defina o dado a guardar. Para montar uma frase ou transformar o texto abra Editar script.'),
 start:guide('Confira o primeiro destino no simulador.','Existe um Início por mapa. Conecte o primeiro passo e revise a regra de entrada antes de testar.'),
 end:guide('Confirme o término da simulação.','Ligue a saída do passo anterior a este encerramento. Ele não envia uma despedida. Para isso, adicione um Texto antes dele.'),
 media:guide('Confira a seleção e a saída de falha. A entrega depende da caixa e do formato suportado pelo canal.',
 'Escolha a caixa e a mídia autorizada para a empresa. Confira o formato do arquivo e a legenda quando disponível. Configure os próximos passos.'),
 handoff:guide('O simulador confere a solicitação. Na homologação verifique o recebimento na fila e o retorno do agente.',
 'Selecione uma caixa e um destino humano permitido. Antes de vincular outra caixa, confirme se ela possui o mesmo destino.'),
 subflow:guide('Confira o retorno ao diagrama de origem e teste o tempo limite.',
 'Escolha o subfluxo da própria empresa e a versão publicada. Defina o prazo, os destinos de retorno e falha.'),
 switch:guide('Teste um caso válido e um valor fora da lista.', 'Informe a variável e um valor por alternativa. Conecte cada saída e o caminho padrão.'),
 schedule:guide('Simule horários antes, dentro e depois do expediente.', 'Informe o fuso e os períodos de atendimento. Ligue os caminhos de aberto e fechado.'),
 'directory-menu':guide('Teste atendente válido, retorno e esgotamento das tentativas.', 'Selecione a rota de atendimento da caixa. Configure a pergunta, as alternativas e os destinos disponíveis.'),
 'json-parse':guide('Teste um objeto válido e um texto incompleto.', 'Informe a origem com o texto JSON e a variável que receberá o valor convertido. Configure o tratamento de falha.'),
 'json-stringify':guide('Confira aspas e acentos no resultado.', 'Indique o dado a serializar e onde guardar o texto JSON.'),
};
const transforms:Record<string,string>={
 'data-set':'Defina o valor e o nome do destino.',
 'data-rename':'Escolha o campo de origem e o novo nome.',
 'data-pick':'Informe o objeto e os campos a manter.',
 'data-merge':'Selecione os objetos e confira campos que tenham o mesmo nome.',
 'data-map':'Indique a lista e o campo a extrair de cada item.',
 'data-filter':'Indique a lista e a condição para manter cada item.',
 expression:'Escolha uma operação aceita pelo editor e indique os valores de entrada.'
};
export function blockGuide(row:LibraryBlock):Guide{
 const type=row.type;
 if(row.draft){
  if(row.id==='native-review-program')return guide('Use dados fictícios para conferir o resultado no simulador.',
   'Adicione uma etapa e escolha sua operação. Informe as variáveis de entrada e os nomes de saída.',
   'Revise a ordem das etapas. Aplique ao bloco e ligue a próxima saída.');
  if(row.id==='native-review-branches')return guide('Teste cada caso com um exemplo e confira a saída padrão quando nenhum caso se aplicar.',
   'Escolha as variáveis e os valores de comparação. Organize as condições por prioridade.',
   'Aplique a regra e direcione as saídas no mapa.');
  const spec=getDraftDefinition(row.id);
  return guide('Salve o rascunho, reabra o bloco e confira os campos e os destinos. Este bloco impede a publicação e não aciona serviços externos.',
   spec?'Escolha '+row.name+' e preencha os campos de acordo com o atendimento. Confira '+spec.fields.map(f=>f.label.toLowerCase()).join(', ')+'.':
    'Selecione o bloco na guia URA e descreva a etapa da chamada. O projeto não faz ligações.',
   'Use nomes sem chaves ao criar variáveis. Nos textos, use {{nome}} para referenciar dados de uma etapa anterior. Mantenha as credenciais fora do mapa.',
   ...(spec?.groups.map(g=>'Na seção “'+g.label+'”, use Adicionar '+g.singular+' para configurar cada item.')??[]),
   'Direcione as saídas para os blocos seguintes. Confira as conexões de cada cópia após duplicar.');
 }
 if(!type)return guide('O simulador não executa este item.',
   row.hint, 'Esta referência não adiciona nós ao mapa. Em Chatbot, marque Só disponíveis para filtrar os blocos que podem ser inseridos.');
 const explicit=guides[row.id]??guides[type];
 if(explicit)return explicit;
 if(type.startsWith('ai-'))return guide('Use uma resposta simulada para conferir o destino. O acesso ao modelo depende da credencial da empresa.',
  row.hint,'Selecione a credencial e o modelo, dê uma instrução e configure o dado de saída. Ligue os caminhos de sucesso e falha.');
 if(transforms[type])return guide('Confira o resultado com uma entrada normal, outra vazia e uma de tipo diferente.',transforms[type]!, 'Defina a saída, conecte o próximo passo e use a variável de destino nos blocos seguintes.');
 return guide('Simule sucesso e falha. Confira depois o efeito na conversa de homologação da própria empresa.',row.hint,
  'Selecione a caixa, o recurso ou o destino autorizado que aparece no formulário. Configure os campos da operação e conecte as saídas disponíveis.');
}
