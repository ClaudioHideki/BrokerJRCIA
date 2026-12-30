import {randomBytes,randomUUID} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {readJadeReopen} from '../../src/modules/integrations/jade-human-accepted.js';

const resolve=async()=>{throw Error('Reading the policy must not contact the provider');};
const organizationId=randomUUID(),documentOrigin='https://documents.example.test';
const btv={organizationId,credentialId:randomUUID(),credentialRevision:1,origin:'https://billing.example.test',documentField:'documento'};
const ksys={organizationId,credentialId:randomUUID(),credentialRevision:1,baseUrl:'https://support.example.test/php-helpdesk'};
const core={driver:'CORE_V1',btv,ksys};
const teams={team_support:17,team_sales:18,team_billing:19};
const scope={organizationId,channelId:randomUUID(),integrationId:randomUUID(),accountId:1,inboxId:62,destinationRevision:2};
const env={
  JADE_IDENTITY_KEY:randomBytes(32).toString('base64'),
  JADE_REOPEN_TEMPLATE_JSON:JSON.stringify({templateId:'1',name:'synthetic',language:'pt_BR',credentialReference:'synthetic',credentialRevision:1}),
};
function settings(profiles:unknown,overrides:Record<string,unknown>={}){
  return {...env,JADE_NATIVE_CONFIG_JSON:JSON.stringify({...scope,automationId:randomUUID(),version:1,
    publicOrigin:'https://broker.example.test',teams,profiles,...overrides})};
}

describe('Jade human acceptance configuration',()=>{
  it('allows CORE_V1 with both ERPs restricted to reads and no document service',()=>{
    for(const profiles of [core,{...core,btv:{...btv,mode:'READ_ONLY'},ksys:{...ksys,writeEnabled:false}}]){
      expect(readJadeReopen(settings(profiles),resolve)?.scope).toEqual(scope);
    }
  });
  it('keeps the document origin mandatory for writes and normalized profiles',()=>{
    const writable={...core,btv:{...btv,mode:'EXECUTE',billingField:'financeiro',documentOrigin}};
    expect(readJadeReopen(settings(writable),resolve)).toBeUndefined();
    expect(readJadeReopen(settings(writable,{documentOrigin:'https://other.example.test'}),resolve)).toBeUndefined();
    expect(readJadeReopen(settings(writable,{documentOrigin}),resolve)?.scope).toEqual(scope);
    expect(readJadeReopen(settings({...core,ksys:{...ksys,writeEnabled:true}}),resolve)).toBeUndefined();
    const profiles=Object.fromEntries(['IDENTIFY','VERIFY','BTV_FIND_CLIENT','BTV_GET_CLIENT_CONTEXT','BTV_SECOND_COPY',
      'KSYS_FIND_CLIENT','KSYS_CHECK_TICKET_DUPLICATE','KSYS_CREATE_TICKET'].map(name=>
      [name,{credentialId:randomUUID(),credentialRevision:1,url:'https://erp.example.test/'+name}]));
    expect(readJadeReopen(settings(profiles),resolve)).toBeUndefined();
    expect(readJadeReopen(settings(profiles,{documentOrigin}),resolve)?.scope).toEqual(scope);
  });
  it('rejects malformed, unscoped and cross-tenant profiles even in read-only mode',()=>{
    for(const profiles of [{...core,btv:{...btv,documentField:undefined}},{...core,btv:{...btv,organizationId:randomUUID()}},
      {...core,ksys:{...ksys,organizationId:randomUUID()}},{...core,btv:{...btv,mode:'INVALID'}},
      {...core,ksys:{...ksys,writeEnabled:'false'}},{...core,ksys:undefined},{driver:'CORE_V1'}]){
      expect(readJadeReopen(settings(profiles),resolve)).toBeUndefined();
    }
  });
  it('still requires the resolver, template, identity key, HTTPS origins and three distinct teams',()=>{
    expect(readJadeReopen(settings(core))).toBeUndefined();
    expect(readJadeReopen({...settings(core),JADE_REOPEN_TEMPLATE_JSON:'{}'},resolve)).toBeUndefined();
    expect(readJadeReopen({...settings(core),JADE_IDENTITY_KEY:''},resolve)).toBeUndefined();
    expect(readJadeReopen(settings(core,{documentOrigin:'http://documents.example.test'}),resolve)).toBeUndefined();
    expect(readJadeReopen(settings(core,{teams:{...teams,team_sales:teams.team_support}}),resolve)).toBeUndefined();
  });
});
