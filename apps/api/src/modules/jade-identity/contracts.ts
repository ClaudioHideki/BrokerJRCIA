import {z} from 'zod';

export const JadeIdentityBindingSchema=z.strictObject({
  organizationId:z.uuid(), channelId:z.uuid(), conversationId:z.uuid(),
  cycleId:z.uuid(), executionId:z.uuid(), waitId:z.uuid(),
  purpose:z.enum(['SUPPORT','BILLING']),
});
export type JadeIdentityBinding=z.infer<typeof JadeIdentityBindingSchema>;
export type JadeIdentityScope=JadeIdentityBinding & {sender:string};
export type JadeIdentityResult={verified:false;companyIdentified?:true;recognizedContact?:boolean}|{verified:true;customerRef:string};
export interface JadeErpMatch {
  organizationId:string;
  sender:string;
  /** Opaque ERP key only. Never a name, document or phone number. */
  customerRef:string;
  billingAuthorized:boolean;
  document?:string;
  recognizedContact?:boolean;
  companyOnly?:true;
}
export interface JadeIdentityErp {
  documentType?:'CNPJ';
  /** Return a single authorized registration, never a first match from a list. */
  identify(scope:JadeIdentityScope):Promise<JadeErpMatch|null>;
  verify(scope:JadeIdentityScope, document:string):Promise<JadeErpMatch|null>;
}
export interface JadeChallenge {
  binding:JadeIdentityBinding;
  expiresAt:Date;
  tokenHash:string;
  senderHash:string;
  customerHash:string;
}
export interface JadeIdentityStore {
  resolveSender(binding:JadeIdentityBinding):Promise<string|null>;
  save(row:JadeChallenge,sender:string):Promise<boolean>;
  claim(org:string,tokenHash:string):Promise<JadeChallenge|null>;
  complete(row:JadeChallenge,result:JadeIdentityResult,sender:string):Promise<boolean>;
}
export const JADE_IDENTITY_PATH='/v1/jade/identity';
