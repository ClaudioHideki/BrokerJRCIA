import {walkGroupedDraft,type GroupedSheet} from '@jrc/contracts';
export {readGroupedRule as readRule,type GroupedSheet as Sheet} from '@jrc/contracts';

export function simulate(sheets:GroupedSheet[],answers:string[],options:Parameters<typeof walkGroupedDraft>[2]={}){
 const run=walkGroupedDraft(sheets,answers,options);
 let cursor=run.next();
 while(!cursor.done)cursor=run.next(options.outcome??'ok');
 return cursor.value;
}
