import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { openHubDatabase } from "./db.js";
import { HubRepository } from "./repositories.js";

interface TestContext {
  db: ReturnType<typeof openHubDatabase>;
  repo: HubRepository;
  tempDir: string;
}

function createContext(): TestContext {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "loop-mcp-"));
  const dbPath = path.join(tempDir, "loop.db");
  const db = openHubDatabase(dbPath);
  return {
    db,
    repo: new HubRepository(db),
    tempDir,
  };
}

let context: TestContext | null = null;

afterEach(() => {
  if (!context) {
    return;
  }
  context.db.close();
  fs.rmSync(context.tempDir, { recursive: true, force: true });
  context = null;
});

describe("HubRepository", () => {
  it("deduplicates agent messages by thread_id + client_message_id", () => {
    context = createContext();
    const repo = context.repo;

    repo.upsertThread("thread-a");
    const first = repo.addAgentMessage("thread-a", {
      clientMessageId: "msg-1",
      text: "hello",
      kind: "update",
    });
    const second = repo.addAgentMessage("thread-a", {
      clientMessageId: "msg-1",
      text: "hello again",
      kind: "update",
    });

    const messages = repo.listMessages("thread-a", null, 100).items;
    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);
    expect(messages.length).toBe(1);
    expect(messages[0].text).toBe("hello");
  });

  it("marks claimed outbound messages as acked", () => {
    context = createContext();
    const repo = context.repo;

    const outbound = repo.createOutboundMessage({
      threadId: "thread-b",
      text: "work item",
      kind: "task",
      priority: "normal",
    });
    const claimed = repo.claimNextOutboundMessage("thread-b", 60_000);
    expect(claimed?.message.id).toBe(outbound.id);
    expect(claimed?.message.deliveryStatus).toBe("inflight");

    const acked = repo.ackOutboundMessages("thread-b", [outbound.id]);
    expect(acked.length).toBe(1);
    expect(acked[0].deliveryStatus).toBe("acked");
  });

  it("requeues expired inflight messages", async () => {
    context = createContext();
    const repo = context.repo;

    const outbound = repo.createOutboundMessage({
      threadId: "thread-c",
      text: "retry me",
      kind: "task",
      priority: "normal",
    });
    repo.claimNextOutboundMessage("thread-c", 1);
    await Bun.sleep(5);

    const requeued = repo.requeueExpiredInflightMessages("thread-c");
    expect(requeued.length).toBe(1);
    expect(requeued[0].id).toBe(outbound.id);
    expect(requeued[0].deliveryStatus).toBe("queued");
  });

  it("does not double-claim a queued message under concurrent calls", async () => {
    context = createContext();
    const repo = context.repo;

    const outbound = repo.createOutboundMessage({
      threadId: "thread-d",
      text: "claim once",
      kind: "task",
      priority: "normal",
    });

    const [first, second] = await Promise.all([
      Promise.resolve(repo.claimNextOutboundMessage("thread-d", 30_000)),
      Promise.resolve(repo.claimNextOutboundMessage("thread-d", 30_000)),
    ]);

    const claimedIds = [first?.message.id, second?.message.id].filter(Boolean);
    expect(claimedIds).toContain(outbound.id);
    expect(claimedIds.length).toBe(1);
  });

  it("updates updatedAt when thread metadata changes", async () => {
    context = createContext();
    const repo = context.repo;

    const before = repo.upsertThread("thread-e", { status: "idle" });
    await Bun.sleep(5);
    const after = repo.upsertThread("thread-e", { status: "busy", model: "gpt-5" });

    expect(after.updatedAt > before.updatedAt).toBe(true);
    expect(after.status).toBe("busy");
    expect(after.model).toBe("gpt-5");
  });

  it("tracks unread count only for unread agent responses", () => {
    context = createContext();
    const repo = context.repo;

    repo.upsertThread("thread-f");
    repo.createOutboundMessage({
      threadId: "thread-f",
      text: "operator note",
      kind: "note",
      priority: "normal",
    });

    let list = repo.listThreads(null, 50);
    const initial = list.items.find((thread) => thread.id === "thread-f");
    expect(initial?.unreadCount).toBe(0);

    repo.addAgentMessage("thread-f", {
      clientMessageId: "agent-reply-1",
      text: "done with task",
      kind: "result",
    });

    list = repo.listThreads(null, 50);
    const withReply = list.items.find((thread) => thread.id === "thread-f");
    expect(withReply?.unreadCount).toBe(1);

    const latest = repo.listMessages("thread-f", null, 50).items.at(-1);
    expect(latest).toBeDefined();
    repo.markThreadRead("thread-f", latest?.id ?? null);

    list = repo.listThreads(null, 50);
    const afterRead = list.items.find((thread) => thread.id === "thread-f");
    expect(afterRead?.unreadCount).toBe(0);
  });

  it("terminates and deletes thread state", () => {
    context = createContext();
    const repo = context.repo;

    repo.upsertThread("thread-z");
    repo.addAgentMessage("thread-z", {
      clientMessageId: "agent-z-1",
      text: "hello",
      kind: "update",
    });
    repo.createOutboundMessage({
      threadId: "thread-z",
      text: "work item",
      kind: "task",
      priority: "normal",
    });

    const terminated = repo.terminateThread("thread-z");
    expect(terminated.threadId).toBe("thread-z");
    expect(repo.getThread("thread-z")).toBeNull();
    expect(repo.listMessages("thread-z", null, 100).items.length).toBe(0);

    const terminationLookup = repo.getTermination("thread-z");
    expect(terminationLookup?.threadId).toBe("thread-z");
    expect(terminationLookup?.terminatedAt).toBe(terminated.terminatedAt);
  });
});
