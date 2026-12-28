// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import {StudioOptions} from './StudioOptions.js';
it.each([['delay','Mensagem inicial da espera'],['delay','Mensagem se o cliente escrever durante a espera'],['delay','Mensagem final da espera'],['http','Mensagem durante o processamento'],['input','Tipos de arquivo aceitos']])('permite gravar %s / %s no bloco correto',(type,label)=>{
 const a={type:type!,label:'Novo',position:{x:2,y:5},id:'id1',data:type==='input'?{inputType:'file'}:{}};
 const save=vi.fn();
 render(<StudioOptions node={a} graph={{nodes:[a],edges:[]}} editable names={[]} onChange={save}/>);
 fireEvent.change(screen.getByLabelText(label!),{target:{value:'teste'}});
 expect(Object.values(save.mock.calls[0]![0].studioOptionsV1.values)).toEqual(['teste']);
});
