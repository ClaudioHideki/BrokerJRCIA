import type {AttendanceScope} from '@jrc/contracts';

export function metaInboxClock(
  setting:string|undefined,
  scope:Pick<AttendanceScope,'organizationId'|'channelId'|'integrationId'|'accountId'|'inboxId'>,
  message:{channel_provider:string|null;direction:string;source:string;is_historical:boolean;created_at:Date},
  delayedMirror:boolean,
):{metaReceivedAt?:number}{
  if(!setting||delayedMirror||message.is_historical||message.channel_provider!=='META'||
    message.direction!=='INCOMING'||message.source!=='CONTACT')return {};
  const key=[scope.organizationId,scope.channelId,scope.integrationId,scope.accountId,scope.inboxId].join('/');
  if(setting!==key)return {};
  return {metaReceivedAt:Math.floor(message.created_at.getTime()/1000)};
}

export function clockAttributes(input:{incoming:boolean;metaReceivedAt?:number;delayedMirror?:boolean}){
  if(!input.incoming||input.delayedMirror||input.metaReceivedAt===undefined)return {};
  if(!Number.isSafeInteger(input.metaReceivedAt)||input.metaReceivedAt<=0)throw Error('META_INVALID_INBOUND_TIMESTAMP');
  return {jrc_meta_clock_version:1,jrc_meta_received_at:input.metaReceivedAt};
}
