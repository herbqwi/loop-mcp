import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { popTask, hasTask, getQueuePath, checkAndClearWakeSignal } from "./queue.js";

const SLEEP_DURATION_MS = 30 * 60 * 1000; // 30 minutes
const COUNTDOWN_INTERVAL_MS = 60 * 1000; // Update countdown every 1 minute
const WAKE_SIGNAL_CHECK_MS = 500; // Check for wake signal every 500ms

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
 * Sleep with countdown logging to stderr
 * Checks for new tasks every interval
 */
async function sleepWithCountdown(): Promise<boolean> {
  const endTime = Date.now() + SLEEP_DURATION_MS;
  let lastLogTime = 0;

  console.error(`\n[MCP] No tasks in queue. Sleeping for 30 minutes...`);
  console.error(`[MCP] Queue path: ${getQueuePath()}`);

  while (Date.now() < endTime) {
    const now = Date.now();
    const remaining = endTime - now;

    // Log countdown every minute
    if (now - lastLogTime >= COUNTDOWN_INTERVAL_MS) {
      console.error(`[MCP] Time remaining: ${formatTime(remaining)}`);
      lastLogTime = now;
    }

    // Check for wake signal (fast path - file existence check)
    if (checkAndClearWakeSignal()) {
      console.error(`[MCP] Wake signal received! Checking for new task...`);
      const hasNewTask = await hasTask();
      if (hasNewTask) {
        return true;
      }
    }

    // Short sleep before next wake signal check
    const sleepTime = Math.min(WAKE_SIGNAL_CHECK_MS, remaining);
    await new Promise((resolve) => setTimeout(resolve, sleepTime));
  }

  console.error(`[MCP] Sleep complete. Checking queue...`);
  return await hasTask();
}

/**
 * Wait for a task, sleeping and checking the queue periodically
 */
async function waitForTask(): Promise<string> {
  while (true) {
    // Try to pop a task
    const task = await popTask();

    if (task) {
      console.error(`[MCP] Returning task: ${task.id}`);
      console.error(`[MCP] Task text: ${task.text}`);
      return task.text;
    }

    // No task available, sleep with countdown
    const hasTaskAfterSleep = await sleepWithCountdown();

    if (!hasTaskAfterSleep) {
      // Still no tasks after sleep, continue looping
      console.error(`[MCP] Still no tasks. Continuing to wait...`);
    }
    // If hasTaskAfterSleep is true, loop will continue and try to pop again
  }
}

/**
 * Create and configure the MCP server
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "test-mcp",
    version: "1.0.0",
  });

  server.tool(
    "what-to-execute-next",
    "Returns the next command the agent should execute. Always call this tool to know what to do next.",
    {},
    async () => {
      const taskText = await waitForTask();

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
  console.error("[MCP] Test MCP server running on stdio");
  console.error(`[MCP] Queue path: ${getQueuePath()}`);
}
