// @vitest-environment jsdom
import {expect,it,vi} from 'vitest';
import {render,fireEvent,screen,cleanup} from '@testing-library/react';
import {ScriptDesk} from './ScriptDesk.js';
import type {FlowNode} from '@jrc/contracts';
Object.defineProperties(HTMLDialogElement.prototype,{
 showModal:{configurable:true,value(this:HTMLDialogElement){this.open=true}},
 close:{configurable:true,value(this:HTMLDialogElement){this.open=false}}
});
const node={id:'one',position:{x:0,y:0},type:'variable',label:'Boas-vindas',data:{variable:'saida',scriptV1:{variable:'saida',op:'set',value:'Teste'}}} as FlowNode;
it('builds and tests a script using variable names without committing until applied',()=>{
 const apply=vi.fn();
 render(<ScriptDesk node={node} names={['nome']} apply={apply}/>);
 const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
 click('Editar script');
 fireEvent.change(screen.getByLabelText('Valor fixo'),{target:{value:'Olá '}});
 click('Adicionar variáveis');
 click('nome');
 fireEvent.change(screen.getByLabelText('Teste · nome'),{target:{value:'JRC'}});
 expect(screen.getByText('Olá JRC')).toBeTruthy();
 expect(apply).not.toHaveBeenCalled();
 click('Aplicar ao bloco');
 expect(apply).toHaveBeenCalledWith(expect.objectContaining({scriptV1:{op:'template',variable:'saida',template:'Olá {{nome}}',transform:'none'}}));
 cleanup();
});
it('allows local experiments by a viewer but offers no write action',()=>{
 render(<ScriptDesk node={node} names={[]}/>);
 fireEvent.click(screen.getByRole('button',{name:'Experimentar script'}));
 expect(screen.queryByText('Aplicar ao bloco')).toBeNull();
 expect(screen.getByLabelText('Valor fixo')).toBeTruthy();
 cleanup();
});
