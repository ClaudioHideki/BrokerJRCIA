import {expect,it} from 'vitest';
import {validateAutomationGraph} from '@jrc/contracts';

it('identifica os controles de credencial e de transferência sem remover os bloqueios',()=>{
 const step=(id:string,type:string,data:Record<string,unknown>)=>({id,type,data,position:{x:0,y:0},label:id});
 const graph={nodes:[step('inicio','start',{}),step('agente','http',{httpConfigVersion:2,method:'POST',url:'',headers:{},
   queryParameters:{},bodyJson:'{}',timeoutMs:8000,retryAttempts:0,maxResponseBytes:32768,target:'codigoHttp'}),
   step('fila','handoff',{handoffVersion:1}),step('fim','end',{})],
   edges:[{id:'inicio-agente',source:'inicio',target:'agente',port:'next'},
    ...['success','client_error','server_error','timeout','unknown'].map(port=>({id:port,port,source:'agente',target:port==='success'?'fila':'fim'}))]};
 const errors=validateAutomationGraph(graph).filter(d=>d.code==='INVALID_CONFIG');
 const get=(field:string)=>errors.find(d=>d.field===field)?.message;
 expect(get('data.url')).toContain('HTTPS');
 expect(get('data.credentialId')).toContain('Credencial da consulta');
 expect(get('data.credentialRevision')).toContain('Credencial da consulta');
 expect(get('data.destination')).toContain('Caixa de atendimento');
 expect(get('data.target')).toContain('Agente de atendimento');
 expect(get('data.target')).toContain('Fila geral da caixa');
 expect(errors).toHaveLength(5);
 graph.nodes[2]=step('fila','handoff',{handoffVersion:4});
 expect(validateAutomationGraph(graph).find(d=>d.field==='data.target')?.message).toContain('Fila geral da caixa');
});
