// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {render,fireEvent,screen,cleanup} from '@testing-library/react';
import {MemoryRouter} from 'react-router';
import {BotConsole} from './BotConsole.js';
import type {AutomationDefinitionV1 as Bot} from '@jrc/contracts';
it('groups scripts across diagrams without crossing organizations or granting editing rights',()=>{
 const make=(organizationId:string,label:string)=>({organizationId,id:label,name:label,draft:{revision:1,graph:{edges:[],nodes:[
 {id:'node',label,type:'variable',data:{scriptV1:{op:'set',variable:'result',value:'private'},variable:'result'}}]}}} as unknown as Bot);
 const root=make('a','root');
 render(<MemoryRouter><BotConsole company="LAB" bot={root} family={[root,make('a','aux'),make('b','foreign')]} suffix="" admin={false} close={vi.fn()} boxes={vi.fn()}/></MemoryRouter>);
 expect(screen.getByText('LAB')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Scripts e variáveis'}));
 expect(screen.getByRole('link',{name:/aux/}).getAttribute('href')).toContain('/automations/aux/edit?node=node');
 expect(document.body.textContent).not.toMatch(/private|foreign/);
 fireEvent.click(screen.getByRole('button',{name:'Identidade'}));
 expect(screen.queryByText('Editar identidade')).toBeNull();
 cleanup();
});

it('mostra o domínio das APIs sem expor caminho, parâmetros ou senha',()=>{
 const bot={organizationId:'a',id:'root',name:'Bot',draft:{revision:1,graph:{edges:[],nodes:['https://example.test/private?key=secret','https://user:password@other.test/path'].map((url,i)=>({id:'api'+i,label:'Chamada '+i,type:'http',data:{method:'POST',url}}))}}} as unknown as Bot;
 render(<MemoryRouter><BotConsole company="LAB" bot={bot} family={[bot]} suffix="" admin={false} close={vi.fn()} boxes={vi.fn()}/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'Integrações'}));
 expect(screen.getByText('POST · https://example.test')).toBeVisible();
 expect(document.body.textContent).not.toMatch(/private|secret|password|other.test/);
 fireEvent.change(screen.getByLabelText('Buscar nos diagramas'),{target:{value:'example.test'}});
 expect(screen.queryByText('Chamada 1')).toBeNull();
 cleanup();
});