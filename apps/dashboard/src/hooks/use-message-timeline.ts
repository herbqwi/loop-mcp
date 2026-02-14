import { useEffect, useState } from "react";

import { useVirtualizer } from "@tanstack/react-virtual";

import type { ThreadMessageListItem } from "@/types";

interface TimelineVirtualRow {
  message: ThreadMessageListItem;
  start: number;
}

export interface MessageTimelineOptions {
  isLoading: boolean;
  messages: ThreadMessageListItem[];
}

export interface UseMessageTimelineResult {
  isLoading: boolean;
  isEmpty: boolean;
  attachContainer: (element: HTMLDivElement | null) => void;
  rows: TimelineVirtualRow[];
  totalSize: number;
  formatTimestamp: (value: string) => string;
  statusLabel: (status: ThreadMessageListItem["deliveryStatus"]) => string;
  isHubMessage: (message: ThreadMessageListItem) => boolean;
}

export function useMessageTimeline(options: MessageTimelineOptions): UseMessageTimelineResult {
  const [containerElement, setContainerElement] = useState<HTMLDivElement | null>(null);
  const [stickToBottom, setStickToBottom] = useState(true);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: options.messages.length,
    getScrollElement: () => containerElement,
    estimateSize: () => 110,
    overscan: 8,
  });

  useEffect(() => {
    if (!containerElement) {
      return;
    }

    const onScroll = () => {
      const distanceFromBottom =
        containerElement.scrollHeight - containerElement.scrollTop - containerElement.clientHeight;
      setStickToBottom(distanceFromBottom < 120);
    };

    containerElement.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      containerElement.removeEventListener("scroll", onScroll);
    };
  }, [containerElement]);

  useEffect(() => {
    if (!stickToBottom || options.messages.length === 0) {
      return;
    }
    virtualizer.scrollToIndex(options.messages.length - 1, { align: "end", behavior: "smooth" });
  }, [options.messages.length, stickToBottom, virtualizer]);

  const rows: TimelineVirtualRow[] = [];
  for (const virtualItem of virtualizer.getVirtualItems()) {
    const message = options.messages[virtualItem.index];
    if (!message) {
      continue;
    }
    rows.push({ message, start: virtualItem.start });
  }

  const formatTimestamp = (value: string): string => {
    try {
      return new Date(value).toLocaleString();
    } catch {
      return value;
    }
  };

  const statusLabel = (status: ThreadMessageListItem["deliveryStatus"]): string => {
    if (!status) {
      return "";
    }
    return status.toUpperCase();
  };

  const isHubMessage = (message: ThreadMessageListItem): boolean => {
    return message.direction === "hub_to_agent";
  };

  return {
    isLoading: options.isLoading,
    isEmpty: options.messages.length === 0,
    attachContainer: setContainerElement,
    rows,
    totalSize: virtualizer.getTotalSize(),
    formatTimestamp,
    statusLabel,
    isHubMessage,
  };
}
