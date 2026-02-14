import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { openHubDatabase } from "../hub/db.js";
import { HubRepository } from "../hub/repositories.js";
import { runQueueImportMigration } from "./import-queue.js";

let tempDir: string | null = null;

afterEach(() => {
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  tempDir = null;
});

describe("runQueueImportMigration", () => {
  it("imports all queue.json tasks into legacy-import thread", async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "loop-migration-"));
    const queuePath = path.join(tempDir, "queue.json");
    const dbPath = path.join(tempDir, "loop.db");

    fs.writeFileSync(
      queuePath,
      JSON.stringify(
        {
          tasks: [
            { id: "legacy-1", text: "first", createdAt: "2026-02-12T00:00:00.000Z" },
            { id: "legacy-2", text: "second", createdAt: "2026-02-12T00:01:00.000Z" },
          ],
        },
        null,
        2
      ),
      "utf-8"
    );

    await runQueueImportMigration({ queuePath, dbPath });

    const db = openHubDatabase(dbPath);
    const repo = new HubRepository(db);
    const queued = repo.listQueuedOutboundMessages("legacy-import");
    db.close();

    expect(queued.length).toBe(2);
    expect(queued.map((message) => message.text)).toEqual(["first", "second"]);
    expect(fs.existsSync(`${queuePath}.sqlite-imported`)).toBe(true);
  });

  it("is idempotent on repeated runs", async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "loop-migration-"));
    const queuePath = path.join(tempDir, "queue.json");
    const dbPath = path.join(tempDir, "loop.db");

    fs.writeFileSync(
      queuePath,
      JSON.stringify(
        {
          tasks: [{ id: "legacy-9", text: "single", createdAt: "2026-02-12T00:00:00.000Z" }],
        },
        null,
        2
      ),
      "utf-8"
    );

    await runQueueImportMigration({ queuePath, dbPath });
    await runQueueImportMigration({ queuePath, dbPath });

    const db = openHubDatabase(dbPath);
    const repo = new HubRepository(db);
    const queued = repo.listQueuedOutboundMessages("legacy-import");
    db.close();

    expect(queued.length).toBe(1);
    expect(queued[0].text).toBe("single");
  });
});
