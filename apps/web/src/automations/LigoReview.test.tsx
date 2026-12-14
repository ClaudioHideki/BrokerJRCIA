// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {fireEvent,render} from '@testing-library/react';
import {LigoReview} from './LigoReview.js';

it('keeps source local until explicit confirmation and discards it on tenant change',async()=>{
  const save=vi.fn(), id='a'.repeat(24);
  const view=render(<LigoReview key="org-a" disabled={false} onCreate={save}/>);
  const raw=JSON.stringify([{bot:'Teste',nav:'',nodes:[{id,type:'StartPoint',fields:[]}],edges:[]}]);
  const file={size:raw.length,text:async()=>raw};
  fireEvent.change(view.getByLabelText('Mapa da Ligo'),{target:{files:[file]}});
  const button=await view.findByText('Criar rascunho da Ligo');
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(save).toHaveBeenCalledWith('Ligo · Principal',expect.objectContaining({nodes:[expect.objectContaining({id})]}));
  view.rerender(<LigoReview key="org-b" disabled={false} onCreate={save}/>);
  expect(view.queryByText('Criar rascunho da Ligo')).toBeNull();
  view.unmount();
});
