import {expect,it} from 'vitest';
import {welcomeFlow} from '@jrc/contracts';
import {prepareBotJson} from './bot-json.js';

it('não confunde conversores externos e artefatos legados com um grafo simples',()=>{
  for (const value of [{nodes:[],connections:{}},{groups:[]},{format:'jrc-flows/1',flow:{engine:'native',graph:welcomeFlow()}}]){
    const content=JSON.stringify(value);
    expect(prepareBotJson(content)).toBe(content);
  }
  expect(JSON.parse(prepareBotJson(JSON.stringify({graph:welcomeFlow()}))).flow.graph).toEqual(welcomeFlow());
});
it('mostra erros de estrutura, segredos, duplicatas, tipos estranhos e conexões quebradas antes do envio',()=>{
  const invalid=welcomeFlow();
  const wrap=()=>JSON.stringify({format:'jrc-broker-flows/1',flow:{name:'Teste',graph:invalid}});
  expect(()=>prepareBotJson('{')).toThrow(/JSON inválido/);
  invalid.nodes[1]!.data={password:'sintético'};
  expect(()=>prepareBotJson(wrap())).toThrow(/credenciais/);
  invalid.nodes[1]!.data={text:'ok'};
  invalid.nodes[1]!.type='modelo-inexistente';
  expect(()=>prepareBotJson(wrap())).toThrow(/tipo.*bloco 2/i);
  invalid.nodes[1]!.type='message';
  invalid.nodes[1]!.id='start';
  expect(()=>prepareBotJson(wrap())).toThrow(/identificadores/i);
  invalid.nodes[1]!.id='welcome';
  invalid.edges[0]!.target='desconhecido';
  expect(()=>prepareBotJson(wrap())).toThrow(/conexão/i);
});
