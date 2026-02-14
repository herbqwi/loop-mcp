import { useEffect, useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useChatComposer } from "@/hooks/use-chat-composer";
import type { UseChatComposerResult } from "@/hooks/use-chat-composer";
import { useHubRealtime } from "@/hooks/use-hub-realtime";
import { useMessageTimeline } from "@/hooks/use-message-timeline";
import type { UseMessageTimelineResult } from "@/hooks/use-message-timeline";
import { deleteThread, fetchThreadMessages, fetchThreads, markThreadRead, sendThreadMessage } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { safeText, truncateMiddle } from "@/lib/text";
import type { MessagePriority, ThreadListItem, ThreadMessageListItem } from "@/types";

interface ThreadsQueryData {
  threads: ThreadListItem[];
  nextCursor: string | null;
  serverTime: string;
}

interface MessagesQueryData {
  messages: ThreadMessageListItem[];
  nextCursor: string | null;
  serverTime: string;
}

interface AppSendMessageParams {
  threadId: string;
  text: string;
  kind: "task" | "followup" | "note";
  priority: MessagePriority;
  optimisticId: string;
}

interface ThreadReadParams {
  threadId: string;
  lastReadMessageId: string | null;
}

export interface AppSidebarModel {
  threads: ThreadListItem[];
  selectedThreadId: string | null;
  isLoading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  onSelectThread: (threadId: string) => void;
}

export interface UseAppResult {
  desktopSidebar: AppSidebarModel;
  mobileSidebar: AppSidebarModel;
  timeline: UseMessageTimelineResult;
  composer: UseChatComposerResult;
  mobileSidebarOpen: boolean;
  onMobileSidebarOpenChange: (nextOpen: boolean) => void;
  selectedThreadTitle: string | undefined;
  selectedThreadNameLabel: string;
  selectedThreadIdLabel: string;
  selectedThreadModelLabel: string;
  selectedThreadStatus: ThreadListItem["status"] | null;
  selectedThreadStatusClass: string;
  threadCount: number;
  threadsErrorMessage: string | null;
  canDeleteThread: boolean;
  isDeletingThread: boolean;
  onDeleteThreadClick: () => void;
}

function statusBadgeClass(status: ThreadListItem["status"]): string {
  if (status === "busy") {
    return "bg-amber-500/20 text-amber-100";
  }
  if (status === "blocked") {
    return "bg-rose-500/20 text-rose-100";
  }
  if (status === "done") {
    return "bg-emerald-500/20 text-emerald-100";
  }
  return "bg-sky-500/20 text-sky-100";
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "Unknown error";
}

