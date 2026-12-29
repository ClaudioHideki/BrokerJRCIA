import {isBusinessOpen} from './business-hours.js';

const schedule = {
  timezone:'America/Sao_Paulo',exceptions:[],
  weekly:[1,2,3,4,5].map(day=>({day,start:'09:00',end:day===5?'16:00':'17:00'})),
};

// Scope the legacy office-hours gates to this published BRANEF root.
// Child automations and unrelated schedules keep their own calendars.
const gates = new Set(['collect_schedule','affa6b4a-12dd-4e05-8843-f2fbe73af4a0',
  'e574f67f-6bf0-46c0-96e1-08aeef5c25c0','029d949f-5b0c-4c9e-8be2-f2e36955600c']);
export function selfServiceGate(automationId:string,nodeId:string):boolean{
  return automationId==='8e6c59d4-7aee-47dc-9873-ad8ad59ba242' && gates.has(nodeId);
}

const forms=new Map<string,number>([
  ['sivisa_plus/alagoinhas',17],['sivisa_plus/itabuna',5],['sivisa_plus/maringa',18],
  ['sisvisa/bahia',15],['sisvisa/avisa',4],['sisvisa/serr',21],['sisvisa/sgf',20],['sisvisa/sisgtes',16],
  ['pgcp/sesab',2],['pgcp/saeb',14],['pgcp/sedur',11],
]);
export const queueText='Recebemos seus dados. Vamos encaminhar você para a fila de atendimento. Aguarde a resposta de um atendente por aqui.';
export function humanNotice(input:Record<string,unknown>,now:Date):string{
  if(isBusinessOpen(schedule,now))return queueText;
  const id=typeof input.system==='string'&&typeof input.location==='string'
    ?forms.get(input.system+'/'+input.location):undefined;
  const link=id?'\n\nSe preferir, abra um chamado pelo portal do serviço escolhido.\nhttps://atendimento.branef.com.br/plugins/formcreator/front/formdisplay.php?id='+id:'';
  return 'Recebemos sua solicitação! 😊\n\nNossa equipe atende de segunda a quinta, das 09h às 17h, e sexta, das 09h às 16h (horário de Brasília), exceto feriados. Agora estamos fora desse horário.\n\nVamos deixar sua solicitação na fila de atendimento para o próximo expediente. Não precisa enviar outra mensagem.'+link;
}
