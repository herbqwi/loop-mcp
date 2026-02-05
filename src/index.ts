#!/usr/bin/env bun

import { isCliCommand, runCli } from "./cli.js";
import { startServer } from "./server.js";

async function main() {
  // Check if we have CLI arguments (add, list, remove, clear, help)
  if (isCliCommand(process.argv)) {
    await runCli(process.argv);
  } else {
    // Default: start the MCP server
    await startServer();
  }
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
