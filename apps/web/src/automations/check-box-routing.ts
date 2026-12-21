import type { BoxRoutingCatalog, BoxRoutingConfig } from '@jrc/contracts';

export function checkBoxRouting(data:BoxRoutingCatalog|null,config:BoxRoutingConfig|null){
 const candidates=(route:BoxRoutingConfig['routes'][number])=>{
  const members=data?.teamMembers.find(t=>t.teamId===route.teamId)?.agents??[];
  return route.membership==='ALL'?[...members].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.id-b.id):route.agentIds.flatMap(id=>{const a=members.find(a=>a.id===id);return a?[a]:[];});
 };
 const pending:string[]=[];
 if(data){
  if(data.catalog.inboxPolicy.greetingEnabled!==false)pending.push('Confira e desative a saudação automática desta caixa no JRC.');
  if(data.catalog.inboxPolicy.autoAssignmentEnabled!==false)pending.push('Confira e desative a atribuição automática desta caixa no JRC.');
  if(data.catalog.capabilities.agentBot!=='SUPPORTED'||data.catalog.remoteBot!==null&&data.catalog.remoteBot.id!==data.catalog.brokerBotId)pending.push('Confira e remova o AgentBot concorrente desta caixa no JRC.');
  for(const route of config?.routes??[]){const label=data.routes.find(r=>r.routeKey===route.routeKey)?.labels.pt??route.routeKey,agents=candidates(route);
   if(!data.catalog.teams.some(t=>t.id===route.teamId))pending.push(`${label}: selecione um time.`);
   if(route.mode==='AGENT'&&(!agents.length||agents.length>9))pending.push(`${label}: selecione de um a nove atendentes do time e da caixa.`);
   if(route.mode==='AGENT'&&route.membership==='SELECTED'&&agents.length!==route.agentIds.length)pending.push(`${label}: um atendente selecionado não está mais disponível.`);
   if(new Set(agents.map(a=>a.name.trim().toLocaleLowerCase('pt-BR'))).size!==agents.length)pending.push(`${label}: existem nomes iguais. Ajuste os nomes no JRC para evitar ambiguidade.`);
  }
 }
 return {candidates,pending};
}
