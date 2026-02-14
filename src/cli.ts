import { openHubDatabase, getDbPath } from "./hub/db.js";
import { HubRepository } from "./hub/repositories.js";
import type { MessagePriority, OutboundMessageKind } from "./hub/types.js";
import * as path from "node:path";

const DEFAULT_THREAD_ID = "legacy-default";
const OUTBOUND_KINDS: OutboundMessageKind[] = ["task", "followup", "note"];
const MESSAGE_PRIORITIES: MessagePriority[] = ["low", "normal", "high"];

const HELP_TEXT = `
mcp-team-lead - Thread-aware queue CLI and MCP server

USAGE:
  mcp-team-lead                       Start the MCP adapter server (default)
  mcp-team-lead hub                   Start central hub HTTP/WebSocket server
  mcp-team-lead migrate               Import queue.json into SQLite once
  mcp-team-lead add <text>            Add an outbound queued message
  mcp-team-lead list                  List queued outbound messages
  mcp-team-lead remove <messageId>    Remove a queued outbound message
  mcp-team-lead clear                 Clear queued outbound messages
  mcp-team-lead help                  Show this help

OPTIONS:
  --db <path>                         Override SQLite database path
  --thread <threadId>                 Thread ID for add/list (default: legacy-default)
  --kind <task|followup|note>         Message kind for add (default: task)
  --priority <low|normal|high>        Message priority for add (default: normal)
`.trim();

interface ParsedArgs {
  command: string;
  args: string[];
  dbPath?: string;
  threadId?: string;
  kind?: OutboundMessageKind;
  priority?: MessagePriority;
}

function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2);
  const filtered: string[] = [];
  let dbPath: string | undefined;
  let threadId: string | undefined;
  let kind: OutboundMessageKind | undefined;
  let priority: MessagePriority | undefined;

  for (let i = 0; i < args.length; i++) {
    const token = args[i];

    if (token === "--db" && i + 1 < args.length) {
      dbPath = args[i + 1];
      i++;
      continue;
    }
    if (token === "--thread" && i + 1 < args.length) {
      threadId = args[i + 1];
      i++;
      continue;
    }
    if (token === "--kind" && i + 1 < args.length) {
      const value = args[i + 1] as OutboundMessageKind;
      if (OUTBOUND_KINDS.includes(value)) {
        kind = value;
      }
      i++;
      continue;
    }
    if (token === "--priority" && i + 1 < args.length) {
      const value = args[i + 1] as MessagePriority;
      if (MESSAGE_PRIORITIES.includes(value)) {
        priority = value;
      }
      i++;
      continue;
    }
    if (token === "--help" || token === "-h") {
      return { command: "help", args: [], dbPath, threadId, kind, priority };
    }

    filtered.push(token);
  }

  return {
    command: filtered[0] || "",
    args: filtered.slice(1),
    dbPath,
    threadId,
    kind,
    priority,
  };
}

function resolveDbPath(override?: string): string {
  if (!override) {
    return getDbPath();
  }
  return path.resolve(override);
}

function withRepository<T>(dbPath: string | undefined, fn: (repo: HubRepository) => Promise<T>): Promise<T> {
  const resolved = resolveDbPath(dbPath);
  const db = openHubDatabase(resolved);
  const repo = new HubRepository(db);
  return fn(repo).finally(() => {
    db.close();
  });
}

async function handleAdd(
  text: string | undefined,
  options: { dbPath?: string; threadId?: string; kind?: OutboundMessageKind; priority?: MessagePriority }
): Promise<void> {
  if (!text || text.trim() === "") {
    console.error("Error: message text is required");
    process.exit(1);
  }

  await withRepository(options.dbPath, async (repo) => {
    const message = repo.createOutboundMessage({
      threadId: options.threadId ?? DEFAULT_THREAD_ID,
      text,
      kind: options.kind ?? "task",
      priority: options.priority ?? "normal",
    });
    console.log(`Queued message: ${message.id}`);
    console.log(`  Thread: ${message.threadId}`);
    console.log(`  Kind: ${message.kind}`);
    console.log(`  Priority: ${message.priority}`);
    console.log(`  Text: ${message.text}`);
    console.log(`  Created: ${message.createdAt}`);
  });
}

async function handleList(dbPath: string | undefined, threadId?: string): Promise<void> {
  await withRepository(dbPath, async (repo) => {
    const messages = repo.listQueuedOutboundMessages(threadId);
    if (messages.length === 0) {
      console.log("No queued outbound messages.");
      return;
    }
    console.log(`Queued outbound messages (${messages.length}):\n`);
    for (const message of messages) {
      console.log(`[${message.id}] thread=${message.threadId} kind=${message.kind} priority=${message.priority}`);
      console.log(`  ${message.text}`);
      console.log(`  created=${message.createdAt} status=${message.deliveryStatus}`);
      console.log();
    }
  });
}

async function handleRemove(id: string | undefined, dbPath: string | undefined): Promise<void> {
  if (!id || id.trim() === "") {
    console.error("Error: message ID is required");
    process.exit(1);
  }

  await withRepository(dbPath, async (repo) => {
    const removed = repo.removeQueuedOutboundMessage(id);
    if (!removed) {
      console.error(`Queued message not found: ${id}`);
      process.exit(1);
    }
    console.log(`Removed queued message: ${id}`);
  });
}

async function handleClear(dbPath: string | undefined): Promise<void> {
  await withRepository(dbPath, async (repo) => {
    const count = repo.clearQueuedOutboundMessages();
    console.log(`Cleared ${count} queued outbound message(s).`);
  });
}

function handleHelp(): void {
  console.log(HELP_TEXT);
}

export function isCliCommand(argv: string[]): boolean {
  const { command } = parseArgs(argv);
  return ["add", "list", "remove", "clear", "help"].includes(command);
}

export async function runCli(argv: string[]): Promise<void> {
  const parsed = parseArgs(argv);
  if (parsed.command !== "help") {
    console.error(`Using database: ${resolveDbPath(parsed.dbPath)}`);
  }

  switch (parsed.command) {
    case "add":
      await handleAdd(parsed.args[0], {
        dbPath: parsed.dbPath,
        threadId: parsed.threadId,
        kind: parsed.kind,
        priority: parsed.priority,
      });
      break;
    case "list":
      await handleList(parsed.dbPath, parsed.threadId);
      break;
    case "remove":
      await handleRemove(parsed.args[0], parsed.dbPath);
      break;
    case "clear":
      await handleClear(parsed.dbPath);
      break;
    case "help":
    case "--help":
    case "-h":
      handleHelp();
      break;
    default:
      console.error(`Unknown command: ${parsed.command}`);
      console.error("Run 'mcp-team-lead help' for usage information.");
      process.exit(1);
  }
}
