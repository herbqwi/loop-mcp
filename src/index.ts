#!/usr/bin/env bun

import { isCliCommand, runCli } from "./cli.js";
import { startHubServer } from "./hub/http.js";
import { runQueueImportMigration } from "./migration/import-queue.js";
import { startServer } from "./server.js";

type RuntimeMode = "mcp" | "hub" | "migrate";

function resolveMode(argv: string[]): RuntimeMode {
  const command = argv[2];
  if (!command || command === "mcp") {
    return "mcp";
  }
  if (command === "hub") {
    return "hub";
  }
  if (command === "migrate") {
    return "migrate";
  }
  throw new Error(
    `Unknown command: ${command}. Supported commands: mcp, hub, migrate, add, list, remove, clear, help.`
  );
}

async function main(): Promise<void> {
  if (isCliCommand(process.argv)) {
    await runCli(process.argv);
    return;
  }

  const mode = resolveMode(process.argv);
  if (mode === "hub") {
    startHubServer();
    return;
  }
  if (mode === "migrate") {
    await runQueueImportMigration();
    return;
  }
  await startServer();
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
