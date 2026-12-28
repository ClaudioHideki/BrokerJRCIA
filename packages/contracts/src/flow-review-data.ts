// Strict, synthetic fixtures only. The simulator never follows URLs, extracts a
// payment code, or attempts to repair corrupted financial or order responses.
type Row=Record<string,unknown>;
const row=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
function parse(value:string):unknown{
  try{return JSON.parse(value)}catch{return null}
}
const field=(v:unknown)=>typeof v==='number'||typeof v==='string'?String(v).trim():'';
const number=(v:unknown)=>/^[1-9]\d{0,14}$/.test(field(v))?field(v):'';
function list(raw:string,orders=false){
  const root=parse(raw);
  const values=row(root)?root.data??(orders?root.pedidos:undefined):root;
  if(!Array.isArray(values)||values.length>100||!values.every(row))return;
  return values;
}
function first(raw:string){
  const root=parse(raw);
  const data=row(root)?root.data??root:root;
  const value=Array.isArray(data)?data[0]:data;
  if(row(value))return value;
}
function date(value:unknown){
  const s=field(value);
  const m=/^(\d{4})-(\d\d)-(\d\d)(?:[T ]|$)/.exec(s);
  if(!m)return /^\d\d\/\d\d\/\d{4}$/.test(s)?s:'';
  const iso=s.slice(0,10);
  if(iso.startsWith('0001-')||!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString().slice(0,10)!==iso)return '';
  return m[3]+'/'+m[2]+'/'+m[1];
}
export function reviewBilling(stage:'customer'|'bill'|'list'|'choose',read:(name:string)=>string,write:(name:string,value:string)=>void){
  if(stage==='customer'){
    const c=first(read('dados_clientes')||read('api_response_raw'));
    const id=number(c?.cod_cliente)||number(c?.codcliente);
    write('cod_cliente',id);
    write('nome_cliente',field(c?.nome)||field(c?.razaosocial)||(id?'Cliente':''));
    write('cpf_cnpj_cliente',field(c?.cpfcnpj));
    write('situacao_cliente',field(c?.situacao));
    write('dados_extraidos',String(!!id));
    write('mensagem_extracao',id?'Dados extraídos com sucesso.':'Cadastro não identificado.');
    return id?'':'Cadastro não identificado.';
  }
  if(stage==='bill'){
    const bill=first(read('api_segunda_via_raw'));
    const link=field(bill?.caminho_pdf||bill?.link||bill?.url);
    const ok=/^https:\/\/[a-z0-9.-]+(?:\/[^\s]*)?$/i.test(link);
    const msg=ok?'Segunda via disponível na simulação. Link e código omitidos.':'Segunda via indisponível.';
    write('segunda_via_disponivel',String(ok));
    write('mensagem_segunda_via',msg);
    return ok?'':msg;
  }
  if(stage==='choose'){
    const choice=number(read('cobranca_escolhida'));
    const options=parse(read('opcoes_cobrancas'));
    const selected=choice&&Array.isArray(options)?options[Number(choice)-1]:undefined;
    const matched=typeof selected==='string'?/^(\d+) para a cobranca #(\d+) - /.exec(selected):undefined;
    const id=matched&&matched[1]===choice?number(matched[2]):'';
    const message=id?'Cobrança selecionada.':'Opção inválida.';
    write('id_cobranca_escolhida',id);
    write('id_cobranca',id);
    write('cobranca_escolha_valida',String(!!id));
    write('mensagem_cobranca_escolha',message);
    write('opcao_cobranca_escolhida',choice);
    write('texto_cobranca_escolhida',id?field(selected):'');
    return message;
  }
  const customer=number(read('cod_cliente'));
  const plans=list(read('api_planos_raw')),bills=list(read('api_cobrancas_raw'));
  if(!customer||!plans||!bills)throw Error();
  const names=new Map<string,string>();
  for(const plan of plans){
    const id=number(plan.codplano??plan.cod_plano);
    if(!id)continue;
    const label=field(plan.nome||plan.descricao||plan.plano)||'Plano '+id;
    if(names.has(id)&&names.get(id)!==label)throw Error();
    names.set(id,label);
  }
  const groups=new Map<string,{due:string;names:Set<string>}>();
  for(const bill of bills){
    if(number(bill.cod_cliente??bill.codcliente)!==customer)continue;
    const id=number(bill.codcobranca??bill.cod_cobranca);
    const label=names.get(number(bill.codplano??bill.cod_plano));
    if(!id||!label)continue;
    const item=groups.get(id)??{due:'',names:new Set<string>()};
    item.due||=field(bill.datavencimento||bill.data_vencimento||bill.vencimento);
    item.names.add(label);
    groups.set(id,item);
  }
  const data=[...groups].sort(([a],[b])=>Number(a)-Number(b)).map(([id,g])=>({
    id_cobranca:Number(id),nomes_planos:[...g.names],data_vencimento:g.due
  }));
  const choices=data.map(({id_cobranca,nomes_planos:n,data_vencimento},i)=>
    (i+1)+' para a cobranca #'+id_cobranca+' - '+n[0]+(n.length>1?' + '+(n.length-1)+' planos':'')+
    ', Data de vencimento: '+(date(data_vencimento)||'s/venc'));
  const message=choices.length?'Cobranças encontradas.':'Nenhuma cobrança em aberto.';
  write('cobrancas_planos',choices.join('\n'));
  write('cobrancas_planos_detalhado',JSON.stringify(data));
  write('opcoes_cobrancas',JSON.stringify(choices));
  write('total_cobrancas_planos',String(choices.length));
  write('total_planos_unicos',String(new Set(data.flatMap(g=>g.nomes_planos)).size));
  write('mensagem_planos',message);
  write('tratamento_cobrancas_ok',String(!!choices.length));
  return message;
}
export function reviewOrders(http:string,option:string,raw:string,os:string,error:string){
  const result=(status:string,message:string,count=0,text='')=>({status,message,count:String(count),text});
  if(http==='400'&&/cliente n[aã]o encontrado/i.test(error)&&/telefone/i.test(error))
    return result('CADASTRO_NAO_VALIDADO','Confira o cadastro.');
  if(['400','422'].includes(http))return result('DADOS_REJEITADOS','Confira os dados.');
  if(['401','403'].includes(http))return result('ERRO_AUTENTICACAO','Consulta indisponível.');
  if(http!=='200')return result('ERRO_API','Falha na consulta.');
  const data=list(raw,true);
  const value=(v:unknown)=>field(v).replace(/\s+/g,' ').slice(0,80);
  if(!data||data.some(p=>!(value(p.os)||value(p.numeroPedido))))return result('RESPOSTA_INVALIDA','Resposta inválida.');
  const orders=option==='2'?data.filter(p=>!['expedido','entregue'].includes(value(p.status).toLowerCase())):data;
  const n=orders.length;
  if(!n)return result('SEM_PEDIDOS','Nenhum pedido encontrado.');
  const format=(p:Row)=>[value(p.numeroPedido),value(p.os),value(p.status),date(p.dataPrevistaExpedicao)].filter(Boolean).join(' · ');
  if(option==='3'){
    const p=orders.find(item=>os.trim()&&value(item.os).toUpperCase()===os.trim().toUpperCase());
    return p?result('SUCESSO',format(p),n):result('OS_DIVERGENTE','Confira a ordem de serviço.',n);
  }
  if(!['1','2'].includes(option))return result('OPCAO_INVALIDA','Escolha uma opção válida.',n);
  const pages=[];
  for(let i=0;i<Math.min(n,40);i+=5)pages.push(orders.slice(i,i+5).map(format).join('\n'));
  return result('SUCESSO','Exibindo '+Math.min(n,40)+' de '+n+' pedidos.',n,pages.join('\n\n'));
}
export function reviewContinuation(raw:string,schema:string,source:string,target:string,contact:string,stamp:string){
  try{
    const parsed=parse(decodeURIComponent(raw));
    if(!row(parsed)||parsed.schema!==schema||parsed.source!==source||parsed.destination!==target||
      parsed.tenant_id!=='LAB'||parsed.telefone!==contact||typeof parsed.conversation_id!=='string'||
      !parsed.conversation_id.trim()||parsed.conversation_id.length>200||/\$\$|[\r\n]/.test(parsed.conversation_id))return;
    const now=Date.parse(stamp.replace(/^(\d{4})(..)(..)(..)(..)(..)$/,'$1-$2-$3T$4:$5:$6Z'));
    const start=Date.parse(field(parsed.issued_at)),end=Date.parse(field(parsed.expires_at));
    if(start<=now+60000&&end>now&&end>start&&end-start<=900000)return parsed.conversation_id;
  }catch{return}
}
