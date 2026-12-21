import { randomUUID } from "node:crypto";
import { AUTOMATION_ORIGIN, FLOW_ORIGIN } from '@jrc/contracts';
import type { createFlowService } from '../flows/service.js';
import type { MetaCloudClient, TypebotClient } from "@jrc/providers";
import type { OrganizationTransaction,TenantTransaction } from "../../db/tenant-transaction.js";
import type { MessagingRepository } from "./repository.js";
import type { MessagingChannel,OutboxClaim } from "./types.js";
import { dispatchClaim, type DispatchPorts } from "./dispatcher.js";
import { runBotTurn } from "./bot-runner.js";
import type { createGroupAutomationRuntime } from '../whatsapp-groups/automation-runtime.js';

export interface MessagingWorkerOptions {
  captureQrBinding?:(channel:MessagingChannel)=>Promise<{assert(tx:TenantTransaction):Promise<void>}|undefined>;
  groupAutomation?: Pick<ReturnType<typeof createGroupAutomationRuntime>, 'dispatchOnce'>;
  automationRuntimeEnabled?:boolean;
  automations?:{settleResolved?(org:string):Promise<number>;route(organizationId:string,event:{channelId:string;conversationId:string;eventKey:string;text:string;payload?:Record<string,unknown>;mediaMessageId?:string}):Promise<unknown>};
  flows?: Pick<ReturnType<typeof createFlowService>,'runTurn'|'settleHandoffs'>;
  prepareMedia?: DispatchPorts["prepareMedia"];
  repository: MessagingRepository;
  transact<T>(
    organizationId: string,
    operation: OrganizationTransaction<T>,
  ): Promise<T>;
  resolveMetaClient(
    channel: MessagingChannel,
  ): Promise<
    Pick<MetaCloudClient, "sendText" | "sendTemplate" | "listTemplates">
  >;
  resolveQrClient?(
    channel: MessagingChannel,claim?:OutboxClaim,
  ): Promise<
    Pick<MetaCloudClient, "sendText" | "sendTemplate" | "listTemplates">
  >;
  resolveTypebotClient(
    originReference: string,
    organizationId: string,
  ): Promise<Pick<TypebotClient, "startChat" | "continueChat">>;
}
export function createMessagingWorker(options: MessagingWorkerOptions) {
  const { repository, transact } = options;
  return {
    async runOnce(organizationId: string, interactiveChannelId?:string): Promise<void> {
      if (!interactiveChannelId) {
        if(repository.recoverQrOutboundObservations)await transact(organizationId,tx=>repository.recoverQrOutboundObservations!(tx,organizationId));
        await options.flows?.settleHandoffs(organizationId);
        await options.automations?.settleResolved?.(organizationId);
        // The same worker/tenant turn dispatches the explicit GROUP recipient.
        // Its durable marker lives in the existing messaging outbox/QR ledger.
        await options.groupAutomation?.dispatchOnce(organizationId);
      }
      const botClaim = await transact(organizationId, (tx) =>
        repository.claimBotTurn(tx, {
          organizationId,
          workerId: randomUUID(),
          now: new Date(),
          leaseMs: 120_000,
          automationRuntimeEnabled:options.automationRuntimeEnabled??true,
          ...(interactiveChannelId?{interactiveChannelId}:{}),
        }),
      );
      if (botClaim) {
        const key = {
          organizationId,
          messageId: botClaim.message.id,
          leaseToken: botClaim.leaseToken,
        };
        const conversation = botClaim.conversation;
        if(conversation.botOriginReference===AUTOMATION_ORIGIN){
          if(options.automations&&['TEXT','MEDIA'].includes(botClaim.message.content.type))try{
            const content=botClaim.message.content;
            await options.automations.route(organizationId,{channelId:botClaim.channel.id,conversationId:conversation.id,eventKey:`message:${botClaim.message.id}`,
              ...(content.type==='MEDIA'?{text:'',mediaMessageId:botClaim.message.id}:{text:content.type==='TEXT'?content.text:'',payload:{messageId:botClaim.message.id}})});
            await transact(organizationId,tx=>repository.completeBotTurn(tx,{...key,sessionId:`automation:${conversation.botPublicId}`,texts:[]}));
          }catch{await transact(organizationId,tx=>repository.failBotTurn(tx,{...key,canonicalErrorCode:'FLOWS_UNAVAILABLE',uncertain:false}));}
          else await transact(organizationId,tx=>repository.failBotTurn(tx,{...key,canonicalErrorCode:'FLOWS_UNAVAILABLE',uncertain:false}));
        }else if (conversation.botOriginReference === FLOW_ORIGIN) {
          if(options.flows && botClaim.message.content.type==='TEXT') await options.flows.runTurn(botClaim);
          else await transact(organizationId,tx=>repository.failBotTurn(tx,{...key,canonicalErrorCode:'FLOWS_UNAVAILABLE',uncertain:false}));
        } else if (
          conversation.botPublicId &&
          conversation.botOriginReference &&
          botClaim.message.content.type === "TEXT"
        ) {
          let client:
            | Pick<TypebotClient, "startChat" | "continueChat">
            | undefined;
          try {
            client = await options.resolveTypebotClient(
              conversation.botOriginReference,
              organizationId,
            );
          } catch {
            await transact(organizationId, (tx) =>
              repository.failBotTurn(tx, {
                ...key,
                canonicalErrorCode: "TYPEBOT_NOT_CONFIGURED",
                uncertain: false,
              }),
            );
          }
          const resolvedClient = client;
          if (resolvedClient)
            await runBotTurn(
              {
                publicId: conversation.botPublicId,
                sessionId: conversation.typebotSessionId,
                text: botClaim.message.content.text,
              },
              {
                startChat: (id, text) => resolvedClient.startChat(id, text),
                continueChat: (id, text) =>
                  resolvedClient.continueChat(id, text),
                async complete(result) {
                  await transact(organizationId, (tx) =>
                    repository.completeBotTurn(tx, {
                      ...key,
                      sessionId: result.sessionId,
                      texts: result.texts,
                    }),
                  );
                },
                async fail(canonicalErrorCode, uncertain) {
                  await transact(organizationId, (tx) =>
                    repository.failBotTurn(tx, {
                      ...key,
                      canonicalErrorCode,
                      uncertain,
                    }),
                  );
                },
              },
            );
        } else
          await transact(organizationId, (tx) =>
            repository.failBotTurn(tx, {
              ...key,
              canonicalErrorCode: "TYPEBOT_NOT_CONFIGURED",
              uncertain: false,
            }),
          );
      }
      // Lease only work that can start immediately; a serial batch can expire before its turn.
      const claims = await transact(organizationId, (tx) =>
        repository.claimOutgoing(tx, {
          organizationId,
          workerId: randomUUID(),
          now: new Date(),
          leaseMs: 120_000,
          limit: 1,
          ...(interactiveChannelId?{interactiveChannelId}:{}),
        }),
      );
      for (const claim of claims) {
        const engine=claim.channel.provider==='BAILEYS'?await options.captureQrBinding?.(claim.channel):undefined;
        await dispatchClaim(claim, {
          ...(options.prepareMedia
            ? { prepareMedia: options.prepareMedia }
            : {}),
          resolveClient: (current) =>
            current.channel.provider === "BAILEYS"
              ? (options.resolveQrClient?.(current.channel,current) ??
                Promise.reject(new Error("QR_CHANNEL_UNAVAILABLE")))
              : options.resolveMetaClient(current.channel),
          async validate(current) {
            const result = await transact(organizationId, (tx) =>
              repository.validateClaim(tx, {
                organizationId,
                messageId: current.message.id,
                leaseToken: current.leaseToken,
              }),
            );
            return result.eligible;
          },
          async complete(current, outcome) {
            await transact(organizationId, async (tx) => {
              if(outcome.state==='SENT')await engine?.assert(tx);
              return repository.completeSend(tx, {
                organizationId,
                messageId: current.message.id,
                leaseToken: current.leaseToken,
                outcome,
              });},
            );
          },
        });
      }
    },
  };
}
