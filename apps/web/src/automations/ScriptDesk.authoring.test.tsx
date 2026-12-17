// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {FlowScriptSchema, runFlowScript, type FlowNode} from '@jrc/contracts';
import {ScriptDesk} from './ScriptDesk.js';

Object.defineProperties(HTMLDialogElement.prototype, {
  showModal:{configurable:true,value(this:HTMLDialogElement){this.open=true}},
  close:{configurable:true,value(this:HTMLDialogElement){this.open=false}},
});
afterEach(cleanup);
const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const base={op:'template',variable:'resultado',template:'{{message}}',transform:'none'};
function editor(rule:unknown=base,reader=false) {
  const apply=vi.fn();
  const node:FlowNode={id:'script',type:'variable',label:'Saudação',data:{variable:'resultado',scriptV1:rule,tag:'preservar'},position:{x:0,y:0}};
  render(<ScriptDesk names={['nome']} node={node} apply={reader?undefined:apply}/>);
  click(reader?'Experimentar script':'Editar script');
  return apply;
}
it('cria e testa a tradução numerada usando o mesmo contrato do motor',()=>{
  const apply=editor();
  change('Operação','translate');
  change('Resposta da opção 1','Manhã');
  click('Adicionar opção');
  change('Resposta da opção 2','Tarde');
  change('Teste · message','2');
  expect(screen.getByRole('status')).toHaveTextContent('Tarde');
  change('Teste · message','9');
  expect(screen.getByRole('status')).toHaveTextContent('9');
  change('Salvar resultado em','periodo');
  click('Aplicar ao bloco');
  const data=apply.mock.calls[0]![0];
  expect(data).toEqual({tag:'preservar',variable:'periodo',scriptV1:{op:'translate',values:['Manhã','Tarde'],variable:'periodo'}});
  expect(runFlowScript(FlowScriptSchema.parse(data.scriptV1),'2','','')).toBe('Tarde');
});
it('monta contexto com valores temporários, descarta amostras ao reabrir e grava somente a regra',()=>{
  const apply=editor();
  change('Operação','context');
  change('Teste · destino','Equipe B');
  change('Teste · contact','Visitante');
  expect(screen.getByRole('status').textContent).toBe(JSON.stringify({destination:'Equipe B',contact:'Visitante'}));
  click('Cancelar');
  click('Editar script');
  change('Operação','context');
  expect(screen.getByLabelText('Teste · destino')).toHaveValue('');
  expect(screen.getByLabelText('Teste · contact')).toHaveValue('');
  click('Aplicar ao bloco');
  expect(apply).toHaveBeenCalledWith({tag:'preservar',variable:'resultado',scriptV1:{op:'context',variable:'resultado'}});
});
it('valida JSON antes de aplicar, preserva o destino e sincroniza os campos do modelo',()=>{
  const apply=editor();
  click('Editar JSON');
  for(const bad of ['{','alert(1)',JSON.stringify({...base,op:'code'}),JSON.stringify({...base,variable:'constructor'}),JSON.stringify({...base,extra:true})]){
    change('Regra em JSON',bad);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Aplicar ao bloco'})).toBeDisabled();
    expect(screen.getByRole('button',{name:'Voltar aos campos'})).toBeDisabled();
  }
  const script={...base,variable:'saudacao',template:'Olá {{nome}}',transform:'upper'};
  change('Regra em JSON',JSON.stringify(script));
  change('Teste · nome','visitante');
  expect(screen.getByRole('status')).toHaveTextContent('OLÁ VISITANTE');
  click('Voltar aos campos');
  expect(screen.getByLabelText('Modelo de texto')).toHaveValue(script.template);
  expect(screen.getByLabelText('Salvar resultado em')).toHaveValue('saudacao');
  click('Aplicar ao bloco');
  expect(apply).toHaveBeenCalledWith({tag:'preservar',variable:'saudacao',scriptV1:script});
});
it('recupera a configuração anterior ao descartar JSON e não oferece gravação ao leitor',()=>{
  const apply=editor({op:'translate',variable:'resultado',values:['A','B']},true);
  click('Editar JSON');
  change('Regra em JSON','{}');
  click('Descartar edição JSON');
  expect(screen.getByLabelText('Resposta da opção 2')).toHaveValue('B');
  expect(screen.queryByText('Aplicar ao bloco')).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});
it('oferece uma atribuição literal e conserva as chaves sem interpolação',()=>{
  const apply=editor();
  change('Operação','set');
  change('Valor fixo','{{nome}}');
  expect(screen.getByRole('status')).toHaveTextContent('{{nome}}');
  click('Editar JSON');
  click('Aplicar ao bloco');
  expect(apply).toHaveBeenCalledWith({tag:'preservar',variable:'resultado',scriptV1:{op:'set',variable:'resultado',value:'{{nome}}'}});
});
it('mantém a regra importada inválida visível e impede substituí-la em silêncio',()=>{
  editor({op:'unsupported',variable:'resultado'});
  expect((screen.getByLabelText('Regra em JSON') as HTMLTextAreaElement).value).toContain('unsupported');
  expect(screen.getByRole('button',{name:'Aplicar ao bloco'})).toBeDisabled();
});
