import { Database } from "bun:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";

const DEFAULT_DB_PATH = path.resolve(process.cwd(), "data", "loop.db");

export function getDbPath(): string {
  return DEFAULT_DB_PATH;
}

function ensureDbDirectory(dbPath: string): void {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function applyPragmas(db: Database): void {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
}

function applySchema(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS threads (
      id TEXT PRIMARY KEY,
      name TEXT NULL,
      model TEXT NULL,
      status TEXT NOT NULL DEFAULT 'idle',
      last_read_message_id TEXT NULL,
      last_operator_message_at TEXT NULL,
      last_auto_wait_message_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      direction TEXT NOT NULL,
      kind TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      text TEXT NOT NULL,
      client_message_id TEXT NULL,
      delivery_status TEXT NULL,
      lease_until TEXT NULL,
      delivery_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(id) ON DELETE CASCADE
    );
  `);

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_thread_client_message_unique
    ON messages(thread_id, client_message_id)
    WHERE client_message_id IS NOT NULL;
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_thread_created_at
    ON messages(thread_id, created_at);
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_delivery_status_lease
    ON messages(delivery_status, lease_until);
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_thread_delivery_created
    ON messages(thread_id, delivery_status, created_at);
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_threads_updated_at
    ON threads(updated_at DESC);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS terminated_threads (
      thread_id TEXT PRIMARY KEY,
      terminated_at TEXT NOT NULL
    );
  `);
}

function ensureThreadColumns(db: Database): void {
  const columns = db.query(`PRAGMA table_info(threads)`).all() as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));

  if (!names.has("last_operator_message_at")) {
    db.exec("ALTER TABLE threads ADD COLUMN last_operator_message_at TEXT NULL;");
  }
  if (!names.has("last_auto_wait_message_at")) {
    db.exec("ALTER TABLE threads ADD COLUMN last_auto_wait_message_at TEXT NULL;");
  }
}

export function openHubDatabase(dbPath = getDbPath()): Database {
  ensureDbDirectory(dbPath);
  const db = new Database(dbPath, { create: true });
  applyPragmas(db);
  applySchema(db);
  ensureThreadColumns(db);
  return db;
}
