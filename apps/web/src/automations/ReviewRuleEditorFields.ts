import type {ReviewProgram} from '@jrc/contracts';

// Tuple positions follow the declarative interpreter. No user expression is executed.
export type Operation=ReturnType<typeof ReviewProgram.parse>['steps'][number][0];
export type Queue=[string,string][];
export type Step=[Operation,...(string|Queue)[]];
export type Field={
 label:string;
 kind:'read'|'write'|'key'|'text'|'model'|'list'|'queues';
 options?:Record<string,string>;
};
const read=(label='Variável de origem'):Field=>({kind:'read',label});
const out=(label='Salvar em'):Field=>({kind:'write',label});
const key=(label:string):Field=>({kind:'key',label});
const value=(label:string):Field=>({kind:'text',label});
const list=(label:string,options:Record<string,string>):Field=>({label,kind:'list',options});
type Definition={name:string;fields:Field[];help?:string};
function operation(name:string,fields:Field[],help?:string):Definition {
 return help?{name,fields,help}:{name,fields};
}
const transform=(label:string)=>operation(label,[out(),read()]);
export const billingHelp:Record<string,string>={
 customer:'Lê dados_clientes ou api_response_raw e grava os dados do cliente de exemplo em variáveis como cod_cliente e nome_cliente.',
 list:'Lê cod_cliente, api_planos_raw e api_cobrancas_raw. Grava cobrancas_planos, opcoes_cobrancas e os totais da consulta fictícia.',
 choose:'Lê cobranca_escolhida e opcoes_cobrancas. Grava id_cobranca e cobranca_escolha_valida.',
 bill:'Lê api_segunda_via_raw e grava segunda_via_disponivel e mensagem_segunda_via. O teste não emite cobrança.'
};
export const operations:Record<Operation,Definition>={
 set:operation('Atribuir valor',[out(),value('Valor')],'Deixe o valor vazio para limpar a variável.'),
 copy:transform('Copiar variável'),
 render:operation('Compor mensagem',[{kind:'model',label:'Texto'}],'Use de 1 a 24 referências com chaves simples, como {pedido}.'),
 clean:transform('Aparar espaços'),
 lines:transform('Converter quebras de linha'),
 summary:transform('Formatar resumo'),
 encode:transform('Codificar para URL'),
 decode:transform('Decodificar valor'),
 cpf:transform('Formatar documento fictício'),
 phone:operation('Validar telefone de exemplo',[out('Telefone'),out('Resultado da validação')]),
 hours:operation('Verificar expediente',[out(),value('Valor dentro do horário'),value('Valor fora do horário')]),
 id:operation('Gerar identificador',[out(),key('Prefixo')]),
 protocol:operation('Gerar protocolo',[out(),key('Prefixo')]),
 start:operation('Iniciar sessão',[out('Identificador da conversa'),out('Identificador de início'),key('Prefixo')]),
 resume:operation('Retomar sessão',[out('Variável da sessão'),read('Estado da sessão'),key('Prefixo')]),
 suffix:operation('Acrescentar sufixo',[out(),read('Variável da sessão'),value('Sufixo'),key('Prefixo sem sessão')]),
 event:operation('Identificar tipo de evento',[out(),read('Mensagem de entrada')]),
 turn:operation('Preparar turno',[out('Evento de saída'),out('Mensagem de saída'),read('Estado atual'),read('Mensagem recebida'),value('Estado de continuação')]),
 continue:operation('Validar continuação',[read('Contexto da sessão'),out('Identificador da conversa'),out('Contexto validado'),value('Esquema esperado'),key('Origem esperada'),key('Destino esperado')]),
 campaign:operation('Classificar campanha',[
  out('Destino escolhido'),out('Texto codificado'),read('Texto recebido'),read('Mensagem inicial'),read('Agente anterior'),read('Estado do atendimento'),
  read('Evento'),out('Variável de origem a limpar'),key('Origem da campanha'),key('Agente padrão'),key('Agente da campanha'),value('Nome da campanha')
 ]),
 callback:operation('Validar pedido de retorno',[
  out('Variável da ação'),read('Dados codificados'),read('Identificador da conversa'),out('Nome validado'),out('Telefone validado'),key('Agente esperado'),
  key('Campanha esperada'),key('Ação ao pedir nome'),key('Ação ao pedir telefone'),key('Ação ao confirmar')
 ]),
 queue:operation('Selecionar fila',[out('Variável da fila'),read('Área solicitada'),{kind:'queues',label:'Filas disponíveis'}],'As áreas são comparadas em letras maiúsculas. A seleção não transfere o atendimento.'),
 body:operation('Preparar corpo de dados',[out(),read('Destino'),read('Dados de entrada'),list('Formato',{json:'Objeto JSON',string:'Texto'})]),
 emit:operation('Exibir resposta condicional',[read('Mensagem codificada'),read('Ação'),value('Ação que omite a mensagem')]),
 emitOpen:operation('Exibir em horário de atendimento',[read('Mensagem codificada')]),
 split:operation('Separar última pergunta',[out('Variável da pergunta'),read('Mensagem codificada'),value('Pergunta alternativa')]),
 orders:operation('Interpretar pedidos',[read('Status HTTP'),read('Opção de consulta'),read('Resposta de exemplo'),read('Ordem de serviço'),read('Erro da consulta'),out('Estado da busca'),out('Quantidade'),out('Mensagem de resultado')]),
 billing:operation('Interpretar cobrança de exemplo',[list('Operação financeira',{customer:'Identificar cliente',list:'Listar cobranças',choose:'Validar escolha',bill:'Conferir segunda via'})]),
};

