import { useState } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";

import type { MessagePriority } from "@/types";

type ChatComposerKind = "task" | "followup" | "note";

export interface ChatComposerSendPayload {
  text: string;
  kind: ChatComposerKind;
  priority: MessagePriority;
}

export interface ChatComposerOptions {
  disabled: boolean;
  isSending: boolean;
  onSend: (payload: ChatComposerSendPayload) => Promise<void>;
}

export interface UseChatComposerResult {
  text: string;
  kind: ChatComposerKind;
  priority: MessagePriority;
  disabled: boolean;
  isSending: boolean;
  canSend: boolean;
  placeholder: string;
  onKindChange: (value: string) => void;
  onPriorityChange: (value: string) => void;
  onTextInputChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  onTextInputKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onSubmitClick: () => void;
}

export function useChatComposer(options: ChatComposerOptions): UseChatComposerResult {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<ChatComposerKind>("task");
  const [priority, setPriority] = useState<MessagePriority>("normal");

  const submit = async () => {
    const normalized = text.trim();
    if (!normalized || options.disabled || options.isSending) {
      return;
    }
    await options.onSend({ text: normalized, kind, priority });
    setText("");
  };

  const onKindChange = (value: string) => {
    if (value === "task" || value === "followup" || value === "note") {
      setKind(value);
    }
  };

  const onPriorityChange = (value: string) => {
    if (value === "low" || value === "normal" || value === "high") {
      setPriority(value);
    }
  };

  const onTextInputChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setText(event.target.value);
  };

  const onTextInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void submit();
    }
  };

  const onSubmitClick = () => {
    void submit();
  };

  const placeholder = options.disabled
    ? "Select a thread from the sidebar to send a message."
    : "Type operator instructions for this thread...";

  const canSend = !options.disabled && !options.isSending && text.trim().length > 0;

  return {
    text,
    kind,
    priority,
    disabled: options.disabled,
    isSending: options.isSending,
    canSend,
    placeholder,
    onKindChange,
    onPriorityChange,
    onTextInputChange,
    onTextInputKeyDown,
    onSubmitClick,
  };
}
