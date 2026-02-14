import type { ServerWebSocket } from "bun";
import type { HubWsEvent } from "./types.js";

interface WsData {
  authenticated: true;
}

export class HubEvents {
  private readonly sockets = new Set<ServerWebSocket<WsData>>();
  private readonly waiters = new Map<string, Set<() => void>>();

  registerSocket(socket: ServerWebSocket<WsData>): void {
    this.sockets.add(socket);
  }

  unregisterSocket(socket: ServerWebSocket<WsData>): void {
    this.sockets.delete(socket);
  }

  broadcast(event: HubWsEvent): void {
    const payload = JSON.stringify(event);
    for (const socket of this.sockets) {
      try {
        socket.send(payload);
      } catch {
        // Ignore individual send failures; dead sockets are cleaned on close.
      }
    }
  }

  signalThread(threadId: string): void {
    const set = this.waiters.get(threadId);
    if (!set || set.size === 0) {
      return;
    }

    for (const notify of set) {
      notify();
    }
    this.waiters.delete(threadId);
  }

  waitForThreadSignal(threadId: string, timeoutMs: number): Promise<boolean> {
    const boundedTimeout = Math.max(0, timeoutMs);
    if (boundedTimeout === 0) {
      return Promise.resolve(false);
    }

    return new Promise<boolean>((resolve) => {
      const waitSet = this.waiters.get(threadId) ?? new Set<() => void>();
      this.waiters.set(threadId, waitSet);

      let settled = false;
      let timeout: ReturnType<typeof setTimeout>;

      const cleanup = () => {
        waitSet.delete(onSignal);
        if (waitSet.size === 0) {
          this.waiters.delete(threadId);
        }
        clearTimeout(timeout);
      };

      const complete = (value: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(value);
      };

      const onSignal = () => complete(true);
      timeout = setTimeout(() => complete(false), boundedTimeout);
      waitSet.add(onSignal);
    });
  }
}

export type { WsData };
