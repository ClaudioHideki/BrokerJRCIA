import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sharedInventoryForMode,upgrade0104} from './upgrade-0098.js';

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const [mode,...rest]=process.argv.slice(2);
    const {MIGRATION_DATABASE_URL:connectionString,UPGRADE_DATABASE:database,
      UPGRADE_ORGANIZATION_ID:organizationId,APPROVED_0104_SHA256:hash}=process.env;
    if(rest.length || !connectionString || !database || !organizationId ||
      (mode!=='--check-shared' && mode!=='--apply-shared')) throw Error('UPGRADE_INPUT_REQUIRED');
    const sharedInventory=sharedInventoryForMode(mode,process.env);
    if(!sharedInventory) throw Error('UPGRADE_INVENTORY_APPROVAL_REQUIRED');
    const target={connectionString,database,organizationId,sharedInventory};
    const outcome=await upgrade0104(target,mode==='--check-shared'?{apply:false}:{apply:true,approved:[hash??'']});
    console.log(JSON.stringify(outcome));
  }catch(error){
    console.error(error instanceof Error && /^UPGRADE_[A-Z_]+$/.test(error.message)?error.message:'UPGRADE_FAILED');
    process.exitCode=1;
  }
}
