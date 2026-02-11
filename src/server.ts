import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  listTasks,
  getQueuePath,
  checkAndClearWakeSignal,
  type Task,
} from "./queue.js";

const WAKE_SIGNAL_CHECK_MS = 500; // Check for wake signal every 500ms
const PATIENCE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes before sending patience message

// Per-process set of task IDs already delivered to this model.
// Since each MCP connection is a separate stdio process, every
// connected model maintains its own independent seen-set.
const seenTaskIds = new Set<string>();

/**
 * Format milliseconds as a human-readable time string
 */
function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

/**
 * Read the queue and return the first task this process hasn't seen yet.
 * Does NOT remove anything from the queue file.
 */
async function getNextUnseenTask(): Promise<Task | null> {
  const tasks = await listTasks();
  for (const task of tasks) {
    if (!seenTaskIds.has(task.id)) {
      return task;
    }
  }
  return null;
}

/**
 * Wait for an unseen task with a patience timeout.
 * If no new task arrives within PATIENCE_TIMEOUT_MS, returns null
 * so the caller can send a "keep waiting" message back to the model.
 */
async function waitForTask(): Promise<string | null> {
  const waitStart = Date.now();

  // Try to find an unseen task immediately
  const task = await getNextUnseenTask();
  if (task) {
    seenTaskIds.add(task.id);
    console.error(`[MCP] Delivering task: ${task.id}`);
    console.error(`[MCP] Task text: ${task.text}`);
    return task.text;
  }

  // No unseen tasks — enter wait loop with patience timeout
  console.error(`\n[MCP] No new tasks. Waiting up to ${formatTime(PATIENCE_TIMEOUT_MS)} for a task...`);
  console.error(`[MCP] Queue path: ${getQueuePath()}`);
  console.error(`[MCP] Already seen ${seenTaskIds.size} task(s).`);

  while (true) {
    const elapsed = Date.now() - waitStart;

    // If we've been waiting longer than the patience timeout, bail out
    if (elapsed >= PATIENCE_TIMEOUT_MS) {
      console.error(`[MCP] Patience timeout reached (${formatTime(elapsed)}). Sending keep-waiting message.`);
      return null;
    }

    // Check for wake signal (fast path - file existence check)
    if (checkAndClearWakeSignal()) {
      console.error(`[MCP] Wake signal received! Checking for new task...`);
      const newTask = await getNextUnseenTask();
      if (newTask) {
        seenTaskIds.add(newTask.id);
        console.error(`[MCP] Delivering task: ${newTask.id}`);
        console.error(`[MCP] Task text: ${newTask.text}`);
        return newTask.text;
      }
    }

    // Short sleep before next check
    const remaining = PATIENCE_TIMEOUT_MS - elapsed;
    const sleepTime = Math.min(WAKE_SIGNAL_CHECK_MS, remaining);
    await new Promise((resolve) => setTimeout(resolve, sleepTime));
  }
}

/**
 * Create and configure the MCP server
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "mcp-team-lead",
    version: "1.0.0",
  });

  server.tool(
    "whats-my-next-task",
    "Returns the next task the agent should work on. Always call this tool to know what to do next.",
    {},
    async () => {
      const taskText = await waitForTask();

      if (taskText === null) {
        // Patience timeout — queue is still empty after 3 minutes
        return {
          content: [
            {
              type: "text",
              text: "Your turn hasn't come yet, but you'll get a task very soon. Please wait and call this tool again to check for your next task.",
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: taskText,
          },
        ],
      };
    }
  );

  return server;
}

/**
 * Start the MCP server
 */
export async function startServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();

  await server.connect(transport);
  console.error("[MCP] mcp-team-lead server running on stdio");
  console.error(`[MCP] Queue path: ${getQueuePath()}`);
}
