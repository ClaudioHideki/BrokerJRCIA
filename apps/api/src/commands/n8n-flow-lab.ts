import pg from 'pg';
import {z} from 'zod';
import {withOrganizationTransaction} from '../db/tenant-transaction.js';
import {createN8nFlowLab} from '../modules/automations/n8n-flow-lab.js';

// Explicit operation, not part of server or worker startup. Never loads a contact,
// URL, message, integration secret or customer script from the database.
const config=z.strictObject({
  origin:z.string(),url:z.string(),revision:z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/),
  organizations:z.array(z.uuid()).min(1).max(16).refine(ids=>new Set(ids).size===ids.length),
  diagrams:z.int().positive().max(200),points:z.int().positive().max(32)
});
const row=z.object({
  id:z.uuid(),lifecycleStatus:z.literal('DRAFT'),activeVersion:z.null(),
  nodes:z.array(z.object({id:z.string(),type:z.string(),data:z.record(z.string(),z.unknown())}))
});

async function main(){
  const input=config.parse(JSON.parse(process.argv[2]??'{}'));
  if(!process.env.DATABASE_URL)throw new Error('Missing configuration');
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:3000});
  try{
    const drafts=[];
    for(const org of input.organizations){
      const rows=await withOrganizationTransaction(pool,org,async tx=>{
        await tx.query('SET LOCAL statement_timeout=3000');
        const result=await tx.query(`
          select id,lifecycle_status as "lifecycleStatus",active_version as "activeVersion",
            coalesce((select jsonb_agg(jsonb_build_object('id',n->>'id','type',n->>'type',
              'data',jsonb_build_object('trial',n->'data'->'trial','sourceType',n->'data'->'sourceType',
              'n8nReview',n->'data'->'n8nReview')) order by pos)
              from jsonb_array_elements(draft_graph->'nodes') with ordinality as t(n,pos)
              where n->'data' ? 'n8nReview'),'[]'::jsonb) as nodes
          from automation_definitions d
          where organization_id=$1 and ligo_revision=$2 and ligo_bot is not null
            and not exists(select 1 from automation_bindings b where b.organization_id=$1 and b.automation_id=d.id)
            and not exists(select 1 from automation_versions v where v.organization_id=$1 and v.automation_id=d.id)
          order by ligo_group limit 201`,[org,input.revision]);
        return z.array(row).min(1).max(200).parse(result.rows);
      });
      for(const {nodes,...definition} of rows)drafts.push({...definition,organizationId:org,draftGraph:{nodes}});
    }
    if(drafts.length!==input.diagrams||drafts.reduce((sum,d)=>sum+d.draftGraph.nodes.length,0)!==input.points)
      throw new Error('Incomplete batch');
    const result=await createN8nFlowLab({origin:input.origin,url:input.url})(drafts);
    console.log(JSON.stringify({organizations:input.organizations.length,diagrams:drafts.length,...result}));
    if(result.kind!=='VERIFIED')process.exitCode=1;
  }finally{await pool.end()}
}
main().catch(()=>{console.error('FLOW_LAB_ABORTED');process.exitCode=1});
