import {it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';

it('skips only transient live automation text mirrors for the pinned Branef inbox, preserving delivery, failure, history and rollback',async()=>{
 const db=await attendanceDatabase();
 try{
 const t=await seedAttendanceTenant(db.database), other=await seedAttendanceTenant(db.database);
 const sql=db.database.pool;
 await sql.query("update organizations set name='BRANEF' where id=$1",[t.org]);
 await sql.query('update chatwoot_connections set inbox_id=13 where id=$1',[t.integration]);
 const ddl=await readFile(new URL('../../../../scripts/operations/branef-mirror.sql',import.meta.url),'utf8');
 const add=async(target=t,source='AUTOMATION',history=false)=>{
  const id=randomUUID();
  await sql.query("insert into messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state,is_historical) values($1,$2,$3,$4,'OUTGOING',$5,$6,'ACCEPTED',$7)",[id,target.org,target.channel,target.conversation,source,{type:'TEXT',text:'synthetic'},history]);
  return id;
 };
 const jobs=async(id:string)=>(await sql.query('select dedupe_key from integration_jobs where message_id=$1 order by 1',[id])).rows.map(r=>r.dedupe_key.split(':').pop());
 const before=await add();
 await sql.query(ddl);
 const id=await add();
 const change=async(key:string,state:string)=>sql.query('update messaging_messages set state=$2 where id=$1',[key,state]);
 await change(id,'SENDING');
 expect(await jobs(id)).toEqual([]);
 for(const state of ['SENT','DELIVERED','DELIVERED','READ']) await change(id,state);
 expect(await jobs(id)).toEqual(['DELIVERED','READ','SENT']);
 const failed=await add();await change(failed,'FAILED');expect(await jobs(failed)).toEqual(['FAILED']);
 for(const key of [before,await add(other),await add(t,'OPERATOR'),await add(t,'AUTOMATION',true)])expect(await jobs(key)).toEqual(['ACCEPTED']);
 await sql.query(ddl.replace('boolean := false','boolean := true'));
 expect(await jobs(await add())).toEqual(['ACCEPTED']);
 }finally{await db.dispose();}
},90000);
