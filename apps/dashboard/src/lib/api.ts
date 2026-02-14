import type { MessagePriority, ThreadListItem, ThreadMessageListItem } from "@/types";

const hubBaseUrl = "http://127.0.0.1:8787";
const adminToken = "loop-local-admin-token";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${hubBaseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${adminToken}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Request failed (${response.status}): ${text}`);
  }
  return (await response.json()) as T;
}

export function getHubWsUrl(): string {
  const tokenParam = adminToken ? `?token=${encodeURIComponent(adminToken)}` : "";
  if (hubBaseUrl.startsWith("https://")) {
    return hubBaseUrl.replace("https://", "wss://") + `/ws${tokenParam}`;
  }
  return hubBaseUrl.replace("http://", "ws://") + `/ws${tokenParam}`;
}

export async function fetchThreads(cursor?: string, limit = 100): Promise<{
  threads: ThreadListItem[];
  nextCursor: string | null;
  serverTime: string;
}> {
  const params = new URLSearchParams();
  if (cursor) {
    params.set("cursor", cursor);
  }
  params.set("limit", String(limit));
  return requestJson(`/api/threads?${params.toString()}`, { method: "GET" });
}

export async function fetchThreadMessages(
  threadId: string,
  cursor?: string,
  limit = 200
): Promise<{
  messages: ThreadMessageListItem[];
  nextCursor: string | null;
  serverTime: string;
}> {
  const params = new URLSearchParams();
  if (cursor) {
    params.set("cursor", cursor);
  }
  params.set("limit", String(limit));
  return requestJson(`/api/threads/${encodeURIComponent(threadId)}/messages?${params.toString()}`, {
    method: "GET",
  });
}

export async function sendThreadMessage(input: {
  threadId: string;
  text: string;
  kind: "task" | "followup" | "note";
  priority: MessagePriority;
}): Promise<{ message: ThreadMessageListItem; serverTime: string }> {
  return requestJson(`/api/threads/${encodeURIComponent(input.threadId)}/messages`, {
    method: "POST",
    body: JSON.stringify({
      text: input.text,
      kind: input.kind,
      priority: input.priority,
    }),
  });
}

export async function markThreadRead(input: {
  threadId: string;
  lastReadMessageId?: string | null;
}): Promise<{
  thread: {
    id: string;
    name: string | null;
    model: string | null;
    status: string;
    updatedAt: string;
    lastReadMessageId: string | null;
  };
  serverTime: string;
}> {
  return requestJson(`/api/threads/${encodeURIComponent(input.threadId)}/read`, {
    method: "POST",
    body: JSON.stringify({
      lastReadMessageId: input.lastReadMessageId ?? null,
    }),
  });
}

export async function deleteThread(threadId: string): Promise<{
  threadId: string;
  terminatedAt: string;
  serverTime: string;
}> {
  return requestJson(`/api/threads/${encodeURIComponent(threadId)}`, {
    method: "DELETE",
  });
}
