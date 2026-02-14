export type ThreadStatus = "idle" | "busy" | "blocked" | "done";
export type MessageDirection = "agent_to_hub" | "hub_to_agent";
export type MessageKind = "task" | "followup" | "note" | "update" | "question" | "result";
export type MessagePriority = "low" | "normal" | "high";
export type DeliveryStatus = "queued" | "inflight" | "acked";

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
  kind: MessageKind;
  priority: MessagePriority;
  text: string;
  deliveryStatus: DeliveryStatus | null;
  createdAt: string;
  updatedAt: string;
}

export interface HubEventThreadUpdated {
  type: "thread.updated";
  payload: { thread: ThreadListItem };
}

export interface HubEventMessageCreated {
  type: "message.created";
  payload: { message: ThreadMessageListItem };
}

export interface HubEventThreadDeleted {
  type: "thread.deleted";
  payload: {
    threadId: string;
    terminatedAt: string;
  };
}

export interface HubEventMessageStatusChanged {
  type: "message.status_changed";
  payload: {
    messageId: string;
    threadId: string;
    deliveryStatus: DeliveryStatus;
    updatedAt: string;
  };
}

export interface HubEventThreadReadUpdated {
  type: "thread.read_updated";
  payload: {
    threadId: string;
    lastReadMessageId: string | null;
  };
}

export type HubWsEvent =
  | HubEventThreadUpdated
  | HubEventThreadDeleted
  | HubEventMessageCreated
  | HubEventMessageStatusChanged
  | HubEventThreadReadUpdated;
