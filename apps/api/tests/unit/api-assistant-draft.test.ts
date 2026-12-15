import {it,expect} from 'vitest'
import {apiAssistantDraft} from '@jrc/contracts'
import {validateAutomationGraph} from '../../src/modules/automations/engine.js'
import {simulateConversation} from '../../src/modules/automations/simulation.js'
const id='11111111-1111-4111-8111-111111111111'
function ready(){
 const graph=apiAssistantDraft()
 for(const n of graph.nodes)if(n.type==='http'||n.type==='ai-summarize')Object.assign(n.data,{credentialId:id,credentialRevision:1},n.type==='http'?{url:'https://api.example.test/query'}:{model:'approved'})
 return {automationId:id,version:1,runtimeStateVersion:2 as const,graph}
}
it('requires setup, sends only response body to AI and replies using the summary',async()=>{
 expect(validateAutomationGraph(apiAssistantDraft()).length).toBeGreaterThan(0)
 const root=ready()
 expect(validateAutomationGraph(root.graph)).toEqual([])
 const run=await simulateConversation(root,{text:'Olá',events:[{type:'HTTP_RESPONSE',nodeId:'lookup',outcome:'success',status:200,body:'Conteúdo'},{type:'AI_RESPONSE',nodeId:'summary',outcome:'success',output:'Resumo'}]},async()=>root)
 expect(run.state.variables.consulta).toBe('Conteúdo')
 expect(run.state.variables.resumo).toBe('Resumo')
 expect(run.trace.map(n=>n.nodeId)).toContain('answer')
 expect(run.status).toBe('COMPLETED')
})
it.each(['timeout','unknown'] as const)('routes %s to fallback without calling AI',async outcome=>{
 const root=ready()
 const run=await simulateConversation(root,{text:'Olá',events:[{type:'HTTP_RESPONSE',nodeId:'lookup',outcome}]},async()=>root)
 expect(run.trace.map(n=>n.nodeId)).toContain('problem')
 expect(run.effects.some(e=>e.kind==='IO_AI')).toBe(false)
})
