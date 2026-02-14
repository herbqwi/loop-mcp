import { SendHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { UseChatComposerResult } from "@/hooks/use-chat-composer";

interface ChatComposerProps {
  composer: UseChatComposerResult;
}

export function ChatComposer(props: ChatComposerProps) {
  const composer = props.composer;

  return (
    <section className="border-t border-[hsl(var(--border))] bg-[hsl(var(--card)/0.6)] p-3">
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select value={composer.kind} onValueChange={composer.onKindChange} disabled={composer.disabled}>
          <SelectTrigger>
            <SelectValue placeholder="Message kind" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="task">Task</SelectItem>
            <SelectItem value="followup">Follow-up</SelectItem>
            <SelectItem value="note">Note</SelectItem>
          </SelectContent>
        </Select>
        <Select value={composer.priority} onValueChange={composer.onPriorityChange} disabled={composer.disabled}>
          <SelectTrigger>
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="low">Low priority</SelectItem>
            <SelectItem value="normal">Normal priority</SelectItem>
            <SelectItem value="high">High priority</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Textarea
          value={composer.text}
          onChange={composer.onTextInputChange}
          placeholder={composer.placeholder}
          disabled={composer.disabled}
          onKeyDown={composer.onTextInputKeyDown}
        />
        <Button type="button" className="w-full sm:w-auto" onClick={composer.onSubmitClick} disabled={!composer.canSend}>
          <SendHorizontal className="h-4 w-4" />
          {composer.isSending ? "Sending..." : "Send"}
        </Button>
      </div>
    </section>
  );
}
