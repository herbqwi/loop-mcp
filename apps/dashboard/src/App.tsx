import { Menu, Sparkles, Trash2 } from "lucide-react";

import { ChatComposer } from "@/components/chat-composer";
import { MessageTimeline } from "@/components/message-timeline";
import { ThreadSidebar } from "@/components/thread-sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useApp } from "@/hooks/use-app";

export function App() {
  const app = useApp();

  return (
    <div className="h-dvh overflow-hidden p-2 sm:p-3">
      <main className="mx-auto h-full max-w-[1600px] overflow-hidden rounded-[calc(var(--radius)+0.25rem)] border border-[hsl(var(--border))] bg-[hsl(var(--card)/0.35)] p-2 shadow-[0_30px_90px_-40px_rgba(0,0,0,0.9)] sm:p-3">
        <div className="grid h-full min-h-0 grid-cols-1 gap-3 lg:grid-cols-[340px_1fr]">
          <aside className="hidden h-full lg:block">
            <ThreadSidebar sidebar={app.desktopSidebar} />
          </aside>

          <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-[var(--radius)] border border-[hsl(var(--border))] bg-[hsl(var(--card)/0.72)]">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[hsl(var(--border))] px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[hsl(var(--primary))]" />
                  <p className="text-xs font-semibold uppercase tracking-[0.26em] text-[hsl(var(--muted-foreground))]">
                    Loop Command Center
                  </p>
                  <Badge variant="outline" className="font-mono-ops text-[10px]">
                    {app.threadCount} threads
                  </Badge>
                </div>
                <p
                  className="text-clamp-1 mt-1 overflow-anywhere text-lg font-semibold text-[hsl(var(--foreground))]"
                  title={app.selectedThreadTitle}
                >
                  {app.selectedThreadNameLabel}
                </p>
                <p className="text-clamp-1 font-mono-ops text-[11px] tracking-wide text-[hsl(var(--muted-foreground))]">
                  {app.selectedThreadIdLabel}
                </p>
                <p className="text-clamp-1 text-xs text-[hsl(var(--muted-foreground))]">
                  {app.selectedThreadModelLabel}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {app.selectedThreadStatus && (
                  <Badge className={app.selectedThreadStatusClass}>{app.selectedThreadStatus}</Badge>
                )}
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={!app.canDeleteThread}
                  onClick={app.onDeleteThreadClick}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {app.isDeletingThread ? "Deleting..." : "Delete"}
                </Button>

                <Sheet open={app.mobileSidebarOpen} onOpenChange={app.onMobileSidebarOpenChange}>
                  <SheetTrigger asChild>
                    <Button variant="outline" size="icon" className="lg:hidden">
                      <Menu className="h-4 w-4" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="w-[90vw] p-3">
                    <SheetHeader>
                      <SheetTitle>Threads</SheetTitle>
                      <SheetDescription>Monitor and jump between active agents in real time.</SheetDescription>
                    </SheetHeader>
                    <div className="mt-3 h-[calc(100dvh-9.5rem)]">
                      <ThreadSidebar sidebar={app.mobileSidebar} />
                    </div>
                  </SheetContent>
                </Sheet>
              </div>
            </header>

            <Separator />
            <div className="min-h-0 flex-1">
              {app.threadsErrorMessage ? (
                <div className="flex h-full items-center justify-center px-6 text-center text-sm text-rose-200">
                  {app.threadsErrorMessage}
                </div>
              ) : (
                <MessageTimeline timeline={app.timeline} />
              )}
            </div>
            <ChatComposer composer={app.composer} />
          </section>
        </div>
      </main>
    </div>
  );
}