export function useApp(): UseAppResult {
  const queryClient = useQueryClient();
  useHubRealtime();

  const [selectedThreadIdOverride, setSelectedThreadIdOverride] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const threadsQuery = useQuery({
    queryKey: queryKeys.threads,
    queryFn: () => fetchThreads(undefined, 100),
    refetchInterval: 20_000,
  });

  const threads = threadsQuery.data?.threads ?? [];

  let selectedThreadId: string | null = null;
  if (threads.length > 0) {
    selectedThreadId = selectedThreadIdOverride;
    if (!selectedThreadId || !threads.some((thread) => thread.id === selectedThreadId)) {
      selectedThreadId = threads[0].id;
    }
  }

  const normalizedSearch = search.trim().toLowerCase();
  const filteredThreads = normalizedSearch
    ? threads.filter((thread) => {
        return (
          thread.id.toLowerCase().includes(normalizedSearch) ||
          (thread.name ?? "").toLowerCase().includes(normalizedSearch) ||
          (thread.model ?? "").toLowerCase().includes(normalizedSearch)
        );
      })
    : threads;

  const messagesQuery = useQuery({
    queryKey: selectedThreadId ? queryKeys.messages(selectedThreadId) : ["messages", "none"],
    queryFn: () => fetchThreadMessages(selectedThreadId!, undefined, 200),
    enabled: !!selectedThreadId,
    refetchInterval: 15_000,
  });

  const { mutate: markThreadAsRead } = useMutation({
    mutationFn: (params: ThreadReadParams) => markThreadRead(params),
  });

  useEffect(() => {
    if (!selectedThreadId || !messagesQuery.data?.messages.length) {
      return;
    }
    const latestMessage = messagesQuery.data.messages[messagesQuery.data.messages.length - 1];
    markThreadAsRead({ threadId: selectedThreadId, lastReadMessageId: latestMessage.id });
  }, [markThreadAsRead, messagesQuery.data?.messages, selectedThreadId]);

  const { mutateAsync: sendMessage, isPending: isSendingMessage } = useMutation({
    mutationFn: (params: AppSendMessageParams) => sendThreadMessage(params),
    onMutate: async (params) => {
      const queryKey = queryKeys.messages(params.threadId);
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<MessagesQueryData>(queryKey);
      const optimisticMessage: ThreadMessageListItem = {
        id: params.optimisticId,
        threadId: params.threadId,
        direction: "hub_to_agent",
        kind: params.kind,
        priority: params.priority,
        text: params.text,
        deliveryStatus: "queued",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      queryClient.setQueryData<MessagesQueryData>(queryKey, (current) => {
        if (!current) {
          return {
            messages: [optimisticMessage],
            nextCursor: null,
            serverTime: new Date().toISOString(),
          };
        }
        return {
          ...current,
          messages: [...current.messages, optimisticMessage],
          serverTime: new Date().toISOString(),
        };
      });

      return { previous, threadId: params.threadId, optimisticId: params.optimisticId };
    },
    onError: (_error, variables, context) => {
      const queryKey = queryKeys.messages(variables.threadId);
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous);
        return;
      }

      queryClient.setQueryData<MessagesQueryData>(queryKey, (current) => {
        if (!current) {
          return current;
        }
        return {
          ...current,
          messages: current.messages.filter((message) => message.id !== variables.optimisticId),
        };
      });
    },
    onSuccess: (result, variables) => {
      const queryKey = queryKeys.messages(variables.threadId);
      queryClient.setQueryData<MessagesQueryData>(queryKey, (current) => {
        if (!current) {
          return {
            messages: [result.message],
            nextCursor: null,
            serverTime: result.serverTime,
          };
        }
        return {
          ...current,
          messages: current.messages
            .filter((message) => message.id !== variables.optimisticId)
            .concat(result.message)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
          serverTime: result.serverTime,
        };
      });
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.messages(variables.threadId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.threads });
    },
  });

  const { mutate: deleteThreadMutation, isPending: isDeletingThread } = useMutation({
    mutationFn: (threadId: string) => deleteThread(threadId),
    onSuccess: (_result, threadId) => {
      queryClient.setQueryData<ThreadsQueryData>(queryKeys.threads, (current) => {
        if (!current) {
          return current;
        }
        return {
          ...current,
          threads: current.threads.filter((thread) => thread.id !== threadId),
          serverTime: new Date().toISOString(),
        };
      });
      queryClient.removeQueries({ queryKey: queryKeys.messages(threadId) });
      setSelectedThreadIdOverride((current) => (current === threadId ? null : current));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.threads });
    },
  });

  const handleSendMessage = async (payload: {
    text: string;
    kind: "task" | "followup" | "note";
    priority: MessagePriority;
  }) => {
    if (!selectedThreadId) {
      return;
    }
    await sendMessage({
      threadId: selectedThreadId,
      text: payload.text,
      kind: payload.kind,
      priority: payload.priority,
      optimisticId: `optimistic-${crypto.randomUUID()}`,
    });
  };

  const handleDeleteThreadClick = () => {
    if (!selectedThreadId || isDeletingThread) {
      return;
    }
    const confirmed = window.confirm(
      "Delete this conversation now? The agent will receive STOP_LOOP immediately."
    );
    if (!confirmed) {
      return;
    }
    deleteThreadMutation(selectedThreadId);
  };

  const selectedThread = threads.find((thread) => thread.id === selectedThreadId) ?? null;
  const selectedMessages = messagesQuery.data?.messages ?? [];
  const selectedThreadStatus = selectedThread?.status ?? null;

  const desktopSidebar: AppSidebarModel = {
    threads: filteredThreads,
    selectedThreadId,
    isLoading: threadsQuery.isLoading,
    search,
    onSearchChange: setSearch,
    onSelectThread: setSelectedThreadIdOverride,
  };

  const mobileSidebar: AppSidebarModel = {
    threads: filteredThreads,
    selectedThreadId,
    isLoading: threadsQuery.isLoading,
    search,
    onSearchChange: setSearch,
    onSelectThread: (threadId) => {
      setSelectedThreadIdOverride(threadId);
      setMobileSidebarOpen(false);
    },
  };

  const composer = useChatComposer({
    disabled: !selectedThreadId,
    isSending: isSendingMessage,
    onSend: handleSendMessage,
  });

  const timeline = useMessageTimeline({
    isLoading: messagesQuery.isLoading,
    messages: selectedMessages,
  });

  return {
    desktopSidebar,
    mobileSidebar,
    timeline,
    composer,
    mobileSidebarOpen,
    onMobileSidebarOpenChange: setMobileSidebarOpen,
    selectedThreadTitle: selectedThread?.id,
    selectedThreadNameLabel: selectedThread ? safeText(selectedThread.name, selectedThread.id) : "Select a thread",
    selectedThreadIdLabel: selectedThread ? truncateMiddle(selectedThread.id, 26, 12) : "No active thread selected",
    selectedThreadModelLabel: selectedThread
      ? `Model: ${safeText(selectedThread.model, "unknown")}`
      : "Choose a thread to view messages",
    selectedThreadStatus,
    selectedThreadStatusClass: selectedThreadStatus ? statusBadgeClass(selectedThreadStatus) : "",
    threadCount: filteredThreads.length,
    threadsErrorMessage: threadsQuery.isError ? toErrorMessage(threadsQuery.error) : null,
    canDeleteThread: !!selectedThreadId && !isDeletingThread,
    isDeletingThread,
    onDeleteThreadClick: handleDeleteThreadClick,
  };
}
