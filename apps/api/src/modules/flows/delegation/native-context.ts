import {z} from 'zod';
import {FlowScopesSchema} from '@jrc/contracts';
const positive=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
// Discovery reflects messaging_channels. Registration and cutover have narrower contracts.
const identity={integrationId:z.uuid(),channelId:z.uuid(),accountId:positive,inboxId:positive};
const target=z.discriminatedUnion('transport',[
 z.strictObject({...identity,transport:z.literal('CENTRAL_TRANSPORT'),provider:z.null()}),
 z.strictObject({...identity,transport:z.literal('BROKER_TRANSPORT'),provider:z.enum(['BAILEYS','META'])}),
]);
export const NativeContextQuerySchema=z.strictObject({cursor:z.uuid().optional(),limit:z.coerce.number().int().min(1).max(100).default(100)});
export const NativeContextResponseSchema=z.strictObject({
 credential:z.strictObject({id:z.uuid(),revision:positive,expiresAt:z.iso.datetime(),scopes:FlowScopesSchema}),
 destination:z.strictObject({organizationId:z.uuid(),origin:z.url(),accountId:positive,destinationRevision:positive,accountCredentialVersion:positive}),
 targets:z.array(target).max(100),
 nextCursor:z.uuid().nullable(),
});

export function nativeContextPage(value:unknown,maxBytes:number){
 const page=NativeContextResponseSchema.parse(value);
 if(Buffer.byteLength(JSON.stringify(page))<=maxBytes)return page;
 // Reserve space for a UUID cursor even when the SQL page was the last one.
 let bytes=Buffer.byteLength(JSON.stringify({...page,targets:[],nextCursor:page.targets[0]?.integrationId??null}));
 const targets:typeof page.targets=[];
 for(const item of page.targets){
  bytes+=Buffer.byteLength(JSON.stringify(item))+(targets.length?1:0);
  if(bytes>maxBytes)break;
  targets.push(item);
 }
 const last=targets.at(-1);
 // Leave an indivisible response to the existing HTTP size guard.
 return last?{...page,targets,nextCursor:last.integrationId}:page;
}
