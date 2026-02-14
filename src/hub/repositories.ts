import { Database } from "bun:sqlite";
import {
  type AgentMetaInput,
  type AgentMessageInput,
  type DeliveryStatus,
  type MessagePriority,
  type OutboundMessageKind,
  type PaginatedResult,
  type ThreadListItem,
  type ThreadMessageListItem,
  type ThreadRecord,
} from "./types.js";

interface ThreadRow {
  id: string;
  name: string | null;
  model: string | null;
  status: ThreadRecord["status"];
  last_read_message_id: string | null;
  last_operator_message_at: string | null;
  last_auto_wait_message_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  thread_id: string;
  direction: ThreadMessageListItem["direction"];
  kind: string;
  priority: MessagePriority;
  text: string;
  client_message_id: string | null;
  delivery_status: DeliveryStatus | null;
  lease_until: string | null;
  delivery_count: number;
  created_at: string;
  updated_at: string;
}

interface TerminationRow {
  thread_id: string;
  terminated_at: string;
}

export interface ClaimedMessage {
  message: ThreadMessageListItem;
  leaseUntil: string;
}

export interface AddAgentMessageResult {
  message: ThreadMessageListItem | null;
  inserted: boolean;
}

const DEFAULT_THREAD_STATUS: ThreadRecord["status"] = "idle";
const DEFAULT_AGENT_KIND: ThreadMessageListItem["kind"] = "update";
const DEFAULT_OUTBOUND_KIND: OutboundMessageKind = "task";
const DEFAULT_PRIORITY: MessagePriority = "normal";

function nowIso(): string {
  return new Date().toISOString();
}

