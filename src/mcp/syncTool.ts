import { z } from "zod";
import { HUB_BASE_URL, INTERNAL_TOKEN } from "../hub/config.js";
import { THREAD_STATUSES } from "../hub/types.js";
import type { SyncThreadChatInput, SyncThreadChatResponse } from "../hub/types.js";

export const syncThreadChatInputSchema = z
  .object({
    threadId: z.string().trim().min(1).max(128),
    agentMeta: z
      .object({
        name: z.string().trim().min(1).max(256).optional(),
        model: z.string().trim().min(1).max(256).optional(),
        status: z.enum(THREAD_STATUSES).optional(),
      })
      .optional(),
    agentMessage: z
      .object({
        clientMessageId: z.string().trim().min(1).max(256),
        text: z.string().trim().min(1).max(20_000),
        kind: z.enum(["update", "question", "result"]).optional(),
      })
      .optional(),
    ackMessageIds: z.array(z.string().trim().min(1).max(256)).max(200).optional(),
    waitMs: z.number().int().min(0).max(60_000).optional(),
  })
  .strict();

const syncThreadChatResponseSchema = z.object({
  thread: z.object({
    id: z.string(),
    name: z.string().nullable(),
    model: z.string().nullable(),
    status: z.enum(THREAD_STATUSES),
    updatedAt: z.string(),
  }),
  outboundMessage: z
    .object({
      id: z.string(),
      text: z.string(),
      kind: z.enum(["task", "followup", "note"]),
      priority: z.enum(["low", "normal", "high"]),
      createdAt: z.string(),
    })
    .optional(),
  serverTime: z.string(),
});

function getHubBaseUrl(): string {
  return HUB_BASE_URL.endsWith("/") ? HUB_BASE_URL.slice(0, -1) : HUB_BASE_URL;
}

function getInternalToken(): string {
  return INTERNAL_TOKEN;
}

export async function syncThreadWithHub(input: SyncThreadChatInput): Promise<SyncThreadChatResponse> {
  const parsedInput = syncThreadChatInputSchema.parse(input);
  const timeoutMs = Math.max(parsedInput.waitMs ?? 60_000, 1_000) + 5_000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${getHubBaseUrl()}/internal/agent/sync`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${getInternalToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parsedInput),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Hub sync failed (${response.status}): ${errorText}`);
    }

    const json = await response.json();
    return syncThreadChatResponseSchema.parse(json);
  } finally {
    clearTimeout(timeout);
  }
}
