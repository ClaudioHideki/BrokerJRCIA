import {expect,it,vi} from 'vitest';
import {ChatwootClient} from '../../src/modules/integrations/chatwoot-client.js';

const canonical={id:51,account_id:7,inbox_id:9,status:'pending',meta:{sender:{id:41}},
 branef_resolution:{enabled:true,protocol:'JRC-51-101',state:'open'}};
function client(body:unknown){return new ChatwootClient({baseUrl:'https://central.example.test',token:'synthetic',fetch:vi.fn(async()=>Response.json(body))});}
it('requests the smaller attendance projection only for the configured account and box',async()=>{
 const fetch=vi.fn(async(_url:RequestInfo|URL)=>Response.json({...canonical,account_id:3,inbox_id:13}));
 const options={baseUrl:'https://central.example.test',token:'synthetic',fetch};
 const scoped=new ChatwootClient({...options,branefAttendanceView:true});
 await expect(scoped.attendanceProtocol(3,13,51,41)).resolves.toBe('JRC-51-101');
 await scoped.attendanceConversation(3,51);
 await new ChatwootClient(options).attendanceConversation(3,51);
 await expect(scoped.attendanceProtocol(3,14,51,41)).rejects.toThrow('CHATWOOT_BINDING_MISMATCH');
 await expect(scoped.attendanceConversation(4,51)).rejects.toThrow('CHATWOOT_BINDING_MISMATCH');
 expect(fetch.mock.calls.map(([url])=>new URL(String(url)).search)).toEqual([
  '?jrc_view=attendance','?jrc_view=attendance','','','',
 ]);
});
it('reads only the canonical open attendance protocol for the bound account, box and contact',async()=>{
 await expect(client(canonical).attendanceProtocol(7,9,51,41)).resolves.toBe('JRC-51-101');
});
it.each([
 {...canonical,id:52}, {...canonical,account_id:8}, {...canonical,inbox_id:10},
 {...canonical,meta:{sender:{id:42}}}, {...canonical,status:'resolved'},
 {...canonical,branef_resolution:{enabled:false,protocol:'JRC-51-101',state:'open'}},
 {...canonical,branef_resolution:{enabled:true,protocol:'JRC-52-101',state:'open'}},
 {...canonical,branef_resolution:{enabled:true,protocol:'JRC-51-101',state:'confirmed'}},
 {...canonical,branef_resolution:{enabled:true,protocol:'JRC-51-0',state:'open'}},
])('rejects an unrelated, closed or disabled attendance without fabricating a protocol',async body=>{
 await expect(client(body).attendanceProtocol(7,9,51,41)).rejects.toThrow();
});
