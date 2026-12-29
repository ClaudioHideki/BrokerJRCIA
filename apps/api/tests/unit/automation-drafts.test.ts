import { describe, expect, it, vi } from 'vitest';
import { AutomationGraphV1Schema, welcomeFlow } from '@jrc/contracts';
import { createAutomationService } from '../../src/modules/automations/service.js';
import type { AutomationRepository } from '../../src/modules/automations/repository.js';

describe('editable automation drafts', () => {
  const graph = () => ({ ...welcomeFlow(), edges: [] });
  function setup() {
    const row = { id:'draft', organizationId:'tenant-a', name:'Importação', lifecycleStatus:'DRAFT',
      draftGraph:graph(), draftRevision:1, activeVersion:null, updatedAt:new Date() };
    const repository = { insertDefinition:vi.fn().mockResolvedValue(row), updateDefinition:vi.fn().mockResolvedValue(row),
      getDefinition:vi.fn().mockResolvedValue(row), insertVersion:vi.fn() } as unknown as AutomationRepository;
    return { repository, service:createAutomationService({ repository, transact:async (_org, work) => work({query:async(sql:string)=>({rows:sql.includes('flow_features')?[{status:'ACTIVE',moduleEnabled:true}]:[]})} as never) }) };
  }
  it('stores structurally valid but incomplete imports as editable drafts', async () => {
    const {service, repository} = setup();
    await expect(service.create('tenant-a',{name:'Importação',graph:graph()})).resolves.toMatchObject({lifecycleStatus:'DRAFT'});
    expect(repository.insertDefinition).toHaveBeenCalled();
  });
  it('saves work in progress without requiring publication validity', async () => {
    const {service} = setup();
    await expect(service.save('tenant-a','draft',{name:'Importação',graph:graph(),revision:1})).resolves.toMatchObject({draft:{revision:1}});
  });
  it('still blocks publication and simulation of an incomplete graph', async () => {
    const {service, repository} = setup();
    await expect(service.publish('tenant-a','draft',1)).rejects.toMatchObject({code:'AUTOMATION_INVALID'});
    await expect(service.simulate('tenant-a','draft',{text:'Teste'})).rejects.toMatchObject({code:'AUTOMATION_INVALID'});
    expect(repository.insertVersion).not.toHaveBeenCalled();
  });
  it('rejects malformed graph structures before persisting', async () => {
    const {service, repository} = setup();
    await expect(service.create('tenant-a',{name:'Inválido',graph:{nodes:'invalid'} as never})).rejects.toThrow();
    expect(repository.insertDefinition).not.toHaveBeenCalled();
  });
  describe('HTTP credential boundaries', () => {
    const http = (data:Record<string,unknown>) => ({
      nodes:[{id:'erp',type:'http',label:'ERP',position:{x:0,y:0},data}],edges:[],
    });
    it.each([
      ['url', 'https://user:sample-secret@erp.example/'],
      ['url', 'https://erp.example/tickets?%61pi_key=sample-secret'],
      ['url', '/lookup#access_token=sample-secret'],
      ['queryParameters', { 'auth.senha':'sample-secret' }],
      ['queryParameters', { code:'Bearer sample-secret' }],
      ['headers', { 'Authorization-Bemtevi':'sample-secret' }],
      ['bodyJson', '{"nested":[{"api\\u004bey":"sample-secret"}]}'],
      ['bodyJson', '{"senha":"sample-secret", "text":'],
      ['bodyJson', '{"data":"Basic dXNlcjpwYXNz"}'],
      ['bodyJson', '{"token":"sample-secret","token":null}'],
    ] as const)('rejects %s credentials on create and update without exposing the value', async (field,value) => {
      const {service,repository}=setup();
      const input={name:'ERP',graph:http({httpConfigVersion:field==='bodyJson'||field==='headers'?2:1,[field]:value})};
      const expected={code:'AUTOMATION_INVALID',statusCode:422,details:[{
        nodeId:'erp',field:'data.'+field,code:'HTTP_INLINE_CREDENTIAL',message:expect.stringMatching(/Credenciais/),
      }]};
      await expect(service.create('tenant-a',input)).rejects.toMatchObject(expected);
      const err=await service.save('tenant-a','draft',{...input,revision:1}).catch(error=>error);
      expect(err).toMatchObject(expected);
      expect(JSON.stringify(err)).not.toMatch(/sample-secret|dXNlcjpwYXNz/);
      expect(repository.insertDefinition).not.toHaveBeenCalled();
      expect(repository.updateDefinition).not.toHaveBeenCalled();
    });
    it('applies the same check to draft imports', async () => {
      const {service,repository}=setup(),bot='a'.repeat(24);
      const graph=http({httpConfigVersion:2,bodyJson:'{"client_secret":"sample-secret"}'});
      graph.nodes.unshift({id:bot,type:'start',label:'Início',position:{x:0,y:0},data:{}});
      await expect(service.importLigo('tenant-a',[{name:'ERP',graph,ligo:{bot,group:bot,revision:'1'}}]))
        .rejects.toMatchObject({code:'AUTOMATION_INVALID'});
      expect(repository.insertDefinition).not.toHaveBeenCalled();
    });
    it.each([
      {httpConfigVersion:1,url:'https://',queryParameters:{id:'{{contact}}',token_count:'5',key:'ABC',secretaria:'RJ'}},
      {httpConfigVersion:2,bodyJson:'{"text":"{{message}}","details":'},
      {httpConfigVersion:2,credentialId:'',bodyJson:'{"label":"Basic Premium","nota":"Use \\"senha\\": para continuar","clientId":"42","credentialId":"id"}'},
      {httpConfigVersion:2,bodyJson:'{"operation":"consultar","cnpj":"{{documento}}","headersCount":1}'},
      {url:'https://erp.example/?token=legacy'},
    ])('preserves incomplete HTTP work, business fields and unversioned nodes', async data => {
      const {service,repository}=setup(),graph=http(data);
      await service.save('tenant-a','draft',{name:'ERP',graph,revision:1});
      expect(repository.updateDefinition).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({graph}));
    });
    it('can still read a previously stored draft through the shared schema', async () => {
      const {service,repository}=setup();
      const graph=http({httpConfigVersion:2,bodyJson:'{"secret":"legacy"}'});
      vi.mocked(repository.getDefinition).mockResolvedValueOnce({id:'draft',organizationId:'tenant-a',name:'ERP',
        lifecycleStatus:'DRAFT',draftGraph:graph,draftRevision:1,activeVersion:null,updatedAt:new Date()});
      const saved=await service.get('tenant-a','draft');
      expect(AutomationGraphV1Schema.parse(saved.draft.graph)).toEqual(graph);
    });
  });
});
