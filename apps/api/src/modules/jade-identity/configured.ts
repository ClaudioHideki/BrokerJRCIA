import {BtvConfigSchema,prepareBtv,verifyBtvDocument} from './btv.js';
import {KsysConfigSchema,prepareKsys} from './ksys.js';
import {createCoreDirectory,type ReadCoreGrants} from './core-directory.js';
import {randomUUID} from 'node:crypto';
import {HttpAllowedOriginSchema} from '@jrc/contracts';
import {z} from 'zod';
import {createJadeErpIdentityAdapter,type JadeErpHttpOptions} from './erp.js';
import {createJadeOperations,type JadeOperationOptions} from './operations.js';
import {createJadeReceipts} from './receipts.js';

const keys=z.enum(['IDENTIFY','VERIFY','BTV_FIND_CLIENT','BTV_GET_CLIENT_CONTEXT','BTV_SECOND_COPY',
  'KSYS_FIND_CLIENT','KSYS_CHECK_TICKET_DUPLICATE','KSYS_CREATE_TICKET']);
const profile=z.strictObject({
  credentialId:z.uuid(),credentialRevision:z.number().int().positive(),
  url:z.url().max(2048).refine(value=>{
    try{
      const url=new URL(value);
      return !url.username&&!url.password&&!/[?#{}]/.test(value)&&HttpAllowedOriginSchema.safeParse(url.origin).success;
    }catch{return false}
  }),
});
const NormalizedSchema=z.record(keys,profile);
export const CoreSchema=z.strictObject({driver:z.literal('CORE_V1'),btv:BtvConfigSchema,ksys:KsysConfigSchema});
export const JadeErpProfilesSchema=z.union([CoreSchema,NormalizedSchema]);
const reference=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/);
const identityFields={
  unique:z.literal(true),authorized:z.literal(true),registeredSender:z.string().regex(/^[1-9][0-9]{7,14}$/),
  billingAuthorized:z.boolean(),
};

export interface ConfiguredJadeErpOptions extends JadeErpHttpOptions{
  organizationId:string;
  secret:Buffer;
  transact:Parameters<typeof createJadeReceipts>[0];
  profiles:unknown;
  readGrants?:ReadCoreGrants;
  grantKey?:Buffer;
  saveDocument?:(executionId:string,url:string)=>Promise<string|null>;
  authorize:JadeOperationOptions['authorize'];
}

/**
 * This protocol describes the Broker's normalized integration boundary, not a supplier API.
 * Only reviewed adapters implementing v1 may be configured. Endpoints come exclusively from the server.
 */
