import { z } from "zod";
import { getHubConfig, type HubConfig } from "./config.js";
import { openHubDatabase } from "./db.js";
import { HubEvents, type WsData } from "./events.js";
import { HubRepository } from "./repositories.js";
import {
  MESSAGE_PRIORITIES,
  OUTBOUND_MESSAGE_KINDS,
  THREAD_STATUSES,
  type DeliveryStatus,
  type HubWsEvent,
  type SyncThreadChatInput,
  type SyncThreadChatResponse,
  type ThreadMessageListItem,
} from "./types.js";

const MAX_WAIT_MS = 60_000;
const DEFAULT_WAIT_MS = 60_000;

const syncThreadInputSchema = z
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
    waitMs: z.number().int().min(0).max(MAX_WAIT_MS).optional(),
  })
  .strict();

const createMessageSchema = z
  .object({
    text: z.string().trim().min(1).max(20_000),
    kind: z.enum(OUTBOUND_MESSAGE_KINDS),
    priority: z.enum(MESSAGE_PRIORITIES).default("normal"),
  })
  .strict();

const markReadSchema = z
  .object({
    lastReadMessageId: z.string().trim().min(1).max(256).nullable().optional(),
  })
  .strict();

function getBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(" ");
  if (!scheme || !token) {
    return null;
  }
  if (scheme.toLowerCase() !== "bearer") {
    return null;
  }
  return token.trim() || null;
}

function isAuthorized(req: Request, token: string): boolean {
  return getBearerToken(req) === token;
}

function isWsAuthorized(req: Request, token: string, url: URL): boolean {
  if (isAuthorized(req, token)) {
    return true;
  }
  const queryToken = url.searchParams.get("token");
  return queryToken === token;
}

function resolveCorsOrigin(req: Request, config: HubConfig): string | null {
  const origin = req.headers.get("origin");
  if (!origin) {
    return null;
  }
  if (config.corsOrigins.includes("*")) {
    return origin;
  }
  return config.corsOrigins.includes(origin) ? origin : null;
}

function withCorsHeaders(req: Request, config: HubConfig, headers?: HeadersInit): Headers {
  const result = new Headers(headers);
  const origin = resolveCorsOrigin(req, config);
  if (origin) {
    result.set("Access-Control-Allow-Origin", origin);
    result.set("Vary", "Origin");
  }
  result.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  result.set("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  return result;
}

function jsonResponse(
  req: Request,
  config: HubConfig,
  status: number,
  payload: unknown,
  headers?: HeadersInit
): Response {
  const finalHeaders = withCorsHeaders(req, config, headers);
  finalHeaders.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(payload), { status, headers: finalHeaders });
}

function textResponse(
  req: Request,
  config: HubConfig,
  status: number,
  text: string,
  headers?: HeadersInit
): Response {
  const finalHeaders = withCorsHeaders(req, config, headers);
  finalHeaders.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(text, { status, headers: finalHeaders });
}

function parseLimit(raw: string | null, fallback: number, max: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(parsed, max);
}

function mapStatusEvent(message: ThreadMessageListItem, deliveryStatus: DeliveryStatus): HubWsEvent {
  return {
    type: "message.status_changed",
    payload: {
      messageId: message.id,
      threadId: message.threadId,
      deliveryStatus,
      updatedAt: message.updatedAt,
    },
  };
}

function buildTerminationResponse(threadId: string, terminatedAt: string): SyncThreadChatResponse {
  return {
    thread: {
      id: threadId,
      name: null,
      model: null,
      status: "done",
      updatedAt: terminatedAt,
    },
    outboundMessage: {
      id: `terminated-${threadId}`,
      text: "STOP_LOOP: This conversation was deleted by operator. End the loop immediately.",
      kind: "note",
      priority: "high",
      createdAt: terminatedAt,
    },
    serverTime: new Date().toISOString(),
  };
}

async function readJsonBody(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text || text.trim() === "") {
    return {};
  }
  return JSON.parse(text);
}

