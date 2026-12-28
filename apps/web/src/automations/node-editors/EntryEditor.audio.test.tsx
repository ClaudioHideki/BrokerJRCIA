// @vitest-environment jsdom
import {render,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {EntryEditor} from './EntryEditor.js';
const data={entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS'};
const node={id:'start',label:'Início',type:'start',position:{x:0,y:0},data};
it('keeps legacy entries unchanged and configures response modes explicitly',()=>{
 const onChange=vi.fn();
 const view=render(<EntryEditor node={node} editable onChange={onChange}/>);
 expect(onChange).not.toHaveBeenCalled();
 fireEvent.click(view.getByLabelText('Iniciar conversa com áudio'));
 expect(onChange).toHaveBeenLastCalledWith({...data,audioInputVersion:1,audioReplyMode:'TEXT'});
 view.rerender(<EntryEditor node={{...node,data:onChange.mock.calls[0]![0]}} editable onChange={onChange}/>);
 const select=view.getByLabelText('Resposta com gravação');
 fireEvent.click(view.getByLabelText('Usar transcrição disponível no JRC Conversas'));
 expect(onChange).toHaveBeenLastCalledWith({...data,audioInputVersion:1,audioReplyMode:'TEXT',audioTranscription:'JRC_READY'});
 for(const mode of ['MATCH','PREFERENCE','TEXT']){
   fireEvent.change(select,{target:{value:mode}});
   expect(onChange).toHaveBeenLastCalledWith({...data,audioInputVersion:1,audioReplyMode:mode});
 }
 fireEvent.click(view.getByLabelText('Iniciar conversa com áudio'));
 expect(onChange).toHaveBeenLastCalledWith(data);
});
