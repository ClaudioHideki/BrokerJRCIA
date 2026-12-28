import {ResponseFieldsSchema} from '@jrc/contracts';

type Scalar=string|number|boolean|null;
type Receipt={status:number;fields:Record<string,Scalar>};

// Never carry raw headers, an entire response or an unchecked target into the next turn.
export function projectHttpResponse(raw:unknown,selection:unknown):Receipt|null{
 const mappings=ResponseFieldsSchema.safeParse(selection);
 if(!mappings.success||!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const {status,body,fields}=raw as Record<string,unknown>;
 if(typeof status!=='number'||!Number.isInteger(status)||status<200||status>=300||status===202)return null;
 const data:Record<string,Scalar>=Object.create(null);
 try{
   const fromBody=typeof body==='string';
   if(fromBody&&Buffer.byteLength(body)>32768)return null;
   const root:unknown=fromBody?JSON.parse(body):fields;
   for(const {path,target} of mappings.data){
     let value:unknown=root;
     for(const part of fromBody?path.split('.'):[target]){
       if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(value,part))return null;
       value=(value as Record<string,unknown>)[part];
     }
     if(typeof value==='string'){
       if(/bearer\s+\S+|-----BEGIN [^-]*PRIVATE KEY|(?:password|senha|token|authorization|secret|api.?key)\s*[:=]\s*\S/i.test(value))return null;
     }else if(typeof value==='number'){if(!Number.isFinite(value))return null}
     else if(value!==null&&typeof value!=='boolean')return null;
     data[target]=value;
   }
   if(Buffer.byteLength(JSON.stringify(data))>32768)return null;
   return {status,fields:data};
 }catch{return null}
}
