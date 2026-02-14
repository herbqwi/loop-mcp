import { Bot, MessageSquare, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import type { AppSidebarModel } from "@/hooks/use-app";
import { safeText, truncateMiddle } from "@/lib/text";
import { cn } from "@/lib/utils";
import type { ThreadListItem } from "@/types";

function statusTone(status: ThreadListItem["status"]): string {
  if (status === "busy") {
    return "bg-amber-500/20 text-amber-200";
  }
  if (status === "blocked") {
    return "bg-rose-500/20 text-rose-200";
  }
  if (status === "done") {
    return "bg-emerald-500/20 text-emerald-200";
  }
  return "bg-sky-500/20 text-sky-200";
}

function formatActivityTime(value: string | null): string {
  if (!value) {
    return "No activity";
  }
  const date = new Date(value);
  const now = Date.now();
  const diffMs = now - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);

  if (!Number.isFinite(diffMinutes) || diffMinutes < 0) {
    return "Just now";
  }
  if (diffMinutes < 1) {
    return "Just now";
  }
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }
  return date.toLocaleDateString();
}

interface ThreadSidebarProps {
  sidebar: AppSidebarModel;
}

export function ThreadSidebar(props: ThreadSidebarProps) {
  return (
    <div className="flex h-full flex-col rounded-[var(--radius)] border border-[hsl(var(--border))] bg-[hsl(var(--card)/0.7)] shadow-[0_18px_60px_-35px_rgba(0,0,0,0.85)]">
      <div className="border-b border-[hsl(var(--border))] px-4 py-4">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[hsl(var(--muted-foreground))]">
          Live Threads
        </p>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[hsl(var(--muted-foreground))]" />
          <Input
            value={props.sidebar.search}
            onChange={(event) => props.sidebar.onSearchChange(event.target.value)}
            placeholder="Search thread ID or model"
            className="pl-9"
          />
        </div>
      </div>
      <ScrollArea className="flex-1 p-2">
        <div className="space-y-2">
          {props.sidebar.isLoading &&
            Array.from({ length: 6 }).map((_, index) => {
              return (
                <div
                  key={`loading-${index}`}
                  className="rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card)/0.55)] p-3"
                >
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="mt-2 h-3 w-full" />
                </div>
              );
            })}
          {!props.sidebar.isLoading &&
            props.sidebar.threads.map((thread) => {
              const isActive = props.sidebar.selectedThreadId === thread.id;
              const displayName = safeText(thread.name, thread.id);
              const displayId = truncateMiddle(thread.id, 18, 10);
              const modelLabel = safeText(thread.model, "model: unknown");
              const messagePreview = safeText(thread.lastMessageText, "No messages yet");
              const activity = formatActivityTime(thread.lastMessageCreatedAt ?? thread.updatedAt);

              return (
                <button
                  key={thread.id}
                  type="button"
                  className={cn(
                    "w-full rounded-lg border px-3 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))]",
                    isActive
                      ? "border-[hsl(var(--primary)/0.75)] bg-[hsl(var(--primary)/0.12)] shadow-[0_14px_35px_-22px_rgba(250,142,37,0.8)]"
                      : "border-[hsl(var(--border))] bg-[hsl(var(--card)/0.45)] hover:border-[hsl(var(--primary)/0.38)] hover:bg-[hsl(var(--card)/0.78)]"
                  )}
                  onClick={() => props.sidebar.onSelectThread(thread.id)}
                  title={thread.id}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-clamp-1 overflow-anywhere text-sm font-semibold text-[hsl(var(--foreground))]">
                        {displayName}
                      </p>
                      <p className="font-mono-ops text-clamp-1 text-[11px] tracking-wide text-[hsl(var(--muted-foreground))]">
                        {displayId}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-mono-ops text-[10px] text-[hsl(var(--muted-foreground))]">{activity}</span>
                      {thread.unreadCount > 0 && (
                        <Badge className="min-w-7 justify-center bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]">
                          {thread.unreadCount}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex min-w-0 items-center gap-2 text-xs text-[hsl(var(--muted-foreground))]">
                    <Badge variant="outline" className={cn("capitalize", statusTone(thread.status))}>
                      {thread.status}
                    </Badge>
                    <span className="text-clamp-1 overflow-anywhere">{modelLabel}</span>
                  </div>
                  <div className="mt-3 flex items-start gap-2 text-xs text-[hsl(var(--muted-foreground))]">
                    <MessageSquare className="mt-[1px] h-3.5 w-3.5 shrink-0" />
                    <span className="text-clamp-2 overflow-anywhere leading-[1.25rem]">{messagePreview}</span>
                  </div>
                </button>
              );
            })}
          {!props.sidebar.isLoading && props.sidebar.threads.length === 0 && (
            <div className="rounded-lg border border-dashed border-[hsl(var(--border))] bg-[hsl(var(--card)/0.35)] px-4 py-10 text-center">
              <Bot className="mx-auto h-5 w-5 text-[hsl(var(--muted-foreground))]" />
              <p className="mt-3 text-sm text-[hsl(var(--muted-foreground))]">No threads match your search.</p>
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
