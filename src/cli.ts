import {
  addTask,
  listTasks,
  removeTask,
  clearTasks,
  getQueuePath,
} from "./queue.js";

const HELP_TEXT = `
test-mcp - Task queue CLI and MCP server

USAGE:
  test-mcp                     Start the MCP server (default)
  test-mcp add <text>          Add a task to the queue
  test-mcp list                List all tasks in the queue
  test-mcp remove <id>         Remove a task by ID
  test-mcp clear               Clear all tasks from the queue
  test-mcp help                Show this help message

OPTIONS:
  --queue <path>               Override the queue file path
                               Default: ./queue.json
                               Can also be set via TEST_MCP_QUEUE_PATH env var

EXAMPLES:
  test-mcp add "Fix the login bug"
  test-mcp add "Refactor the database module" --queue /path/to/queue.json
  test-mcp list
  test-mcp remove abc123
  test-mcp clear

ENVIRONMENT VARIABLES:
  TEST_MCP_QUEUE_PATH          Path to the queue JSON file
`.trim();

interface ParsedArgs {
  command: string;
  args: string[];
  queuePath?: string;
}

/**
 * Parse command line arguments
 */
function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2); // Skip node/bun and script path

  let queuePath: string | undefined;
  const filteredArgs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--queue" && i + 1 < args.length) {
      queuePath = args[i + 1];
      i++; // Skip the next argument
    } else if (args[i] === "--help" || args[i] === "-h") {
      return { command: "help", args: [], queuePath };
    } else {
      filteredArgs.push(args[i]);
    }
  }

  const command = filteredArgs[0] || "";
  const commandArgs = filteredArgs.slice(1);

  return { command, args: commandArgs, queuePath };
}

/**
 * Handle the 'add' command
 */
async function handleAdd(
  text: string | undefined,
  queuePath?: string
): Promise<void> {
  if (!text || text.trim() === "") {
    console.error("Error: Task text is required");
    console.error("Usage: test-mcp add <text>");
    process.exit(1);
  }

  const task = await addTask(text, queuePath);
  console.log(`Added task: ${task.id}`);
  console.log(`  Text: ${task.text}`);
  console.log(`  Created: ${task.createdAt}`);
}

/**
 * Handle the 'list' command
 */
async function handleList(queuePath?: string): Promise<void> {
  const tasks = await listTasks(queuePath);

  if (tasks.length === 0) {
    console.log("Queue is empty");
    return;
  }

  console.log(`Tasks in queue (${tasks.length}):\n`);
  for (const task of tasks) {
    console.log(`  [${task.id}] ${task.text}`);
    console.log(`    Created: ${task.createdAt}`);
    console.log();
  }
}

/**
 * Handle the 'remove' command
 */
async function handleRemove(
  id: string | undefined,
  queuePath?: string
): Promise<void> {
  if (!id || id.trim() === "") {
    console.error("Error: Task ID is required");
    console.error("Usage: test-mcp remove <id>");
    process.exit(1);
  }

  const removed = await removeTask(id, queuePath);

  if (removed) {
    console.log(`Removed task: ${id}`);
  } else {
    console.error(`Task not found: ${id}`);
    process.exit(1);
  }
}

/**
 * Handle the 'clear' command
 */
async function handleClear(queuePath?: string): Promise<void> {
  const count = await clearTasks(queuePath);
  console.log(`Cleared ${count} task(s) from the queue`);
}

/**
 * Handle the 'help' command
 */
function handleHelp(): void {
  console.log(HELP_TEXT);
}

/**
 * Check if the given command is a CLI command (not MCP server)
 */
export function isCliCommand(argv: string[]): boolean {
  const { command } = parseArgs(argv);
  return ["add", "list", "remove", "clear", "help"].includes(command);
}

/**
 * Run the CLI with the given arguments
 */
export async function runCli(argv: string[]): Promise<void> {
  const { command, args, queuePath } = parseArgs(argv);

  // Show queue path being used (for debugging)
  if (command && command !== "help") {
    const resolvedPath = getQueuePath(queuePath);
    console.error(`Using queue file: ${resolvedPath}`);
  }

  switch (command) {
    case "add":
      await handleAdd(args[0], queuePath);
      break;
    case "list":
      await handleList(queuePath);
      break;
    case "remove":
      await handleRemove(args[0], queuePath);
      break;
    case "clear":
      await handleClear(queuePath);
      break;
    case "help":
    case "--help":
    case "-h":
      handleHelp();
      break;
    default:
      console.error(`Unknown command: ${command}`);
      console.error("Run 'test-mcp help' for usage information");
      process.exit(1);
  }
}
