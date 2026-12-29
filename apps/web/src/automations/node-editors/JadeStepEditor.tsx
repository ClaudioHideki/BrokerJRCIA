import {JadeStepSchema,type FlowNode} from '@jrc/contracts';

const guides={
  ISSUE:['Identificar empresa pelo CNPJ','Envie o link temporário por escrito. O cliente informa o CNPJ no formulário seguro. O telefone é opcional e serve apenas para reconhecer o contato.'],
  WAIT:['Aguardar validação','O Flow aguarda a consulta ao cadastro. Se faltar autorização para consultar dados privados ou executar uma operação, encaminhe ao time do setor.'],
  CHECK_TICKET:['Consultar chamados','O KSYS verifica se já existe um chamado para o pedido. Prossiga com a abertura somente após descartar duplicidade.'],
  CHECK_BILLING:['Consultar cobranças','O Bem-te-vi confere as cobranças do titular verificado. Encaminhe divergências ao Financeiro.'],
  CREATE_TICKET:['Abrir chamado','Exige cadastro validado, consulta prévia e confirmação do cliente. Use o protocolo devolvido pelo KSYS.'],
  SECOND_COPY:['Emitir segunda via','Exige cadastro validado, cobrança identificada e confirmação do cliente. Entregue o comprovante por escrito.'],
} as const;

type Props={node:FlowNode;editable:boolean;onChange:(value:Record<string,unknown>)=>void};

/** Package operations are immutable. Editing a lookup must never turn it into a write. */
export function JadeStepEditor({node,editable,onChange}:Props){
  const data=node.data;
  const selected=JadeStepSchema.safeParse({...data,target:'resultado'});
  if(node.type!=='http'||!selected.success||typeof data.target!=='string')
    return <p role="alert">Etapa da Jade incompatível. Restaure o bloco do pacote original.</p>;
  const {operation}=selected.data;
  const [title,hint]=guides[operation];
  const valid=JadeStepSchema.safeParse(data).success;
  return <fieldset disabled={!editable}>
    <legend>Jade · {title}</legend>
    <p>{hint}</p>
    <label>Guardar resultado em<input disabled={!editable} value={data.target} maxLength={100}
      aria-invalid={!valid} autoComplete="off" spellCheck={false}
      onChange={event=>onChange({jadeConfigVersion:1,operation,target:event.target.value})}/></label>
    {!valid&&<p role="alert">Escolha uma variável válida e sem função reservada.</p>}
    <small>Se mudar a variável, atualize os blocos que leem o resultado.</small>
  </fieldset>;
}
