import { it, expect } from "vitest";
import { createOmnichannelSession } from "../../src/modules/messaging/omnichannel.js";
const profiles = ["one", "two"].map((organizationId) => ({
  organizationId,
  inboxId: "office",
  queueId: "q-" + organizationId,
  profileId: "local-" + organizationId,
  botId: "b-" + organizationId,
}));
const scope = {
  inboxId: "office",
  conversationId: "same",
  organizationId: "one",
};
it.each(["whatsapp", "webchat"] as const)(
  "runs isolated %s transfers, including callbacks, without a network",
  async (channel) => {
    const calls: string[] = [];
    const sessions = profiles.map((p) =>
      createOmnichannelSession(
        { ...scope, organizationId: p.organizationId },
        profiles,
        async (d, c) => {
          expect(d.profileId).toBe(p.profileId);
          calls.push(c.method + " " + c.operation);
          if (c.operation === "queues")
            return [{ _id: p.queueId, name: "Local", api_key: "discard" }];
          if (c.operation === "availability")
            return c.serviceObjectId === p.queueId;
          expect(JSON.stringify(c.body)).not.toContain("discard");
          if (c.operation === "start")
            return { accepted: true, sessionId: p.profileId };
          return "ACK";
        },
      ),
    );
    for (const [i, session] of sessions.entries()) {
      const id = profiles[i]!.profileId;
      expect(await session.start(channel, "fixture", [])).toBe("QUEUED");
      expect(await session.start(channel, "fixture", [])).toBe(
        "ALREADY_REQUESTED",
      );
      expect(session.accept(profiles[1 - i]!.profileId)).toBe("IGNORE");
      expect(session.accept(id)).toBe("HUMAN_CONFIRMED");
      expect(await session.client(id, "1", "Olá")).toBe("ACK");
      expect(await session.client(id, "1", "Olá")).toBe("IGNORE");
      expect(session.agent(id, "2", "Resposta")).toMatchObject({
        organizationId: profiles[i]!.organizationId,
        message: "Resposta",
      });
      expect(await session.receipt(id, "1", "sent")).toBe("IGNORE");
      expect(await session.receipt(id, "2", "read")).toBe("ACK");
      expect(session.finish(id)).toBe("RESUME_BOT");
      expect(session.finish(id)).toBe("IGNORE");
    }
    expect(calls).toEqual(
      Array(2)
        .fill([
          "GET queues",
          "GET availability",
          "POST start",
          "POST message",
          "PUT status",
        ])
        .flat(),
    );
  },
);
it("does not treat an HTTP result as human acceptance, or repeat an uncertain POST", async () => {
  for (const [q, available, status] of [
    ["missing", true, "QUEUE_UNAVAILABLE"],
    ["q-one", false, "NO_AGENT"],
    ["q-one", true, "UNCONFIRMED"],
  ] as const) {
    const h = createOmnichannelSession(scope, profiles, async (_, command) =>
      command.operation === "queues"
        ? [{ _id: q, name: "Local" }]
        : command.operation === "availability"
          ? available
          : 200,
    );
    expect(await h.start("whatsapp", "fixture", [])).toBe(status);
    expect(h.status()).toBe("PENDING");
    expect(h.accept("unknown")).toBe("IGNORE");
  }
});
