import { Clock4 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { UseMessageTimelineResult } from "@/hooks/use-message-timeline";
import { cn } from "@/lib/utils";

interface MessageTimelineProps {
  timeline: UseMessageTimelineResult;
}

export function MessageTimeline(props: MessageTimelineProps) {
  const timeline = props.timeline;

  if (timeline.isLoading) {
    return (
      <div className="space-y-3 p-4">
        {Array.from({ length: 7 }).map((_, index) => (
          <div key={`loading-message-${index}`} className="space-y-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-20 w-full" />
          </div>
        ))}
      </div>
    );
  }

  if (timeline.isEmpty) {
    return (
      <div className="flex h-full items-center justify-center px-4 text-center text-sm text-[hsl(var(--muted-foreground))]">
        Select a thread and send your first message.
      </div>
    );
  }

  return (
    <div ref={timeline.attachContainer} className="h-full overflow-auto px-2 py-3">
      <div
        style={{
          height: `${timeline.totalSize}px`,
          width: "100%",
          position: "relative",
        }}
      >
        {timeline.rows.map((row) => {
          const fromHub = timeline.isHubMessage(row.message);
          return (
            <article
              key={row.message.id}
              className="absolute left-0 top-0 w-full px-2 py-1"
              style={{ transform: `translateY(${row.start}px)` }}
            >
              <div className={cn("flex", fromHub ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[85%] rounded-xl border px-4 py-3 shadow-sm sm:max-w-[72%]",
                    fromHub
                      ? "border-[hsl(var(--primary)/0.5)] bg-[hsl(var(--primary)/0.12)]"
                      : "border-[hsl(var(--border))] bg-[hsl(var(--card)/0.58)]"
                  )}
                >
                  <div className="mb-2 flex min-w-0 items-center gap-2 text-[11px] text-[hsl(var(--muted-foreground))]">
                    <span className={cn("font-semibold uppercase tracking-wider", fromHub && "text-[hsl(var(--primary))]")}>
                      {fromHub ? "Operator" : "Agent"}
                    </span>
                    <span className="text-clamp-1 font-mono-ops">{row.message.kind}</span>
                    {row.message.deliveryStatus && (
                      <Badge variant="outline" className="font-mono-ops text-[10px]">
                        {timeline.statusLabel(row.message.deliveryStatus)}
                      </Badge>
                    )}
                  </div>
                  <p className="overflow-anywhere whitespace-pre-wrap text-sm leading-relaxed text-[hsl(var(--foreground))]">
                    {row.message.text}
                  </p>
                  <div className="mt-2 flex items-center gap-1 text-[11px] text-[hsl(var(--muted-foreground))]">
                    <Clock4 className="h-3 w-3" />
                    <span>{timeline.formatTimestamp(row.message.createdAt)}</span>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
