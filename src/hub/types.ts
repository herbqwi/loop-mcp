export const THREAD_STATUSES = ["idle", "busy", "blocked", "done"] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

export const AGENT_MESSAGE_KINDS = ["update", "question", "result"] as const;
export type AgentMessageKind = (typeof AGENT_MESSAGE_KINDS)[number];

export const OUTBOUND_MESSAGE_KINDS = ["task", "followup", "note"] as const;
export type OutboundMessageKind = (typeof OUTBOUND_MESSAGE_KINDS)[number];

export const MESSAGE_PRIORITIES = ["low", "normal", "high"] as const;
export type MessagePriority = (typeof MESSAGE_PRIORITIES)[number];

export const MESSAGE_DIRECTIONS = ["agent_to_hub", "hub_to_agent"] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

export const DELIVERY_STATUSES = ["queued", "inflight", "acked"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export interface ThreadRecord {
  id: string;
  name: string | null;
  model: string | null;
  status: ThreadStatus;
  lastReadMessageId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRecord {
  id: string;
  threadId: string;
  direction: MessageDirection;
  kind: string;
  priority: MessagePriority;
  text: string;
  clientMessageId: string | null;
  deliveryStatus: DeliveryStatus | null;
  leaseUntil: string | null;
  deliveryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentMetaInput {
  name?: string;
  model?: string;
  status?: ThreadStatus;
}

export interface AgentMessageInput {
  clientMessageId: string;
  text: string;
  kind?: AgentMessageKind;
}

export interface SyncThreadChatInput {
  threadId: string;
  agentMeta?: AgentMetaInput;
  agentMessage?: AgentMessageInput;
  ackMessageIds?: string[];
  waitMs?: number;
}

export interface OutboundMessagePayload {
  id: string;
  text: string;
  kind: OutboundMessageKind;
  priority: MessagePriority;
  createdAt: string;
}

export interface SyncThreadChatResponse {
  thread: {
    id: string;
    name: string | null;
    model: string | null;
    status: ThreadStatus;
    updatedAt: string;
  };
  outboundMessage?: OutboundMessagePayload;
  serverTime: string;
}

export interface ThreadListItem {
  id: string;
  name: string | null;
  model: string | null;
  status: ThreadStatus;
  updatedAt: string;
  createdAt: string;
  unreadCount: number;
  lastMessageText: string | null;
  lastMessageCreatedAt: string | null;
}

export interface ThreadMessageListItem {
  id: string;
  threadId: string;
  direction: MessageDirection;
  kind: string;
  priority: MessagePriority;
  text: string;
  deliveryStatus: DeliveryStatus | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
}

export type HubWsEvent =
  | {
      type: "thread.updated";
      payload: { thread: ThreadListItem };
    }
  | {
      type: "thread.deleted";
      payload: { threadId: string; terminatedAt: string };
    }
  | {
      type: "message.created";
      payload: { message: ThreadMessageListItem };
    }
  | {
      type: "message.status_changed";
      payload: {
        messageId: string;
        threadId: string;
        deliveryStatus: DeliveryStatus;
        updatedAt: string;
      };
    }
  | {
      type: "thread.read_updated";
      payload: { threadId: string; lastReadMessageId: string | null };
    };
