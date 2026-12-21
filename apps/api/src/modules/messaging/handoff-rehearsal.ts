// Local rehearsal only. No transport, credentials or customer payloads.
type Scope = {
  organizationId: string;
  inboxId: string;
  conversationId: string;
};
type Route = { organizationId: string; inboxId: string; queueId: string };
type Signal = Scope & { sessionId: string } & (
    | { type: "ACCEPT" | "CLOSE" }
    | { type: "CLIENT" | "AGENT"; messageId: string }
  );
export function rehearseHandoff(scope: Scope, routes: Route[]) {
  const matches = routes.filter(
    (r) =>
      r.organizationId === scope.organizationId && r.inboxId === scope.inboxId,
  );
  if (
    matches.length !== 1 ||
    !matches[0]?.queueId.trim() ||
    !scope.conversationId.trim()
  )
    throw Error("HANDOFF_ROUTE_UNAVAILABLE");
  const queueId = matches[0].queueId;
  let sessionId: string | undefined;
  let state: "PENDING" | "QUEUED" | "ACTIVE" | "CLOSED" = "PENDING";
  const seen = new Map<string, "AGENT" | "CLIENT">();
  return {
    queueId,
    status: () => state,
    hasAgentMessage: (session: string, id: string) =>
      Boolean(sessionId) && sessionId === session && seen.get(id) === "AGENT",
    queued(id: string, queue: string) {
      if (state !== "PENDING" || queue !== queueId || !id.trim()) return false;
      sessionId = id;
      state = "QUEUED";
      return true;
    },
    receive(event: Signal) {
      if (
        state === "CLOSED" ||
        !sessionId ||
        event.sessionId !== sessionId ||
        event.conversationId !== scope.conversationId ||
        event.organizationId !== scope.organizationId ||
        event.inboxId !== scope.inboxId
      )
        return "IGNORE";
      if (event.type === "CLOSE") {
        state = "CLOSED";
        return "RESUME_BOT";
      }
      if (event.type === "ACCEPT" && state === "QUEUED") {
        state = "ACTIVE";
        return "HUMAN_CONFIRMED";
      }
      if (
        state !== "ACTIVE" ||
        !("messageId" in event) ||
        !event.messageId.trim() ||
        seen.has(event.messageId)
      )
        return "IGNORE";
      seen.set(event.messageId, event.type);
      return event.type === "CLIENT" ? "TO_AGENT" : "TO_CLIENT";
    },
  };
}