export function createConfiguredJadeErp(options:ConfiguredJadeErpOptions){
  const core=CoreSchema.safeParse(options.profiles);
  if(core.success){
    const {btv,ksys}=core.data;
    const {organizationId,secret,saveDocument}=options;
    const transport={resolveCredential:options.resolveCredential,...(options.request?{request:options.request}:{})};
    const enabled=organizationId===btv.organizationId&&organizationId===ksys.organizationId&&secret.length>=32&&!!btv.documentField;
    const erp=createCoreDirectory({organizationId,secret:options.grantKey??Buffer.alloc(0),
      ...(enabled&&options.readGrants?{readGrants:options.readGrants}:{}),
      check:(sender,document)=>verifyBtvDocument(btv,{organizationId,transport,sender},document)});
    const authorize:JadeOperationOptions['authorize']=async(scope,identity,op)=>
      enabled&&(await erp.identify(scope))?.customerRef===identity.customerRef&&options.authorize(scope,identity,op);
    const operations=createJadeOperations({...transport,secret,receipts:createJadeReceipts(options.transact),
      profile:async()=>null,authorize,
      async prepareDirect(scope,customerRef,op,idempotencyKey){
        if(op.kind.startsWith('BTV_')&&scope.purpose!=='BILLING')return null;
        const context={organizationId,customerRef,transport,...(idempotencyKey?{idempotencyKey}:{}),
          authorize:()=>authorize(scope,{verified:true,customerRef},op)};
        if(op.kind.startsWith('KSYS_'))return prepareKsys(ksys,context,op);
        return prepareBtv(btv,{...context,...(saveDocument?{saveDocument:(url:string)=>saveDocument(scope.executionId,url)}:{})},op);
      },
    });
    return {erp,operations,enabled};
  }
  const parsed=NormalizedSchema.safeParse(options.profiles);
  const enabled=parsed.success&&z.uuid().safeParse(options.organizationId).success&&options.secret.length>=32;
  const select=(organizationId:string,operation:z.infer<typeof keys>)=>{
    if(!enabled||!parsed.success||organizationId!==options.organizationId)return null;
    const requestId=randomUUID();
    const header={version:1,requestId,organizationId,operation};
    const expected={version:z.literal(1),requestId:z.literal(requestId),organizationId:z.literal(organizationId),
      operation:z.literal(operation),customerRef:reference};
    return {target:{...parsed.data[operation],organizationId},header,expected};
  };
  const transport={resolveCredential:options.resolveCredential,...(options.request?{request:options.request}:{})};
  const erp=createJadeErpIdentityAdapter({...transport,
    async profile(org,operation){
      const selected=select(org,operation);
      if(!selected)return null;
      const {target,header,expected}=selected;
      const common={...expected,...identityFields};
      return {...target,
        encode:input=>({...header,...input}),
        decode:body=>{
          const record=operation==='VERIFY'
            ?z.strictObject({...common,registeredDocument:z.string().min(11).max(18),documentVerified:z.literal(true)}).parse(body)
            :z.strictObject(common).parse(body);
          return {organizationId:org,sender:record.registeredSender,customerRef:record.customerRef,
            billingAuthorized:record.billingAuthorized,...('registeredDocument' in record&&typeof record.registeredDocument==='string'
              ?{document:record.registeredDocument}:{})};
        },
      };
    },
  });
  const operations=createJadeOperations({...transport,secret:options.secret,receipts:createJadeReceipts(options.transact),
    authorize:async(scope,identity,op)=>enabled&&scope.organizationId===options.organizationId&&options.authorize(scope,identity,op),
    async profile(org,kind){
      const selected=select(org,kind);
      if(!selected)return null;
      const {target,header,expected}=selected;
      return {...target,
        encode:({customerRef,operation})=>{
          const fields=operation.kind==='KSYS_CREATE_TICKET'?{subject:operation.subject,description:operation.description}
            :operation.kind==='KSYS_CHECK_TICKET_DUPLICATE'?{subject:operation.subject}
            :operation.kind==='BTV_SECOND_COPY'?{chargeRef:operation.chargeRef}:{};
          return {...header,customerRef,...fields};
        },
        decode:body=>{
          const current={organizationId:org,customerRef:z.object({customerRef:reference}).parse(body).customerRef};
          switch(kind){
            case 'BTV_FIND_CLIENT':
            case 'KSYS_FIND_CLIENT':
              z.strictObject({...expected,found:z.literal(true)}).parse(body);
              return current;
            case 'BTV_GET_CLIENT_CONTEXT':{
              const record=z.strictObject({...expected,chargeRefs:z.array(reference).max(100),billingAuthorized:z.literal(true)}).parse(body);
              return {...current,billingAuthorized:true,chargeRefs:record.chargeRefs};
            }
            case 'KSYS_CHECK_TICKET_DUPLICATE':{
              const record=z.strictObject({...expected,duplicate:z.boolean(),reference:reference.optional()}).parse(body);
              return {...current,duplicate:record.duplicate,...(record.reference?{reference:record.reference}:{})};
            }
            case 'KSYS_CREATE_TICKET':{
              const record=z.strictObject({...expected,confirmed:z.literal(true),reference}).parse(body);
              return {...current,confirmed:true,reference:record.reference};
            }
            case 'BTV_SECOND_COPY':{
              const record=z.strictObject({...expected,chargeRef:reference,confirmed:z.literal(true),reference}).parse(body);
              return {...current,chargeRef:record.chargeRef,confirmed:true,reference:record.reference};
            }
          }
        },
      };
    },
  });
  return {erp,operations,enabled};
}
