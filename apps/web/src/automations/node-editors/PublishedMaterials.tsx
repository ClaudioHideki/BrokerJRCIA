import {useEffect,useRef,useState} from 'react';
import {AiKnowledgeSchema,type AiKnowledge,type AutomationSubflowCatalogItem} from '@jrc/contracts';
import type {ApiClient} from '../../api/client.js';
import {getSubflowCatalogPage,listVersions} from '../api.js';

type Props={
  client:ApiClient;
  profile:AiKnowledge;
  append:(text:string,faq:AiKnowledge['faq'])=>void;
};
type Source=AutomationSubflowCatalogItem;
type Block={id:string;label:string;text:string;faq:AiKnowledge['faq']};
const key=(source:Source)=>source.automationId+':'+source.version;

async function readBlocks(client:ApiClient,profile:AiKnowledge,source:Source):Promise<Block[]>{
  const versions=await listVersions(client,source.automationId);
  const matches=versions.filter(row=>row.version===source.version);
  const row=matches[0];
  if(matches.length!==1||!row||row.organizationId!==profile.organizationId||row.automationId!==source.automationId||
      row.automationId===profile.automationId||row.checksum!==source.checksum)throw Error('MATERIAL_SCOPE');
  return row.graph.nodes.flatMap(node=>{
    if(node.type!=='ai-generate')return [];
    const parsed=AiKnowledgeSchema.safeParse(node.data.knowledge);
    if(!parsed.success||parsed.data.organizationId!==profile.organizationId||parsed.data.automationId!==source.automationId)return [];
    // Keep only approved material. Never copy provider settings, instructions or credentials.
    return [{id:node.id,label:node.label,text:parsed.data.text,faq:parsed.data.faq}];
  });
}

export function PublishedMaterials({client,profile,append}:Props){
  const [rows,setRows]=useState<Source[]>([]);
  const [cursor,setCursor]=useState<string|null>(null);
  const [sourceId,setSource]=useState('');
  const [blocks,setBlocks]=useState<Block[]>([]);
  const [blockId,setBlock]=useState('');
  const [loading,setLoading]=useState(false);
  const [feedback,setFeedback]=useState('');
  const [error,setError]=useState('');
  const source=rows.find(item=>key(item)===sourceId);
  const serial=useRef(0);
  const seen=useRef(new Set<string>());
  useEffect(()=>()=>{
    serial.current++;
  },[client,profile.organizationId,profile.automationId]);
  const latest=useRef(profile);latest.current=profile;
  async function load(next?:string){
    const ticket=++serial.current;
    if(!next){seen.current.clear();setRows([]);setSource('');setBlocks([]);setBlock('');setCursor(null);}
    setLoading(true);setError('');setFeedback('');
    try{
      const page=await getSubflowCatalogPage(client,profile.organizationId,profile.automationId,next);
      if(ticket!==serial.current)return;
      if(page.nextCursor&&seen.current.has(page.nextCursor))throw Error('MATERIAL_CURSOR');
      if(page.nextCursor)seen.current.add(page.nextCursor);
      setRows(current=>[...new Map([...(next?current:[]),...page.data].map(row=>[key(row),row])).values()]);
      setCursor(page.nextCursor);
      if(!next&&!page.data.length)setFeedback('Nenhum outro bot publicado disponível.');
    }catch{if(ticket===serial.current)setError('Não foi possível conferir o catálogo desta empresa.');}
    finally{if(ticket===serial.current)setLoading(false);}
  }
  async function read(selected:Source,copy?:string){
    const ticket=++serial.current;
    setLoading(true);setError('');setFeedback('');
    try{
      const items=await readBlocks(client,profile,selected);
      if(ticket!==serial.current)return;
      if(!copy){setBlocks(items);if(!items.length)setFeedback('Esta versão não tem materiais disponíveis.');return;}
      const found=items.filter(item=>item.id===copy);
      if(found.length!==1||!found[0]||latest.current!==profile)throw Error('MATERIAL_CHANGED');
      append(found[0].text,found[0].faq);
      setBlock('');
    }catch{
      if(ticket===serial.current){setBlocks([]);setBlock('');setError('Não foi possível validar a versão publicada. Atualize o catálogo e confira o acesso.');}
    }finally{if(ticket===serial.current)setLoading(false);}
  }
  return <div>
    <button type="button" disabled={loading} onClick={()=>void load()}>Consultar bots publicados</button>
    {loading&&<p role="status">Conferindo materiais…</p>}
    {error&&<p role="alert">{error}</p>}
    {feedback&&<p role="status">{feedback}</p>}
    {!!rows.length&&<label>Bot e versão<select disabled={loading} value={sourceId} onChange={event=>{
      const value=event.target.value;
      setSource(value);setBlocks([]);setBlock('');setFeedback('');setError('');
      const selected=rows.find(item=>key(item)===value);
      if(selected)void read(selected);
    }}>
      <option value="">Escolha uma versão da empresa</option>
      {rows.map(row=><option key={key(row)} value={key(row)}>{row.name} · versão {row.version}</option>)}
    </select></label>}
    {cursor&&<button type="button" disabled={loading} onClick={()=>void load(cursor)}>Carregar mais versões</button>}
    {source&&blocks.length>0&&<>
      <label>Bloco de origem<select disabled={loading} value={blockId} onChange={event=>setBlock(event.target.value)}>
        <option value="">Escolha um material</option>
        {blocks.map(block=><option key={block.id} value={block.id}>{block.label}</option>)}
      </select></label>
      <button type="button" disabled={loading||!blockId} onClick={()=>void read(source,blockId)}>Adicionar material publicado</button>
      <p>O texto e as perguntas serão copiados para este bloco. Novas versões do outro bot exigem uma nova seleção.</p>
    </>}
  </div>;
}