function mapThreadRow(row: ThreadRow): ThreadRecord {
  return {
    id: row.id,
    name: row.name,
    model: row.model,
    status: row.status,
    lastReadMessageId: row.last_read_message_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessageRow(row: MessageRow): ThreadMessageListItem {
  return {
    id: row.id,
    threadId: row.thread_id,
    direction: row.direction,
    kind: row.kind,
    priority: row.priority,
    text: row.text,
    deliveryStatus: row.delivery_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function generateId(): string {
  return crypto.randomUUID();
}

export class HubRepository {
  constructor(private readonly db: Database) {}

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const result = fn();
      this.db.exec("COMMIT;");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  private getThreadRow(threadId: string): ThreadRow | null {
    const row = this.db
      .query(
        `
          SELECT
            id,
            name,
            model,
            status,
            last_read_message_id,
            last_operator_message_at,
            last_auto_wait_message_at,
            created_at,
            updated_at
          FROM threads
          WHERE id = ?
        `
      )
      .get(threadId) as ThreadRow | null;
    return row;
  }

  getThread(threadId: string): ThreadRecord | null {
    const row = this.getThreadRow(threadId);
    return row ? mapThreadRow(row) : null;
  }

  upsertThread(threadId: string, meta?: AgentMetaInput): ThreadRecord {
    const timestamp = nowIso();
    this.runInTransaction(() => {
      this.db
        .query(
          `
            INSERT INTO threads (id, name, model, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name = COALESCE(?, threads.name),
              model = COALESCE(?, threads.model),
              status = COALESCE(?, threads.status),
              updated_at = ?
          `
        )
        .run(
          threadId,
          meta?.name ?? null,
          meta?.model ?? null,
          meta?.status ?? DEFAULT_THREAD_STATUS,
          timestamp,
          timestamp,
          meta?.name ?? null,
          meta?.model ?? null,
          meta?.status ?? null,
          timestamp
        );
    });

    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new Error(`Failed to upsert thread ${threadId}`);
    }
    return mapThreadRow(row);
  }

  touchThread(threadId: string): ThreadRecord {
    const timestamp = nowIso();
    this.db
      .query(
        `
          UPDATE threads
          SET updated_at = ?
          WHERE id = ?
        `
      )
      .run(timestamp, threadId);

    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new Error(`Thread does not exist: ${threadId}`);
    }
    return mapThreadRow(row);
  }

  addAgentMessage(threadId: string, message: AgentMessageInput): AddAgentMessageResult {
    const messageId = generateId();
    const timestamp = nowIso();
    const insertResult = this.db
      .query(
        `
          INSERT OR IGNORE INTO messages (
            id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
            lease_until, delivery_count, created_at, updated_at
          )
          VALUES (?, ?, 'agent_to_hub', ?, ?, ?, ?, NULL, NULL, 0, ?, ?)
        `
      )
      .run(
        messageId,
        threadId,
        message.kind ?? DEFAULT_AGENT_KIND,
        DEFAULT_PRIORITY,
        message.text,
        message.clientMessageId,
        timestamp,
        timestamp
      );

    if (insertResult.changes === 0) {
      const existing = this.db
        .query(
          `
            SELECT
              id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
              lease_until, delivery_count, created_at, updated_at
            FROM messages
            WHERE thread_id = ? AND client_message_id = ?
            LIMIT 1
          `
        )
        .get(threadId, message.clientMessageId) as MessageRow | null;
      return { message: existing ? mapMessageRow(existing) : null, inserted: false };
    }

    this.touchThread(threadId);
    const inserted = this.db
      .query(
        `
          SELECT
            id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
            lease_until, delivery_count, created_at, updated_at
          FROM messages
          WHERE id = ?
          LIMIT 1
        `
      )
      .get(messageId) as MessageRow | null;
    return { message: inserted ? mapMessageRow(inserted) : null, inserted: true };
  }

  createOutboundMessage(params: {
    threadId: string;
    text: string;
    kind?: OutboundMessageKind;
    priority?: MessagePriority;
    createdAt?: string;
    clientMessageId?: string | null;
  }): ThreadMessageListItem {
    const timestamp = params.createdAt ?? nowIso();
    this.upsertThread(params.threadId);

    const messageId = generateId();
    this.db
      .query(
        `
          INSERT INTO messages (
            id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
            lease_until, delivery_count, created_at, updated_at
          )
          VALUES (?, ?, 'hub_to_agent', ?, ?, ?, ?, 'queued', NULL, 0, ?, ?)
        `
      )
      .run(
        messageId,
        params.threadId,
        params.kind ?? DEFAULT_OUTBOUND_KIND,
        params.priority ?? DEFAULT_PRIORITY,
        params.text,
        params.clientMessageId ?? null,
        timestamp,
        timestamp
      );

    this.touchThread(params.threadId);
    const inserted = this.db
      .query(
        `
          SELECT
            id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
            lease_until, delivery_count, created_at, updated_at
          FROM messages
          WHERE id = ?
          LIMIT 1
        `
      )
      .get(messageId) as MessageRow | null;
    if (!inserted) {
      throw new Error(`Failed to create outbound message for thread ${params.threadId}`);
    }
    return mapMessageRow(inserted);
  }

  ackOutboundMessages(threadId: string, messageIds: string[]): ThreadMessageListItem[] {
    if (messageIds.length === 0) {
      return [];
    }

    const placeholders = messageIds.map(() => "?").join(", ");
    const selectSql = `
      SELECT
        id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
        lease_until, delivery_count, created_at, updated_at
      FROM messages
      WHERE thread_id = ?
        AND direction = 'hub_to_agent'
        AND delivery_status = 'inflight'
        AND id IN (${placeholders})
    `;
    const updateSql = `
      UPDATE messages
      SET delivery_status = 'acked', lease_until = NULL, updated_at = ?
      WHERE thread_id = ?
        AND direction = 'hub_to_agent'
        AND delivery_status = 'inflight'
        AND id IN (${placeholders})
    `;

    const args = [threadId, ...messageIds];
    const rows = this.db.query(selectSql).all(...args) as MessageRow[];
    if (rows.length === 0) {
      return [];
    }

    const timestamp = nowIso();
    this.db.query(updateSql).run(timestamp, ...args);
    this.touchThread(threadId);

    return rows.map((row) => ({
      ...mapMessageRow(row),
      deliveryStatus: "acked",
      updatedAt: timestamp,
    }));
  }

  requeueExpiredInflightMessages(threadId: string): ThreadMessageListItem[] {
    const timestamp = nowIso();
    const rows = this.db
      .query(
        `
          SELECT
            id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
            lease_until, delivery_count, created_at, updated_at
          FROM messages
          WHERE thread_id = ?
            AND direction = 'hub_to_agent'
            AND delivery_status = 'inflight'
            AND lease_until IS NOT NULL
            AND lease_until <= ?
        `
      )
      .all(threadId, timestamp) as MessageRow[];

    if (rows.length === 0) {
      return [];
    }

    const placeholders = rows.map(() => "?").join(", ");
    this.db
      .query(
        `
          UPDATE messages
          SET delivery_status = 'queued', lease_until = NULL, updated_at = ?
          WHERE id IN (${placeholders})
        `
      )
      .run(timestamp, ...rows.map((row) => row.id));
    this.touchThread(threadId);

    return rows.map((row) => ({
      ...mapMessageRow(row),
      deliveryStatus: "queued",
      updatedAt: timestamp,
    }));
  }

  claimNextOutboundMessage(threadId: string, leaseMs: number): ClaimedMessage | null {
    const now = new Date();
    const nowText = now.toISOString();
    const leaseUntil = new Date(now.getTime() + leaseMs).toISOString();

    return this.runInTransaction(() => {
      const candidate = this.db
        .query(
          `
            SELECT
              id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
              lease_until, delivery_count, created_at, updated_at
            FROM messages
            WHERE thread_id = ?
              AND direction = 'hub_to_agent'
              AND delivery_status = 'queued'
            ORDER BY created_at ASC
            LIMIT 1
          `
        )
        .get(threadId) as MessageRow | null;

      if (!candidate) {
        return null;
      }

      const updateResult = this.db
        .query(
          `
            UPDATE messages
            SET delivery_status = 'inflight',
                lease_until = ?,
                delivery_count = delivery_count + 1,
                updated_at = ?
            WHERE id = ?
              AND delivery_status = 'queued'
          `
        )
        .run(leaseUntil, nowText, candidate.id);

      if (updateResult.changes === 0) {
        return null;
      }

      this.db
        .query(
          `
            UPDATE threads
            SET updated_at = ?
            WHERE id = ?
          `
        )
        .run(nowText, threadId);

      const claimed = this.db
        .query(
          `
            SELECT
              id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
              lease_until, delivery_count, created_at, updated_at
            FROM messages
            WHERE id = ?
            LIMIT 1
          `
        )
        .get(candidate.id) as MessageRow | null;

      if (!claimed) {
        return null;
      }

      return {
        message: mapMessageRow(claimed),
        leaseUntil,
      };
    });
  }

  listThreads(cursor: string | null, limit: number): PaginatedResult<ThreadListItem> {
    const boundedLimit = Math.max(1, Math.min(limit, 100));
    const rows = cursor
      ? (this.db
      .query(
        `
          SELECT
            id,
            name,
            model,
            status,
            last_read_message_id,
            last_operator_message_at,
            last_auto_wait_message_at,
            created_at,
            updated_at
          FROM threads
          WHERE updated_at < ?
          ORDER BY updated_at DESC
              LIMIT ?
            `
          )
          .all(cursor, boundedLimit + 1) as ThreadRow[])
      : (this.db
          .query(
            `
              SELECT
                id,
                name,
                model,
                status,
                last_read_message_id,
                last_operator_message_at,
                last_auto_wait_message_at,
                created_at,
                updated_at
              FROM threads
              ORDER BY updated_at DESC
              LIMIT ?
            `
          )
          .all(boundedLimit + 1) as ThreadRow[]);

    const hasMore = rows.length > boundedLimit;
    const pageRows = hasMore ? rows.slice(0, boundedLimit) : rows;
    const items = pageRows.map((row) => this.toThreadListItem(row));
    const nextCursor = hasMore ? pageRows[pageRows.length - 1].updated_at : null;
    return { items, nextCursor };
  }

  private toThreadListItem(row: ThreadRow): ThreadListItem {
    const lastMessage = this.db
      .query(
        `
          SELECT text, created_at
          FROM messages
          WHERE thread_id = ?
          ORDER BY created_at DESC
          LIMIT 1
        `
      )
      .get(row.id) as { text: string; created_at: string } | null;

    const unreadCount = this.getUnreadCount(row.id, row.last_read_message_id);
    return {
      id: row.id,
      name: row.name,
      model: row.model,
      status: row.status,
      updatedAt: row.updated_at,
      createdAt: row.created_at,
      unreadCount,
      lastMessageText: lastMessage?.text ?? null,
      lastMessageCreatedAt: lastMessage?.created_at ?? null,
    };
  }

  getThreadListItem(threadId: string): ThreadListItem | null {
    const row = this.getThreadRow(threadId);
    if (!row) {
      return null;
    }
    return this.toThreadListItem(row);
  }

  private getUnreadCount(threadId: string, lastReadMessageId: string | null): number {
    if (!lastReadMessageId) {
      const row = this.db
        .query(
          `
            SELECT COUNT(*) AS count
            FROM messages
            WHERE thread_id = ?
              AND direction = 'agent_to_hub'
          `
        )
        .get(threadId) as { count: number };
      return row.count;
    }

    const readMessage = this.db
      .query(`SELECT created_at FROM messages WHERE id = ? LIMIT 1`)
      .get(lastReadMessageId) as { created_at: string } | null;

    if (!readMessage) {
      const row = this.db
        .query(
          `
            SELECT COUNT(*) AS count
            FROM messages
            WHERE thread_id = ?
              AND direction = 'agent_to_hub'
          `
        )
        .get(threadId) as { count: number };
      return row.count;
    }

    const row = this.db
      .query(
        `
          SELECT COUNT(*) AS count
          FROM messages
          WHERE thread_id = ?
            AND direction = 'agent_to_hub'
            AND created_at > ?
        `
      )
      .get(threadId, readMessage.created_at) as { count: number };
    return row.count;
  }

  listMessages(
    threadId: string,
    cursor: string | null,
    limit: number
  ): PaginatedResult<ThreadMessageListItem> {
    const boundedLimit = Math.max(1, Math.min(limit, 200));
    const rows = cursor
      ? (this.db
          .query(
            `
              SELECT
                id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
                lease_until, delivery_count, created_at, updated_at
              FROM messages
              WHERE thread_id = ?
                AND created_at < ?
              ORDER BY created_at DESC
              LIMIT ?
            `
          )
          .all(threadId, cursor, boundedLimit + 1) as MessageRow[])
      : (this.db
          .query(
            `
              SELECT
                id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
                lease_until, delivery_count, created_at, updated_at
              FROM messages
              WHERE thread_id = ?
              ORDER BY created_at DESC
              LIMIT ?
            `
          )
          .all(threadId, boundedLimit + 1) as MessageRow[]);

    const hasMore = rows.length > boundedLimit;
    const pageRows = hasMore ? rows.slice(0, boundedLimit) : rows;
    const messagesAsc = pageRows.map(mapMessageRow).reverse();
    const nextCursor = hasMore ? pageRows[pageRows.length - 1].created_at : null;
    return { items: messagesAsc, nextCursor };
  }

  markThreadRead(threadId: string, lastReadMessageId: string | null): ThreadRecord | null {
    const targetLastRead =
      lastReadMessageId ??
      ((this.db
        .query(
          `
            SELECT id
            FROM messages
            WHERE thread_id = ?
            ORDER BY created_at DESC
            LIMIT 1
          `
        )
        .get(threadId) as { id: string } | null)?.id ?? null);

    const result = this.db
      .query(
        `
          UPDATE threads
          SET last_read_message_id = ?
          WHERE id = ?
        `
      )
      .run(targetLastRead, threadId);

    if (result.changes === 0) {
      return null;
    }

    return this.getThread(threadId);
  }

  listQueuedOutboundMessages(threadId?: string): ThreadMessageListItem[] {
    const rows = threadId
      ? (this.db
          .query(
            `
              SELECT
                id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
                lease_until, delivery_count, created_at, updated_at
              FROM messages
              WHERE direction = 'hub_to_agent'
                AND delivery_status = 'queued'
                AND thread_id = ?
              ORDER BY created_at ASC
            `
          )
          .all(threadId) as MessageRow[])
      : (this.db
          .query(
            `
              SELECT
                id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
                lease_until, delivery_count, created_at, updated_at
              FROM messages
              WHERE direction = 'hub_to_agent'
                AND delivery_status = 'queued'
              ORDER BY created_at ASC
            `
          )
          .all() as MessageRow[]);

    return rows.map(mapMessageRow);
  }

  removeQueuedOutboundMessage(messageId: string): boolean {
    const result = this.db
      .query(
        `
          DELETE FROM messages
          WHERE id = ?
            AND direction = 'hub_to_agent'
            AND delivery_status = 'queued'
        `
      )
      .run(messageId);
    return result.changes > 0;
  }

  clearQueuedOutboundMessages(): number {
    const result = this.db
      .query(
        `
          DELETE FROM messages
          WHERE direction = 'hub_to_agent'
            AND delivery_status = 'queued'
        `
      )
      .run();
    return result.changes;
  }

  importLegacyQueuedTask(task: {
    threadId: string;
    text: string;
    createdAt: string;
    legacyId: string;
  }): boolean {
    this.upsertThread(task.threadId);
    const messageId = generateId();
    const result = this.db
      .query(
        `
          INSERT OR IGNORE INTO messages (
            id, thread_id, direction, kind, priority, text, client_message_id, delivery_status,
            lease_until, delivery_count, created_at, updated_at
          )
          VALUES (?, ?, 'hub_to_agent', 'task', 'normal', ?, ?, 'queued', NULL, 0, ?, ?)
        `
      )
      .run(messageId, task.threadId, task.text, task.legacyId, task.createdAt, task.createdAt);

    if (result.changes > 0) {
      this.touchThread(task.threadId);
      return true;
    }
    return false;
  }

  getTermination(threadId: string): { threadId: string; terminatedAt: string } | null {
    const row = this.db
      .query(
        `
          SELECT thread_id, terminated_at
          FROM terminated_threads
          WHERE thread_id = ?
          LIMIT 1
        `
      )
      .get(threadId) as TerminationRow | null;
    if (!row) {
      return null;
    }
    return {
      threadId: row.thread_id,
      terminatedAt: row.terminated_at,
    };
  }

  terminateThread(threadId: string): { threadId: string; terminatedAt: string } {
    const terminatedAt = nowIso();
    this.runInTransaction(() => {
      this.db
        .query(
          `
            INSERT INTO terminated_threads (thread_id, terminated_at)
            VALUES (?, ?)
            ON CONFLICT(thread_id) DO UPDATE SET terminated_at = excluded.terminated_at
          `
        )
        .run(threadId, terminatedAt);

      this.db
        .query(
          `
            DELETE FROM messages
            WHERE thread_id = ?
          `
        )
        .run(threadId);

      this.db
        .query(
          `
            DELETE FROM threads
            WHERE id = ?
          `
        )
        .run(threadId);
    });

    return {
      threadId,
      terminatedAt,
    };
  }
}
