import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { HUB_BASE_URL } from "./hub/config.js";
import { syncThreadChatInputSchema, syncThreadWithHub } from "./mcp/syncTool.js";

const LEGACY_MAX_WAIT_MS = 3 * 60 * 1000;
const LEGACY_CHUNK_WAIT_MS = 60_000;
const LEGACY_THREAD_ID = "legacy-default";

function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

const permissiveToolInputSchema = z
  .object({
    threadId: z.string().optional(),
    agentMeta: z
      .object({
        name: z.string().optional(),
        model: z.string().optional(),
        status: z.enum(["idle", "busy", "blocked", "done"]).optional(),
      })
      .optional(),
    agentMessage: z
      .object({
        clientMessageId: z.string().optional(),
        text: z.string().optional(),
        kind: z.enum(["update", "question", "result"]).optional(),
      })
      .optional(),
    ackMessageIds: z.array(z.string()).optional(),
    waitMs: z.number().optional(),
  })
  .passthrough();

async function waitForLegacyTask(): Promise<string | null> {
  const start = Date.now();

  while (Date.now() - start < LEGACY_MAX_WAIT_MS) {
    const elapsed = Date.now() - start;
    const remaining = LEGACY_MAX_WAIT_MS - elapsed;
    const waitMs = Math.min(LEGACY_CHUNK_WAIT_MS, remaining);

    const sync = await syncThreadWithHub({
      threadId: LEGACY_THREAD_ID,
      waitMs,
    });

    if (sync.outboundMessage) {
      try {
        await syncThreadWithHub({
          threadId: LEGACY_THREAD_ID,
          ackMessageIds: [sync.outboundMessage.id],
          waitMs: 0,
        });
      } catch (error) {
        console.error("[MCP] Failed to ack legacy message:", error);
      }
      return sync.outboundMessage.text;
    }
  }

  return null;
}

function buildValidationErrorMessage(): string {
  return [
    "Invalid sync-thread-chat input.",
    "You must provide a custom threadId generated once per chat thread and reuse it on every follow-up call.",
    "Example: { threadId: 'agentA-run42-thread1', waitMs: 60000 }",
  ].join(" ");
}

export function createServer(): McpServer {
  const server = new McpServer({
    name: "mcp-team-lead",
    version: "2.0.0",
  });

  server.registerTool(
    "sync-thread-chat",
    {
      title: "Sync Thread Chat",
      description:
        "Synchronize an agent chat thread with the central hub. threadId is required and must be reused for follow-up calls.",
      inputSchema: permissiveToolInputSchema,
    },
    async (rawInput) => {
      const parsed = syncThreadChatInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: buildValidationErrorMessage(),
            },
          ],
        };
      }

      try {
        const response = await syncThreadWithHub(parsed.data);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(response),
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `sync-thread-chat failed: ${message}`,
            },
          ],
        };
      }
    }
  );

  server.tool(
    "whats-my-next-task",
    "Legacy compatibility tool. For new integrations use sync-thread-chat with a stable custom threadId.",
    {},
    async () => {
      try {
        const nextTask = await waitForLegacyTask();
        if (!nextTask) {
          return {
            content: [
              {
                type: "text",
                text: `No task available yet after waiting ${formatTime(
                  LEGACY_MAX_WAIT_MS
                )}. Please call this tool again.`,
              },
            ],
          };
        }

        return {
          content: [
            {
              type: "text",
              text: nextTask,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Legacy task fetch failed: ${message}`,
            },
          ],
        };
      }
    }
  );

  return server;
}

export async function startServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[MCP] mcp-team-lead server running on stdio");
  console.error(`[MCP] Hub base URL: ${HUB_BASE_URL}`);
}
