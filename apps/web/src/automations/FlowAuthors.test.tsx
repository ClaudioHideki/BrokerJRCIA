// @vitest-environment jsdom
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import type {ApiClient} from '../api/client.js';
import {FlowAuthors} from './FlowAuthors.js';
it('lista sob demanda, salva só o operador escolhido e preserva a revisão da concessão',async()=>{
 const request=vi.fn().mockResolvedValueOnce({data:[{email:'operador@example.test',userId:'u',permission:'READ',revision:2}]}).mockResolvedValueOnce({permission:'EDIT',revision:3});
 render(<FlowAuthors client={{request} as unknown as ApiClient}/>);
 expect(request).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Permissões do Flow'}));
 const field=await screen.findByRole('combobox',{name:'operador@example.test'});
 fireEvent.change(field,{target:{value:'EDIT'}});
 expect(request).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Salvar acesso'}));
 await waitFor(()=>expect(request).toHaveBeenCalledTimes(2));
 expect(request.mock.calls[1]![0]).toBe('/v1/automations/authors');
 expect(JSON.parse(request.mock.calls[1]![1].body)).toEqual({userId:'u',permission:'EDIT',expectedRevision:2});
 expect(await screen.findByText('Acesso salvo.')).toBeTruthy();
});
