import { useEffect, useState } from 'react';
import type { ApiClient } from '../api/client.js';
import type { Inbox } from '../pages/MetaInboxes.js';

type Reservation = Inbox & { organizationId?: string };

// A reserved name has no channel yet. It must never enter the binding payload.
export function ReservedInboxes({client, organizationId, limit}:{
  client: ApiClient;
  organizationId: string;
  limit?: number;
}){
  const [items,setItems]=useState<Reservation[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const purge=client.registerTenantPurge(()=>controller.abort());
    setItems([]);
    void client.request<{inboxes?:Reservation[]}>('/v1/meta-onboarding',{signal}).then(data=>{
      if(signal.aborted)return;
      const waiting=(data.inboxes??[]).filter(item=>item.connectionId===null &&
        (item.organizationId===undefined||item.organizationId===organizationId));
      setItems(waiting);
    }).catch(()=>{ /* A failure to list reservations must not block connected QR channels. */ });
    return ()=>{controller.abort();purge();};
  },[client,organizationId]);
  if(!items.length)return null;
  return <div className="assign-reserved">
    <strong>Aguardando número oficial</strong>
    <ul>{items.slice(0,limit).map(item=><li key={item.id}>{item.name}</li>)}</ul>
    {limit&&items.length>limit&&<small>Mais {items.length-limit} em Configurar Meta oficial</small>}
    <p>Conecte o número na Meta antes de vincular o bot.</p>
  </div>;
}
