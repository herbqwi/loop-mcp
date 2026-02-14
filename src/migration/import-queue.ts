import * as fs from "node:fs";
import * as path from "node:path";
import { openHubDatabase } from "../hub/db.js";
import { HubRepository } from "../hub/repositories.js";
import { getQueuePath } from "../queue.js";

interface LegacyTask {
  id: string;
  text: string;
  createdAt: string;
}

interface LegacyQueueFile {
  tasks?: LegacyTask[];
}

const LEGACY_IMPORT_THREAD_ID = "legacy-import";
const MARKER_SUFFIX = ".sqlite-imported";

function readLegacyQueueFile(queuePath: string): LegacyTask[] {
  if (!fs.existsSync(queuePath)) {
    return [];
  }
  const raw = fs.readFileSync(queuePath, "utf-8");
  const parsed = JSON.parse(raw) as LegacyQueueFile;
  if (!Array.isArray(parsed.tasks)) {
    return [];
  }
  return parsed.tasks.filter(
    (task): task is LegacyTask =>
      !!task &&
      typeof task.id === "string" &&
      typeof task.text === "string" &&
      typeof task.createdAt === "string"
  );
}

function getMarkerPath(queuePath: string): string {
  return `${queuePath}${MARKER_SUFFIX}`;
}

function writeMarker(markerPath: string, payload: unknown): void {
  const dir = path.dirname(markerPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(markerPath, JSON.stringify(payload, null, 2), "utf-8");
}

export async function runQueueImportMigration(options?: {
  queuePath?: string;
  dbPath?: string;
}): Promise<void> {
  const queuePath = options?.queuePath ? path.resolve(options.queuePath) : getQueuePath();
  const markerPath = getMarkerPath(queuePath);

  if (fs.existsSync(markerPath)) {
    console.log(`Migration marker exists, skipping import: ${markerPath}`);
    return;
  }

  const tasks = readLegacyQueueFile(queuePath);
  if (tasks.length === 0) {
    console.log(`No legacy tasks found in ${queuePath}. Writing marker and exiting.`);
    writeMarker(markerPath, {
      queuePath,
      importedAt: new Date().toISOString(),
      importedCount: 0,
      threadId: LEGACY_IMPORT_THREAD_ID,
      note: "No tasks found.",
    });
    return;
  }

  const db = openHubDatabase(options?.dbPath);
  const repo = new HubRepository(db);
  let importedCount = 0;

  try {
    for (const task of tasks) {
      const inserted = repo.importLegacyQueuedTask({
        threadId: LEGACY_IMPORT_THREAD_ID,
        text: task.text,
        createdAt: task.createdAt,
        legacyId: task.id,
      });
      if (inserted) {
        importedCount++;
      }
    }
  } finally {
    db.close();
  }

  writeMarker(markerPath, {
    queuePath,
    importedAt: new Date().toISOString(),
    importedCount,
    sourceCount: tasks.length,
    threadId: LEGACY_IMPORT_THREAD_ID,
  });

  console.log(`Legacy queue import complete: ${importedCount}/${tasks.length} message(s) imported.`);
  console.log(`Marker written: ${markerPath}`);
}
