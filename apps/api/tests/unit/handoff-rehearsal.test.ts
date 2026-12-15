import { expect, it } from "vitest";
import { rehearseHandoff } from "../../src/modules/messaging/handoff-rehearsal.js";
const scope = { organizationId: "grupo", inboxId: "a", conversationId: "c" };
const route = { ...scope, queueId: "local" };
const session = { ...scope, sessionId: "s" };
it("does not guess a queue from another tenant or inbox, or resolve ambiguity", () => {
  for (const routes of [
    [],
    [{ ...route, inboxId: "b" }],
    [{ ...route, organizationId: "b" }],
    [route, route],
  ])
    expect(() => rehearseHandoff(scope, routes)).toThrow(
      "HANDOFF_ROUTE_UNAVAILABLE",
    );
});
it("separates queue and agent confirmation, prevents echoes and stale delivery after return", () => {
  const h = rehearseHandoff(scope, [route]);
  expect(h.queued("s", "wrong")).toBe(false);
  expect(h.status()).toBe("PENDING");
  expect(h.queued("s", "local")).toBe(true);
  expect(h.status()).toBe("QUEUED");
  const client = { ...session, type: "CLIENT" as const, messageId: "m" };
  expect(h.receive(client)).toBe("IGNORE");
  for (const change of [
    { sessionId: "old" },
    { organizationId: "b" },
    { inboxId: "b" },
    { conversationId: "old" },
  ])
    expect(h.receive({ ...session, ...change, type: "ACCEPT" })).toBe("IGNORE");
  expect(h.receive({ ...session, type: "ACCEPT" })).toBe("HUMAN_CONFIRMED");
  expect(h.receive(client)).toBe("TO_AGENT");
  expect(h.receive({ ...client, type: "AGENT" })).toBe("IGNORE");
  expect(h.receive({ ...client, type: "AGENT", messageId: "reply" })).toBe(
    "TO_CLIENT",
  );
  expect(h.receive({ ...session, type: "CLOSE" })).toBe("RESUME_BOT");
  expect(h.receive({ ...session, type: "CLOSE" })).toBe("IGNORE");
  expect(h.receive({ ...client, messageId: "late" })).toBe("IGNORE");
});
