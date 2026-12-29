import type {ConnectorPlan} from './connector-contract.js';

// These are local examples of a Broker adapter response. They describe no
// vendor endpoint, account, privilege or credential. Filters cannot grant access.
type Parameter=readonly [key:string,label:string];
type Rule={
  shape:'list'|'ticket'|'unique'|'receipt';parameter:Parameter;
  status:number;failure:string;
};
const requester=['requester','Solicitante para conferência'] as const;
const order=['order','Ordem dos resultados'] as const;
const date=['since','Data inicial do filtro'] as const;
const project=['project','Projeto para conferência'] as const;
const branch=['branch','Filial para conferência'] as const;
const file=['fileName','Nome do arquivo'] as const;
const revision=['expectedRevision','Revisão esperada'] as const;
const variation=['variant','Variação do produto'] as const;
const list=(parameter:Parameter,failure:string,status=403):Rule=>({shape:'list',parameter,status,failure});
const ticket=(parameter:Parameter,failure:string,status=403):Rule=>({shape:'ticket',parameter,status,failure});
const receipt=(parameter:Parameter,failure:string,status=409):Rule=>({shape:'receipt',parameter,status,failure});

const rules:Record<string,Rule>={
  'vtex.cart.add':receipt(variation,'Item sem estoque'),
  'vtex.cart.remove':receipt(variation,'Linha do carrinho alterada'),
  'vtex.category.list':list(['catalog','Catálogo da loja'],'Catálogo indisponível',404),
  'vtex.cart.update':receipt(revision,'Quantidade indisponível'),
  'vtex.cart.items':list(['customer','Cliente para conferência'],'Carrinho de outro cliente'),
  'vtex.catalog.list':list(['brand','Marca do produto'],'Categoria inexistente',404),
  'vtex.cart.checkout':receipt(revision,'Sessão do carrinho expirada',410),
  'vtex.product.search':list(['seller','Vendedor do produto'],'Produto sem apresentação válida',422),

  'zendesk.ticket.create':receipt(['category','Categoria do ticket'],'Solicitante sem vínculo',403),
  'zendesk.ticket.list':list(date,'Acesso aos tickets negado'),
  'zendesk.ticket.get':ticket(requester,'Ticket de outro solicitante'),
  'zendesk.comment.list':list(order,'Comentários sem acesso público'),
  'zendesk.comment.create':receipt(['author','Referência do autor'],'Visibilidade não permitida',403),
  'zendesk.attachment.add':receipt(file,'Arquivo acima do limite',413),
  'zendesk.ticket.close':receipt(revision,'Ticket já encerrado'),

  'jira.ticket.create':receipt(requester,'Campo obrigatório ausente',422),
  'jira.project.list':list(['category','Categoria do projeto'],'Projeto sem permissão de leitura'),
  'jira.issue_type.list':list(['query','Filtro por tipo'],'Projeto indisponível',404),
  'jira.status.list':list(['ticket','Chave para conferir as transições'],'Tipo incompatível com o projeto',422),
  'jira.ticket.list':list(['issueType','Tipo de ticket'],'Projeto restrito'),
  'jira.ticket.get':ticket(project,'Chave inexistente',404),
  'jira.priority.list':list(['issueType','Tipo de ticket'],'Prioridade indisponível',404),
  'jira.comment.list':list(project,'Comentários restritos'),
  'jira.comment.create':receipt(['role','Restrição de leitura por função'],'Restrição inválida',422),
  'jira.attachment.add':receipt(project,'Anexos desabilitados no projeto',403),
  'jira.ticket.close':receipt(revision,'Transição indisponível'),

  'rdstation.lead.create':receipt(['campaign','Referência da campanha'],'Identidade já cadastrada'),

  'glpi.ticket.create':receipt(['type','Tipo de chamado'],'Entidade fora do escopo',403),
  'glpi.ticket.list':list(date,'Entidade não autorizada'),
  'glpi.ticket.get':ticket(requester,'Solicitante sem vínculo com o chamado'),
  'glpi.comment.list':list(order,'Acompanhamento privado'),
  'glpi.comment.create':receipt(['author','Referência do autor'],'Visibilidade não permitida',403),
  'glpi.attachment.add':receipt(file,'Documento sem vínculo com o chamado',422),
  'glpi.group.list':list(['parent','Grupo superior'],'Grupo desativado',404),
  'glpi.ticket.close':receipt(revision,'Solução ainda aguarda aprovação'),

  'topdesk.ticket.create':receipt(['priority','Prioridade do chamado'],'Categoria indisponível',422),
  'topdesk.ticket.get':ticket(requester,'Solicitante sem vínculo com o chamado'),
  'topdesk.ticket.list':list(date,'Filial fora do escopo'),
  'topdesk.category.list':list(branch,'Categoria indisponível',404),
  'topdesk.group.list':list(['service','Serviço para filtrar grupos'],'Grupo de outra filial'),
  'topdesk.request.add':receipt(revision,'Chamado alterado antes do pedido'),
  'topdesk.attachment.add':receipt(file,'Tipo de arquivo não permitido',415),
  'topdesk.interaction.list':list(order,'Interação de uso interno'),
  'topdesk.attachment.list':list(requester,'Anexo sem acesso público'),
  'topdesk.ticket.update_status':receipt(revision,'Estado alterado por outro operador'),
  'topdesk.requester.validate':{shape:'unique',parameter:['reference','Referência adicional do solicitante'],
    status:409,failure:'Mais de um solicitante encontrado'},
};
export function supplierRule(plan:ConnectorPlan){
  return Object.hasOwn(rules,plan.operation)?rules[plan.operation]:undefined;
}
export type SupplierCase='manual'|'success'|'empty'|'failure'|'pending';
export function supplierExample(plan:ConnectorPlan,rule:Rule,scenario:SupplierCase){
  if(scenario!=='success'&&scenario!=='empty')return '';
  const found=scenario==='success';
  const reference=found?'LAB-'+plan.id.slice(4):'';
  // Keep the same minimal envelope as the isolated provider lab, omitting
  // the server-side receipt key and hash. Neither belongs in the diagram.
  if(rule.shape==='receipt')return JSON.stringify({
    receipt:{operation:plan.operation,status:'CONFIRMED',reference},
    ...(plan.id==='JRC-042'?{data:{checkout:'CHECKOUT-FICTICIO',total:0}}:{}),
  });
  const status=rule.shape==='ticket'?(plan.family==='glpi'?2:'aberto'):found;
  return JSON.stringify({data:{reference,status},count:found?1:0});
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function supplierExampleIssue(plan:ConnectorPlan,rule:Rule,scenario:SupplierCase,body:Record<string,unknown>){
  // The requester lookup must demonstrate an unambiguous, normalized result
  // before the editor can offer either conversion, even with a custom example.
  if(scenario==='manual'&&rule.shape!=='unique')return '';
  if(rule.shape==='receipt'){
    const {receipt}=body;
    if(!record(receipt)||receipt.operation!==plan.operation)return 'A operação do recibo deve corresponder ao bloco.';
    if(receipt.status!=='CONFIRMED'||typeof receipt.reference!=='string'||!receipt.reference.trim())
      return 'Recibo incompleto. Confira a referência e o estado de confirmação.';
    return '';
  }
  const {count,data}=body;
  if(!record(data)||typeof data.reference!=='string'||typeof count!=='number'||!Number.isSafeInteger(count)||count<0)
    return 'Confira a quantidade e a referência da resposta de exemplo.';
  const present=count>0;
  if(present!==!!data.reference.trim()||present!==(scenario!=='empty'))
    return 'A quantidade e a referência precisam corresponder ao cenário escolhido.';
  if(rule.shape==='ticket'){
    const valid=typeof data.status==='string'&&data.status.trim()||Number.isSafeInteger(data.status);
    if(count!==1||!valid)return 'Confira a referência única e o estado do chamado.';
  }else{
    if(rule.shape==='unique'&&count!==1)return 'A validação exige um único solicitante.';
    if(data.status!==present)return 'Confira se o indicador de resultados corresponde à quantidade.';
  }
  return '';
}
