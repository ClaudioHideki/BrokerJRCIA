import { z } from "zod";
import { rehearseHandoff } from "./handoff-rehearsal.js";

type Scope = {
  organizationId: string;
  inboxId: string;
  conversationId: string;
};
type Destination = Pick<Scope, "organizationId" | "inboxId"> & {
  profileId: string;
  botId: string;
  queueId: string;
};
type Command =
  | { operation: "queues"; method: "GET" }
  | { operation: "availability"; method: "GET"; serviceObjectId: string }
  | {
      operation: "start" | "message";
      method: "POST";
      body: Record<string, unknown>;
    }
  | { operation: "status"; method: "PUT"; body: Record<string, unknown> };
type Exchange = (
  destination: Readonly<Destination>,
  command: Command,
) => Promise<unknown>;
const queueSchema = z
  .array(z.object({ _id: z.string().min(1), name: z.string().min(1) }))
  .max(500);
const accepted = z.object({
  accepted: z.literal(true),
  sessionId: z.string().min(1),
});
const text = z.string().trim().min(1).max(4096);
const history = z
  .array(
    z.strictObject({
      id_message: z.string().min(1),
      bot: z.boolean(),
      message: text,
      type: z.literal("Text"),
      status: z.enum(["delivered", "read"]),
      when: z.iso.datetime(),
    }),
  )
  .max(50);

// Internal contract. The transport must authenticate and normalize provider acknowledgments.
// Scope and profile come from trusted server configuration. No user-provided destination URL.
export function createOmnichannelSession(
  scope: Scope,
  profiles: Destination[],
  exchange: Exchange,
) {
  const state = rehearseHandoff(scope, profiles);
  const profile = Object.freeze({
    ...profiles.find(
      (p) =>
        p.organizationId === scope.organizationId &&
        p.inboxId === scope.inboxId,
    )!,
  });
  if (!profile.profileId.trim() || !profile.botId.trim())
    throw Error("INVALID_PROFILE");
  const common = { id: scope.conversationId, id_bot: profile.botId };
  let started = false;
  const now = () => new Date().toISOString();
  return {
    status: state.status,
    async start(
      channel: "whatsapp" | "webchat",
      contact: string,
      prior: unknown,
    ) {
      if (started) return "ALREADY_REQUESTED";
      const body = {
        ...common,
        channel,
        contact: text.parse(contact),
        histories: history.parse(prior),
        when: now(),
      };
      started = true;
      const queues = queueSchema.parse(
        await exchange(profile, { operation: "queues", method: "GET" }),
      );
      if (queues.filter((q) => q._id === profile.queueId).length !== 1)
        return "QUEUE_UNAVAILABLE";
      const available = await exchange(profile, {
        operation: "availability",
        method: "GET",
        serviceObjectId: profile.queueId,
      });
      if (available !== true) return "NO_AGENT";
      const result = accepted.safeParse(
        await exchange(profile, { operation: "start", method: "POST", body }),
      );
      if (
        !result.success ||
        !state.queued(result.data.sessionId, profile.queueId)
      )
        return "UNCONFIRMED";
      return "QUEUED";
    },
    // Only after the adapter verifies the caller and resolves the session.
    accept(sessionId: string) {
      return state.receive({ ...scope, type: "ACCEPT", sessionId });
    },
    async client(sessionId: string, messageId: string, value: string) {
      const message = text.parse(value);
      if (
        state.receive({ ...scope, sessionId, messageId, type: "CLIENT" }) !==
        "TO_AGENT"
      )
        return "IGNORE";
      return exchange(profile, {
        operation: "message",
        method: "POST",
        body: {
          ...common,
          id_message: messageId,
          message,
          type: "Text",
          when: now(),
        },
      });
    },
    agent(sessionId: string, messageId: string, value: string) {
      const message = text.parse(value);
      return state.receive({
        ...scope,
        sessionId,
        messageId,
        type: "AGENT",
      }) === "TO_CLIENT"
        ? { ...scope, messageId, message }
        : null;
    },
    finish(sessionId: string) {
      return state.receive({ ...scope, sessionId, type: "CLOSE" });
    },
    async receipt(
      sessionId: string,
      messageId: string,
      status: "sent" | "delivered" | "read" | "failed",
    ) {
      if (!state.hasAgentMessage(sessionId, messageId)) return "IGNORE";
      return exchange(profile, {
        operation: "status",
        method: "PUT",
        body: { ...common, id_message: messageId, status, when: now() },
      });
    },
  };
}
