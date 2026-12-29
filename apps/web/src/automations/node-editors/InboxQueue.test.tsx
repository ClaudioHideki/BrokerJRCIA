// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import React,{useState} from 'react';
import {HandoffEditor} from './HandoffEditor.js';

const organizationId='00000000-0000-4000-8000-000000000001';
const integrationId='00000000-0000-4000-8000-000000000002';
const channelId='00000000-0000-4000-8000-000000000003';
const destination={integrationId,destinationRevision:1,accountId:900001,inboxId:900062,credentialRevision:2};
const expected={handoffVersion:4,destination,target:{kind:'INBOX_QUEUE'}};
const status={configured:true,baseUrl:'https://central.example.invalid',provisioningAvailable:false,
  account:{accountId:900001,status:'READY',hasCredential:true,lastError:null},
  connections:[{id:integrationId,channelId,inboxId:900062,name:'Caixa fictícia',status:'READY',
    lastError:null,webhookUrl:'https://broker.example.invalid/events'}],jobs:{}};
function mount(initial:Record<string,unknown>={handoffVersion:1},member=true){
  const catalog={scope:{organizationId,channelId,integrationId,destinationRevision:1,accountId:900001,inboxId:900062},
    observedAt:'2026-12-28T12:00:00.000Z',credentialRevision:2,teams:[],agents:[{id:900080,name:'Sintético',inboxMember:member}],
    labels:[],attributes:[],hours:{enabled:false,timezone:'Etc/UTC',days:[]},remoteBot:null,
    inboxPolicy:{greetingEnabled:false,autoAssignmentEnabled:false},
    capabilities:{teams:'SUPPORTED',agents:'SUPPORTED',inboxMembership:'SUPPORTED',labels:'SUPPORTED',
      attributes:'SUPPORTED',hours:'SUPPORTED',agentBot:'SUPPORTED',signatures:'UNVERIFIED',
      controlEvents:'UNVERIFIED',initialPending:'UNVERIFIED'}};
  const client={request:vi.fn(async path=>path==='/v1/integrations/chatwoot'?status:catalog)};
  const changed=vi.fn();
  function Harness(){
    const [data,setData]=useState(initial);
    return <HandoffEditor client={client as never} organizationId={organizationId} editable
      node={{type:'handoff',id:'target',label:'Destino',position:{x:0,y:0},data}}
      onChange={value=>{changed(value);setData(value)}}/>;
  }
  render(<Harness/>);
  return changed;
}
const queueButton=()=>screen.findByRole('button',{name:/fila geral da caixa/i});
it('mantém a intenção da fila importada até o operador confirmar a caixa desta empresa',async()=>{
  const pending={handoffVersion:4,target:{kind:'INBOX_QUEUE'}};
  const changed=mount(pending);
  const select=await screen.findByLabelText('Caixa de atendimento');
  expect(select).toHaveValue('');
  expect(changed).not.toHaveBeenCalled();
  fireEvent.change(select,{target:{value:integrationId}});
  const button=await queueButton();
  expect(button).toHaveAttribute('aria-pressed','false');
  expect(changed).toHaveBeenLastCalledWith({...pending,destination:{integrationId}});
  expect(screen.getByRole('alert')).toHaveTextContent(/confirme.*fila geral da caixa/i);
  fireEvent.change(select,{target:{value:''}});
  expect(changed).toHaveBeenLastCalledWith(pending);
  fireEvent.change(select,{target:{value:integrationId}});
  fireEvent.click(await queueButton());
  expect(changed).toHaveBeenLastCalledWith(expected);
  expect(screen.queryByRole('alert')).toBeNull();
});
it('não completa a fila importada sem membros confirmados',async()=>{
  const pending={handoffVersion:4,target:{kind:'INBOX_QUEUE'}};
  const changed=mount(pending,false);
  fireEvent.change(await screen.findByLabelText('Caixa de atendimento'),{target:{value:integrationId}});
  const button=await queueButton();
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith({...pending,destination:{integrationId}});
});
it('exige escolha explícita da fila e permite voltar a agente sem contaminar V1',async()=>{
  const changed=mount();
  fireEvent.change(await screen.findByLabelText('Caixa de atendimento'),{target:{value:integrationId}});
  const button=await queueButton();
  expect(changed).toHaveBeenLastCalledWith({handoffVersion:1,destination:{integrationId}});
  fireEvent.click(button);
  expect(changed).toHaveBeenLastCalledWith(expected);
  expect(button).toHaveAttribute('aria-pressed','true');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(screen.getByLabelText('Agente de atendimento'),{target:{value:'900080'}});
  expect(changed).toHaveBeenLastCalledWith({handoffVersion:1,destination,target:{agentId:900080,teamId:null}});
  expect(button).toHaveAttribute('aria-pressed','false');
});
it('ao reabrir, preserva a escolha e bloqueia uma fila sem membros',async()=>{
  const changed=mount(expected,false);
  const button=await queueButton();
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-pressed','true');
  expect(screen.getByText(/sem membros confirmados/i)).toBeVisible();
  expect(changed).not.toHaveBeenCalled();
});
