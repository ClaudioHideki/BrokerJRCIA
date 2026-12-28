// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {useState} from 'react';
import {AiNodeConfigSchema} from '@jrc/contracts';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {AiNodeEditor} from './node-editors/AiNodeEditor.js';
import {AiCredentialPolicyForm} from './AiCredentialPolicyForm.js';
import {AiSimulationControl} from './AiSimulationControl.js';
import {AiEffectDetails} from './AiEffectDetails.js';
const org='11111111-1111-4111-8111-111111111111',root='22222222-2222-4222-8222-222222222222',cred='33333333-3333-4333-8333-333333333333';
const model={name:'approved',inputMicrosPerMillion:1000000,outputMicrosPerMillion:2000000};
const config={aiConfigVersion:1,operation:'generate',credentialId:'',model:'',content:'{{message}}',target:'resultado',timeoutMs:15000,maxOutputTokens:100,maxResponseBytes:4096,maxCostMicros:10000};
const node={id:'ai',type:'ai-generate',label:'IA',position:{x:0,y:0},data:config};
it('permite configurar e remover a base por bloco, sem reaproveitar valores de outro bot',async()=>{
 let latest: Record<string, unknown> = {};
 function Editor({bot}:{bot:string}){
   const [data,setData]=useState<Record<string,unknown>>({...config,credentialId:cred,credentialRevision:2,model:model.name,maxCostMicros:100000});
   return <AiNodeEditor node={{...node,data}} editable client={client} organizationId={org} rootAutomationId={bot}
     onChange={next=>{latest=next;setData(next);}}/>;
 }
 const view=render(<Editor bot={root}/>);
 await screen.findByRole('option',{name:'IA da empresa'});
 expect(screen.queryByLabelText('Base de conhecimento')).toBeNull();
 fireEvent.click(screen.getByLabelText('Usar conhecimento deste bot'));
 const type=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
 type('Personalidade','Cordial e direta');
 type('Restrições','Não inventar prazos');
 type('Base de conhecimento','A loja abre às nove.');
 type('Resposta sem informação','Posso consultar a equipe?');
 fireEvent.click(screen.getByRole('button',{name:'Adicionar pergunta'}));
 type('Pergunta 1','Aceitam cartão?');
 type('Resposta 1','Sim.');
 expect(AiNodeConfigSchema.parse(latest)).toMatchObject({knowledge:{automationId:root,organizationId:org,version:1,
   text:'A loja abre às nove.',personality:'Cordial e direta',restrictions:'Não inventar prazos',
   faq:[{question:'Aceitam cartão?',answer:'Sim.'}],fallback:'Posso consultar a equipe?'}});
 expect(screen.getByText(/Reserva estimada/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Remover pergunta 1'}));
 expect(latest.knowledge).toMatchObject({faq:[]});
 view.rerender(<Editor bot={cred}/>);
 expect(screen.queryByDisplayValue('A loja abre às nove.')).toBeNull();
 fireEvent.click(screen.getByLabelText('Usar conhecimento deste bot'));
 expect(latest).not.toHaveProperty('knowledge');
});
const client={request:vi.fn(async()=>({schemaVersion:1,scope:{organizationId:org,rootAutomationId:root},data:[{id:cred,name:'IA da empresa',revision:2,models:[model],monthlyCostMicros:100000}],nextCursor:null}))} as any;
it('selects credential and approved model by name without UUID/JSON/schema/tools textboxes',async()=>{const changed=vi.fn();render(<AiNodeEditor node={node} editable client={client} organizationId={org} rootAutomationId={root} onChange={changed}/>);await screen.findByRole('option',{name:'IA da empresa'});fireEvent.change(screen.getByLabelText('Credencial de IA'),{target:{value:cred}});expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({credentialId:cred,credentialRevision:2,model:'approved'}));expect(screen.queryByLabelText(/UUID|schema|tools|JSON|ID da credencial/i)).toBeNull();});
it('provides typed extraction rows and category rows without manual JSON',async()=>{const changed=vi.fn();render(<AiNodeEditor node={{...node,type:'ai-extract',data:{...config,operation:'extract',fields:[{name:'nome',type:'string'}]}}} editable client={client} organizationId={org} rootAutomationId={root} onChange={changed}/>);fireEvent.change(screen.getByLabelText('Tipo do campo 1'),{target:{value:'boolean'}});expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({fields:[{name:'nome',type:'boolean'}]}));fireEvent.click(screen.getByRole('button',{name:'Adicionar campo'}));expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({fields:expect.arrayContaining([{name:'campo2',type:'string'}])}));});
it('rejects catalog scope mismatch and does not retain names from another tenant',async()=>{const wrong={request:vi.fn(async()=>({schemaVersion:1,scope:{organizationId:root,rootAutomationId:root},data:[{id:cred,name:'Foreign',revision:1,models:[model],monthlyCostMicros:10000}],nextCursor:null}))} as any;render(<AiNodeEditor node={node} editable client={wrong} organizationId={org} rootAutomationId={root} onChange={()=>{}}/>);await screen.findByRole('alert');expect(screen.queryByRole('option',{name:'Foreign'})).toBeNull();});
it('edits only administrator metadata with explicit estimated prices and monthly allowance',()=>{const save=vi.fn();render(<AiCredentialPolicyForm name="IA da empresa" policy={{models:[model],monthlyCostMicros:100000}} disabled={false} onSave={save}/>);expect(screen.getByText(/estimativa.*fatura/i)).toBeInTheDocument();fireEvent.change(screen.getByLabelText('Preço de entrada por milhão (micros) 1'),{target:{value:'300'}});fireEvent.click(screen.getByRole('button',{name:'Salvar política de IA'}));expect(save).toHaveBeenCalledWith({models:[{...model,inputMicrosPerMillion:300}],monthlyCostMicros:100000});expect(screen.queryByLabelText(/chave|endpoint|segredo/i)).toBeNull();});
it('builds typed fictitious output for exact current extraction wait',()=>{const answer=vi.fn();render(<AiSimulationControl wait={{nodeId:'exact',operation:'extract',maxResponseBytes:4096,fields:[{name:'ativo',type:'boolean'},{name:'valor',type:'number'}]}} disabled={false} onResponse={answer}/>);fireEvent.change(screen.getByLabelText('Resposta fictícia: ativo'),{target:{value:'true'}});fireEvent.change(screen.getByLabelText('Resposta fictícia: valor'),{target:{value:'4'}});fireEvent.click(screen.getByRole('button',{name:'Continuar com resposta fictícia'}));expect(answer).toHaveBeenCalledWith({type:'AI_RESPONSE',nodeId:'exact',outcome:'success',output:{ativo:true,valor:4}});});
it('read-only AI editor never requests catalogs or enables fields',async()=>{const readonly={request:vi.fn()} as any;render(<AiNodeEditor node={node} editable={false} client={readonly} organizationId={org} rootAutomationId={root} onChange={()=>{}}/>);await waitFor(()=>expect(readonly.request).not.toHaveBeenCalled());expect(screen.getByLabelText('Conteúdo de IA')).toBeDisabled();});
it('shows observed usage and estimates while uncertain AI never offers a replay button',()=>{render(<AiEffectDetails status="UNKNOWN" usage={{status:'UNKNOWN',month:'2026-10-01',model:'approved',reservedMicros:10000,observedMicros:null,inputTokens:null,outputTokens:null}}/>);expect(screen.getByText(/10000 micros/)).toBeInTheDocument();expect(screen.getByText(/não.*reexecuta.*POST/i)).toBeInTheDocument();expect(screen.queryByRole('button',{name:/Confirmar não enviado/})).toBeNull();});
