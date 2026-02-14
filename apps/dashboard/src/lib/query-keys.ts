export const queryKeys = {
  threads: ["threads"] as const,
  messages: (threadId: string) => ["messages", threadId] as const,
};
