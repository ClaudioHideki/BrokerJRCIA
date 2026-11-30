import { z } from 'zod';

const greeting = z.object({
  message_type: z.union([z.literal('template'), z.literal(3)]),
  content_type: z.literal('text'),
  content: z.string().min(1).max(4096),
  private: z.literal(false),
  sender: z.null().optional(),
  attachments: z.array(z.never()).optional(),
  content_attributes: z.record(z.string(), z.unknown()).optional(),
});

export function nativeGreetingEnabled(integrationId: string) {
  return process.env.CHATWOOT_NATIVE_GREETING_INTEGRATIONS?.split(',').some(id => id.trim() === integrationId) === true;
}

export function nativeGreetingText(raw: unknown): string | undefined {
  const parsed = greeting.safeParse(raw);
  if (!parsed.success || Object.keys(parsed.data.content_attributes ?? {}).length > 0) return undefined;
  return parsed.data.content;
}