export function newStep(op:Operation):Step {
 const args=operations[op].fields.map((f):string|Queue=>{
  if(f.kind==='list')return Object.keys(f.options!)[0]!;
  if(f.kind==='queues')return [['','']];
  return '';
 });
 return [op,...args];
}

export const validName=(v:string)=>/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(v)&&
 !/^(?:constructor|prototype)$|password|senha|secret|authorization|token|api_?key/i.test(v);
export const literalAllowed=(s:string)=>!/(?:\$\$|https?:|@|[\u0000-\u0008])/iu.test(s);

export function stepError(steps:Step[]) {
 const assigned=new Set<string>();
 for(const [index,[op,...args]] of steps.entries()) {
  const fields=operations[op].fields,where='Etapa '+(index+1)+' · ';
  for(const [pos,field] of fields.entries()){
   const v=args[pos]!;
   if(typeof v==='string'){
    if(field.kind==='key'||field.kind==='read'||field.kind==='write'){
     if(!validName(v))return where+field.label+' precisa de um nome válido. Comece com letra e use letras, números ou sublinhados.';
     if(field.kind==='write'){
      if(assigned.has(v))return where+'Cada variável de saída só pode receber um valor neste bloco.';
      assigned.add(v);
     }
    }
    if((field.kind==='text'||field.kind==='model')&&!literalAllowed(v))return where+'Use dados fictícios sem links, endereços de e-mail ou marcadores duplicados.';
    if(field.kind==='model'){
     const slots=v.match(/\{\w+\}|[{}]/g)??[];
     if(!slots.length||slots.length>24||slots.some(s=>!validName(s.slice(1,-1))))return where+'Confira as variáveis entre chaves simples, como {pedido}.';
    }
    if(op==='campaign'&&field.kind==='text'&&!v.trim())return where+'Informe o nome da campanha.';
   }else{
    if(v.some(([area,queue])=>!validName(area)||!validName(queue)))return where+'Informe nomes válidos para cada área e fila.';
    if(new Set(v.map(([area])=>area)).size!==v.length)return where+'Use uma única fila para cada área.';
   }
  }
 }
 return undefined;
}
