// @vitest-environment jsdom
import {StrictMode} from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter,Routes,Route} from 'react-router';
import {expect,it,vi} from 'vitest';
import {welcomeFlow} from '@jrc/contracts';
import {NativeNewFlow} from './workspace.js';
import type {ApiClient} from '../api/client.js';

function setup(canEdit=true){
  const graph=welcomeFlow();
  const request=vi.fn(async(path:string,_init?:RequestInit)=>path.endsWith('/preview')?
    {name:'Do arquivo',graph,report:{summary:{total:3,exact:3,partial:0,unsupported:0,manualReviewRequired:false},nodes:[],warnings:[]}}:{id:'teste'});
  render(<StrictMode><MemoryRouter><Routes>
    <Route path="/" element={<NativeNewFlow client={{request} as unknown as ApiClient} canEdit={canEdit}/>}/>
    <Route path="/automations/:id/edit" element={<p>Editor aberto</p>}/>
  </Routes></MemoryRouter></StrictMode>);
  return {request,submit:screen.getByRole('button',{name:'Criar rascunho e abrir editor'}),input:screen.getByLabelText('Importar arquivo JSON')};
}
it('oferece início vazio no editor embarcado e só cria o rascunho',async()=>{
  const {request,submit}=setup();
  expect(screen.getByLabelText('Modelo inicial')).toHaveValue('BLANK');
  fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'Novo guia'}});
  fireEvent.click(submit);
  expect(await screen.findByText('Editor aberto')).toBeVisible();
  expect(request.mock.calls.map(c=>c[0])).toEqual(['/v1/automations']);
  expect(JSON.parse(String(request.mock.calls[0]![1]?.body)).graph).toEqual({nodes:[expect.objectContaining({type:'start',label:'Início'})],edges:[]});
});
it('revisa JSON nativo no escopo delegado, cancela e bloqueia arquivo inválido',async()=>{
  const {request,input,submit}=setup();
  const upload=(text:string)=>fireEvent.change(input,{target:{files:[{size:1200,text:async()=>text}]}});
  upload(JSON.stringify(welcomeFlow()));
  expect(await screen.findByText('Blocos do arquivo (3)')).toBeVisible();
  expect(request.mock.calls.map(c=>c[0])).toEqual(['/v1/automation-imports/preview']);
  expect(JSON.parse(JSON.parse(String(request.mock.calls[0]![1]?.body)).content).format).toBe('jrc-broker-flows/1');
  fireEvent.click(screen.getByRole('button',{name:'Cancelar importação'}));
  expect(screen.getByLabelText('Modelo inicial')).toHaveValue('BLANK');
  fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'Teste'}});
  upload('{');
  expect(await screen.findByRole('alert')).toHaveTextContent('JSON inválido');
  expect(submit).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(1);
});
it('não permite criar nem importar na sessão de leitura',()=>{
  const {request,input,submit}=setup(false);
  expect(input).toBeDisabled();expect(submit).toBeDisabled();expect(request).not.toHaveBeenCalled();
});