export function startHubServer(): void {
  const config = getHubConfig();
  const db = openHubDatabase(config.dbPath);
  const repo = new HubRepository(db);
  const events = new HubEvents();

  const emitThreadUpdated = (threadId: string) => {
    const thread = repo.getThreadListItem(threadId);
    if (!thread) {
      return;
    }
    events.broadcast({
      type: "thread.updated",
      payload: { thread },
    });
  };

  const server = Bun.serve<WsData>({
    hostname: config.host,
    port: config.port,
    websocket: {
      open(ws) {
        events.registerSocket(ws);
      },
      close(ws) {
        events.unregisterSocket(ws);
      },
      message() {
        // One-way server events only.
      },
    },
    async fetch(req, bunServer) {
      const url = new URL(req.url);
      const pathname = url.pathname;

      if (req.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: withCorsHeaders(req, config),
        });
      }

      if (pathname === "/api/health" && req.method === "GET") {
        return jsonResponse(req, config, 200, {
          status: "ok",
          serverTime: new Date().toISOString(),
        });
      }

      if (pathname === "/ws" && req.method === "GET") {
        if (!isWsAuthorized(req, config.adminToken, url)) {
          return jsonResponse(req, config, 401, { error: "Unauthorized" });
        }
        const upgraded = bunServer.upgrade(req, { data: { authenticated: true } });
        if (!upgraded) {
          return jsonResponse(req, config, 500, { error: "WebSocket upgrade failed" });
        }
        return;
      }

      if (pathname === "/internal/agent/sync" && req.method === "POST") {
        if (!isAuthorized(req, config.internalToken)) {
          return jsonResponse(req, config, 401, {
            error: "Unauthorized",
            message: "Missing or invalid internal token.",
          });
        }

        let parsedBody: unknown;
        try {
          parsedBody = await readJsonBody(req);
        } catch {
          return jsonResponse(req, config, 400, {
            error: "Invalid JSON body.",
          });
        }

        const parsed = syncThreadInputSchema.safeParse(parsedBody);
        if (!parsed.success) {
          return jsonResponse(req, config, 400, {
            error: "Invalid sync-thread-chat payload.",
            message:
              "threadId is required. Generate a stable custom thread ID once and reuse it for this chat thread.",
            issues: parsed.error.issues,
          });
        }

        const payload: SyncThreadChatInput = parsed.data;
        const waitMs = payload.waitMs ?? DEFAULT_WAIT_MS;
        const terminated = repo.getTermination(payload.threadId);
        if (terminated) {
          return jsonResponse(
            req,
            config,
            200,
            buildTerminationResponse(terminated.threadId, terminated.terminatedAt)
          );
        }

        repo.upsertThread(payload.threadId, payload.agentMeta);
        emitThreadUpdated(payload.threadId);

        if (payload.agentMessage) {
          const inbound = repo.addAgentMessage(payload.threadId, payload.agentMessage);
          if (inbound.inserted && inbound.message) {
            events.broadcast({
              type: "message.created",
              payload: { message: inbound.message },
            });
            emitThreadUpdated(payload.threadId);
          }
        }

        if (payload.ackMessageIds && payload.ackMessageIds.length > 0) {
          const acked = repo.ackOutboundMessages(payload.threadId, payload.ackMessageIds);
          for (const ackedMessage of acked) {
            events.broadcast(mapStatusEvent(ackedMessage, "acked"));
          }
          if (acked.length > 0) {
            emitThreadUpdated(payload.threadId);
          }
        }

        const requeued = repo.requeueExpiredInflightMessages(payload.threadId);
        for (const requeuedMessage of requeued) {
          events.broadcast(mapStatusEvent(requeuedMessage, "queued"));
        }
        if (requeued.length > 0) {
          emitThreadUpdated(payload.threadId);
        }

        let claimed = repo.claimNextOutboundMessage(payload.threadId, config.outboundLeaseMs);
        if (!claimed && waitMs > 0) {
          const deadline = Date.now() + waitMs;
          while (!claimed && Date.now() < deadline) {
            const terminatedDuringWait = repo.getTermination(payload.threadId);
            if (terminatedDuringWait) {
              return jsonResponse(
                req,
                config,
                200,
                buildTerminationResponse(payload.threadId, terminatedDuringWait.terminatedAt)
              );
            }

            const remainingMs = deadline - Date.now();
            const waitSliceMs = Math.min(remainingMs, 1_000);
            await events.waitForThreadSignal(payload.threadId, waitSliceMs);
            const requeuedAfterWait = repo.requeueExpiredInflightMessages(payload.threadId);
            for (const requeuedMessage of requeuedAfterWait) {
              events.broadcast(mapStatusEvent(requeuedMessage, "queued"));
            }
            const terminatedAfterSignal = repo.getTermination(payload.threadId);
            if (terminatedAfterSignal) {
              return jsonResponse(
                req,
                config,
                200,
                buildTerminationResponse(payload.threadId, terminatedAfterSignal.terminatedAt)
              );
            }
            claimed = repo.claimNextOutboundMessage(payload.threadId, config.outboundLeaseMs);
          }
        }

        if (claimed) {
          events.broadcast(mapStatusEvent(claimed.message, "inflight"));
          emitThreadUpdated(payload.threadId);
        }

        const thread = repo.getThread(payload.threadId);
        if (!thread) {
          return jsonResponse(req, config, 500, {
            error: "Thread not found after sync.",
          });
        }

        const response: SyncThreadChatResponse = {
          thread: {
            id: thread.id,
            name: thread.name,
            model: thread.model,
            status: thread.status,
            updatedAt: thread.updatedAt,
          },
          serverTime: new Date().toISOString(),
        };

        if (claimed) {
          response.outboundMessage = {
            id: claimed.message.id,
            text: claimed.message.text,
            kind: claimed.message.kind as "task" | "followup" | "note",
            priority: claimed.message.priority,
            createdAt: claimed.message.createdAt,
          };
        }

        return jsonResponse(req, config, 200, response);
      }

      if (pathname === "/api/threads" && req.method === "GET") {
        if (!isAuthorized(req, config.adminToken)) {
          return jsonResponse(req, config, 401, { error: "Unauthorized" });
        }
        const cursor = url.searchParams.get("cursor");
        const limit = parseLimit(url.searchParams.get("limit"), 50, 100);
        const result = repo.listThreads(cursor, limit);
        return jsonResponse(req, config, 200, {
          threads: result.items,
          nextCursor: result.nextCursor,
          serverTime: new Date().toISOString(),
        });
      }

      const threadMessagesMatch = pathname.match(/^\/api\/threads\/([^/]+)\/messages$/);
      if (threadMessagesMatch && req.method === "GET") {
        if (!isAuthorized(req, config.adminToken)) {
          return jsonResponse(req, config, 401, { error: "Unauthorized" });
        }
        const threadId = decodeURIComponent(threadMessagesMatch[1]);
        const cursor = url.searchParams.get("cursor");
        const limit = parseLimit(url.searchParams.get("limit"), 100, 200);
        const result = repo.listMessages(threadId, cursor, limit);
        return jsonResponse(req, config, 200, {
          messages: result.items,
          nextCursor: result.nextCursor,
          serverTime: new Date().toISOString(),
        });
      }

      if (threadMessagesMatch && req.method === "POST") {
        if (!isAuthorized(req, config.adminToken)) {
          return jsonResponse(req, config, 401, { error: "Unauthorized" });
        }

        let body: unknown;
        try {
          body = await readJsonBody(req);
        } catch {
          return jsonResponse(req, config, 400, { error: "Invalid JSON body." });
        }

        const parsed = createMessageSchema.safeParse(body);
        if (!parsed.success) {
          return jsonResponse(req, config, 400, {
            error: "Invalid message payload.",
            issues: parsed.error.issues,
          });
        }

        const threadId = decodeURIComponent(threadMessagesMatch[1]);
        const message = repo.createOutboundMessage({
          threadId,
          text: parsed.data.text,
          kind: parsed.data.kind,
          priority: parsed.data.priority,
        });

        events.broadcast({
          type: "message.created",
          payload: { message },
        });
        emitThreadUpdated(threadId);
        events.signalThread(threadId);

        return jsonResponse(req, config, 201, {
          message,
          serverTime: new Date().toISOString(),
        });
      }

      const threadReadMatch = pathname.match(/^\/api\/threads\/([^/]+)\/read$/);
      if (threadReadMatch && req.method === "POST") {
        if (!isAuthorized(req, config.adminToken)) {
          return jsonResponse(req, config, 401, { error: "Unauthorized" });
        }

        let body: unknown;
        try {
          body = await readJsonBody(req);
        } catch {
          return jsonResponse(req, config, 400, { error: "Invalid JSON body." });
        }

        const parsed = markReadSchema.safeParse(body);
        if (!parsed.success) {
          return jsonResponse(req, config, 400, {
            error: "Invalid read payload.",
            issues: parsed.error.issues,
          });
        }

        const threadId = decodeURIComponent(threadReadMatch[1]);
        const thread = repo.markThreadRead(threadId, parsed.data.lastReadMessageId ?? null);
        if (!thread) {
          return jsonResponse(req, config, 404, { error: "Thread not found." });
        }

        events.broadcast({
          type: "thread.read_updated",
          payload: {
            threadId,
            lastReadMessageId: thread.lastReadMessageId,
          },
        });

        return jsonResponse(req, config, 200, {
          thread: {
            id: thread.id,
            name: thread.name,
            model: thread.model,
            status: thread.status,
            updatedAt: thread.updatedAt,
            lastReadMessageId: thread.lastReadMessageId,
          },
          serverTime: new Date().toISOString(),
        });
      }

      const threadDeleteMatch = pathname.match(/^\/api\/threads\/([^/]+)$/);
      if (threadDeleteMatch && req.method === "DELETE") {
        if (!isAuthorized(req, config.adminToken)) {
          return jsonResponse(req, config, 401, { error: "Unauthorized" });
        }

        const threadId = decodeURIComponent(threadDeleteMatch[1]);
        const terminated = repo.terminateThread(threadId);

        events.broadcast({
          type: "thread.deleted",
          payload: {
            threadId: terminated.threadId,
            terminatedAt: terminated.terminatedAt,
          },
        });
        events.signalThread(threadId);

        return jsonResponse(req, config, 200, {
          threadId: terminated.threadId,
          terminatedAt: terminated.terminatedAt,
          serverTime: new Date().toISOString(),
        });
      }

      return textResponse(req, config, 404, "Not Found");
    },
    error(error) {
      console.error("[HUB] Server error:", error);
      return new Response("Internal Server Error", { status: 500 });
    },
  });

  console.error(`[HUB] Listening on http://${server.hostname}:${server.port}`);
  console.error(`[HUB] Database path: ${config.dbPath}`);
}
