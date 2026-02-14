import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getHubWsUrl } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import type { HubWsEvent, ThreadListItem, ThreadMessageListItem } from "@/types";

interface ThreadsQueryData {
  threads: ThreadListItem[];
  nextCursor: string | null;
  serverTime: string;
}

interface MessagesQueryData {
  messages: ThreadMessageListItem[];
  nextCursor: string | null;
  serverTime: string;
}

function upsertThread(existing: ThreadListItem[], incoming: ThreadListItem): ThreadListItem[] {
  const without = existing.filter((thread) => thread.id !== incoming.id);
  return [incoming, ...without].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function upsertMessage(existing: ThreadMessageListItem[], incoming: ThreadMessageListItem): ThreadMessageListItem[] {
  const deduped = existing.filter((message) => message.id !== incoming.id);
  deduped.push(incoming);
  deduped.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return deduped;
}

export function useHubRealtime(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    let websocket: WebSocket | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let retryDelayMs = 1_000;
    let disposed = false;

    const connect = () => {
      if (disposed) {
        return;
      }

      websocket = new WebSocket(getHubWsUrl());
      websocket.onopen = () => {
        retryDelayMs = 1_000;
      };

      websocket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as HubWsEvent;
          if (parsed.type === "thread.updated") {
            queryClient.setQueryData<ThreadsQueryData>(queryKeys.threads, (current) => {
              if (!current) {
                return current;
              }
              return {
                ...current,
                threads: upsertThread(current.threads, parsed.payload.thread),
                serverTime: new Date().toISOString(),
              };
            });
            return;
          }

          if (parsed.type === "message.created") {
            queryClient.setQueryData<MessagesQueryData>(
              queryKeys.messages(parsed.payload.message.threadId),
              (current) => {
                if (!current) {
                  return current;
                }
                return {
                  ...current,
                  messages: upsertMessage(current.messages, parsed.payload.message),
                  serverTime: new Date().toISOString(),
                };
              }
            );
            return;
          }

          if (parsed.type === "thread.deleted") {
            queryClient.setQueryData<ThreadsQueryData>(queryKeys.threads, (current) => {
              if (!current) {
                return current;
              }
              return {
                ...current,
                threads: current.threads.filter((thread) => thread.id !== parsed.payload.threadId),
                serverTime: new Date().toISOString(),
              };
            });
            queryClient.removeQueries({ queryKey: queryKeys.messages(parsed.payload.threadId) });
            return;
          }

          if (parsed.type === "message.status_changed") {
            queryClient.setQueryData<MessagesQueryData>(
              queryKeys.messages(parsed.payload.threadId),
              (current) => {
                if (!current) {
                  return current;
                }
                return {
                  ...current,
                  messages: current.messages.map((message) =>
                    message.id === parsed.payload.messageId
                      ? {
                          ...message,
                          deliveryStatus: parsed.payload.deliveryStatus,
                          updatedAt: parsed.payload.updatedAt,
                        }
                      : message
                  ),
                  serverTime: new Date().toISOString(),
                };
              }
            );
            return;
          }

          if (parsed.type === "thread.read_updated") {
            queryClient.invalidateQueries({ queryKey: queryKeys.threads });
          }
        } catch (error) {
          console.error("[dashboard] Failed to parse WS message:", error);
        }
      };

      websocket.onclose = () => {
        if (disposed) {
          return;
        }
        reconnectTimeout = setTimeout(connect, retryDelayMs);
        retryDelayMs = Math.min(Math.floor(retryDelayMs * 1.6), 10_000);
      };

      websocket.onerror = () => {
        websocket?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
      websocket?.close();
    };
  }, [queryClient]);
}
