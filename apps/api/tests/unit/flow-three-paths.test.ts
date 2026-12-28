import {describe,expect,it} from 'vitest';
import type {AutomationGraphV1} from '@jrc/contracts';
import {executeAutomation,validateAutomationGraph} from '../../src/modules/automations/engine.js';

const labels=['Comercial','Financeiro','Atendimento'];
const node=(id:string,type:string,data:Record<string,unknown>={})=>({id,type,label:id,position:{x:0,y:0},data});
const edge=(source:string,target:string,port='next')=>({id:source+'-'+port,source,target,port});
const integrations=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
function sample(index:number){
 const destination={integrationId:integrations[index]!,accountId:7,inboxId:8+index,credentialRevision:1,destinationRevision:1};
 const graph:AutomationGraphV1={nodes:[
   node('start','start',{entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS',audioInputVersion:1,audioReplyMode:'TEXT'}),
   node('hi','message',{text:'Olá, como posso ajudar?'}),
   node('menu','menu',{text:'Escolha um assunto',variable:'motivo',menuConfigVersion:2,choiceStorage:'LABEL',
     maxAttempts:3,errorMessage:'Por favor, escolha uma das opções.',options:labels.map((label,i)=>({value:String(i+1),label}))}),
   ...labels.map((value,i)=>node('v'+i,'variable',{variable:'destino',value})),
   node('agent','handoff',{handoffVersion:1,destination,target:{agentId:index+30,teamId:null}}),
 ],edges:[edge('start','hi'),edge('hi','menu'),...labels.flatMap((_,i)=>[edge('menu','v'+i,'option-'+(i+1)),edge('v'+i,'agent')]),edge('menu','agent','exhausted')]};
 return {automationId:integrations[index]!,version:1,graph};
}
const blank=async():Promise<never>=>{throw Error('No external lookup expected')};
const input=(text:string)=>({eventType:'MESSAGE' as const,text,now:new Date('2030-01-01T00:00:00.000Z')});
describe('Menu, escolha e atendimento em duas caixas sintéticas na mesma central',()=>{
 const roots=[sample(0),sample(1)];
 it.each(['texto','audio'])('preserva o destino em mil entradas por %s',async mode=>{
   for(const root of roots)expect(validateAutomationGraph(root.graph)).toEqual([]);
   const elapsed:number[]=[];
   for(let i=0;i<1000;i++){
     const tenant=i%2,choice=i%3,root=roots[tenant]!;
     const event=mode==='texto'?input('Olá'):{...input(''),media:{source:'CENTRAL_ATTACHMENT_REFERENCE' as const,referenceId:root.automationId,kind:'audio' as const,fileName:'voice'}};
     const start=performance.now();
     const first=await executeAutomation(root,event,blank);
     elapsed.push(performance.now()-start);
     if(first.status!=='WAITING'||first.effects.length!==2||first.effects.some(effect=>effect.kind!=='SEND_TEXT'))throw Error('Missing or duplicate greeting/menu');
     const waitId=first.state.waiting?.waitId;
     if(!waitId)throw Error('The versioned menu must issue an input wait');
     const reply=input(String(choice+1));
     const next=await executeAutomation(root,{...reply,inputWait:{waitId,admittedAt:reply.now.getTime()}},blank,first.state);
     const handoff=next.effects[0],binding=handoff?.payload.destination as {integrationId?:string;inboxId?:number}|undefined;
     if(next.status!=='HANDOFF'||next.effects.length!==1||handoff?.kind!=='HANDOFF'||binding?.inboxId!==8+tenant||
       binding.integrationId!==integrations[tenant]||next.state.variables.destino!==labels[choice])throw Error('Incorrect handoff on turn '+i);
   }
   elapsed.sort((a,b)=>a-b);
   expect(elapsed).toHaveLength(1000);
   if(process.env.FLOW_BENCHMARK==='1')console.info(JSON.stringify({mode,count:elapsed.length,unit:'ms',engineOnly:true,p50:elapsed[499],p95:elapsed[949],p99:elapsed[989]}));
 },60000);
});
