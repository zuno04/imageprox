import React, { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Bot, Send, Sparkles, X, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isOnDeviceAiSupported } from "@/lib/aiNaming";
import type { OutputFormat, ProcessingOptions } from "@/types";

interface Message {
  id: string;
  role: "bot" | "user";
  text: string;
}

interface StudioAssistantProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageCount: number;
  convertedCount: number;
  onApplyOptions: (patch: Partial<ProcessingOptions>) => void;
  onTriggerProcess: () => void;
  onTriggerDownload: () => void;
}

function parseStudioIntent(
  input: string
): { replyKey: string; patch?: Partial<ProcessingOptions>; action?: "process" | "download" } {
  const q = input.toLowerCase();

  // Size parsing: e.g. "300kb", "0.5mb", "2 mb"
  const kbMatch = q.match(/(\d+(?:\.\d+)?)\s*kb/);
  const mbMatch = q.match(/(\d+(?:\.\d+)?)\s*mb/);
  const sizePatch: Partial<ProcessingOptions> = {};
  if (kbMatch) {
    sizePatch.maxSizeMB = Math.max(0.1, Number((parseFloat(kbMatch[1]) / 1024).toFixed(2)));
  } else if (mbMatch) {
    sizePatch.maxSizeMB = Math.max(0.1, parseFloat(mbMatch[1]));
  }

  if (/\b(avif)\b/.test(q)) {
    return {
      replyKey: "bot.appliedAvif",
      patch: { ...sizePatch, outputFormat: "image/avif", compressionMode: "lossy" },
    };
  }
  if (/\b(webp|web)\b/.test(q)) {
    return {
      replyKey: "bot.appliedWeb",
      patch: {
        outputFormat: "image/webp",
        maxSizeMB: sizePatch.maxSizeMB ?? 0.5,
        maxWidthOrHeight: 1920,
        compressionMode: "lossy",
        keepExif: false,
      },
    };
  }
  if (/\b(jpg|jpeg|email)\b/.test(q)) {
    return {
      replyKey: "bot.appliedJpeg",
      patch: {
        outputFormat: "image/jpeg",
        maxSizeMB: sizePatch.maxSizeMB ?? 0.3,
        maxWidthOrHeight: 1280,
        compressionMode: "lossy",
      },
    };
  }
  if (/\b(png|lossless|transparent)\b/.test(q)) {
    return {
      replyKey: "bot.appliedPng",
      patch: { ...sizePatch, outputFormat: "image/png" },
    };
  }
  if (/\b(privacy|strip|exif|gps)\b/.test(q)) {
    return {
      replyKey: "bot.appliedPrivacy",
      patch: { ...sizePatch, keepExif: false },
    };
  }
  if (/\b(process|compress|convert|run|start|go)\b/.test(q)) {
    return { replyKey: "bot.runningProcess", patch: sizePatch, action: "process" };
  }
  if (/\b(download|zip|save|export)\b/.test(q)) {
    return { replyKey: "bot.runningDownload", action: "download" };
  }
  if (Object.keys(sizePatch).length > 0) {
    return { replyKey: "bot.appliedSize", patch: sizePatch };
  }

  return { replyKey: "bot.help" };
}

const StudioAssistant: React.FC<StudioAssistantProps> = ({
  open,
  onOpenChange,
  imageCount,
  convertedCount,
  onApplyOptions,
  onTriggerProcess,
  onTriggerDownload,
}) => {
  const { t } = useTranslation();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>(() => [
    { id: "welcome", role: "bot", text: t("bot.welcome") },
  ]);
  const listRef = useRef<HTMLDivElement>(null);
  const hasOnDeviceAi = isOnDeviceAiSupported();

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  if (!open) return null;

  const sendPrompt = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const userMsg: Message = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };

    const intent = parseStudioIntent(trimmed);
    if (intent.patch && Object.keys(intent.patch).length > 0) {
      onApplyOptions(intent.patch);
    }
    if (intent.action === "process") {
      onTriggerProcess();
    } else if (intent.action === "download") {
      onTriggerDownload();
    }

    const botMsg: Message = {
      id: `b-${Date.now() + 1}`,
      role: "bot",
      text: t(intent.replyKey, {
        count: imageCount,
        converted: convertedCount,
        format: (intent.patch?.outputFormat as OutputFormat) ?? "",
      }),
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      sendPrompt(input);
    }
  };

  const quickChips = [
    t("bot.chipWeb"),
    t("bot.chipAvif"),
    t("bot.chipPrivacy"),
    t("bot.chipProcess"),
  ];

  return (
    <aside
      aria-label={t("bot.title")}
      className="fixed bottom-16 lg:bottom-4 right-3 sm:right-6 z-40 w-[calc(100vw-1.5rem)] sm:w-96 rounded-xl border bg-card/95 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b bg-primary/5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
            <Bot size={16} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{t("bot.title")}</p>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
              <ShieldCheck size={11} aria-hidden="true" />
              {hasOnDeviceAi ? t("bot.modeOnDevice") : t("bot.modeLocalNlu")}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onOpenChange(false)}
          aria-label={t("preview.close")}
        >
          <X size={16} aria-hidden="true" />
        </Button>
      </div>

      <div
        ref={listRef}
        className="p-3 space-y-2.5 max-h-64 overflow-y-auto text-sm"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex ${
              m.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <div
              className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                m.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground"
              }`}
            >
              {m.text}
            </div>
          </div>
        ))}
      </div>

      <div className="px-3 pb-2 flex flex-wrap gap-1.5">
        {quickChips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => sendPrompt(chip)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full border bg-background hover:bg-muted text-[11px] transition-colors"
          >
            <Sparkles size={10} className="text-primary" aria-hidden="true" />
            {chip}
          </button>
        ))}
      </div>

      <div className="p-2.5 border-t flex items-center gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t("bot.placeholder")}
          aria-label={t("bot.placeholder")}
          className="h-9 text-xs"
        />
        <Button
          type="button"
          size="icon"
          className="h-9 w-9 shrink-0"
          disabled={!input.trim()}
          onClick={() => sendPrompt(input)}
          aria-label={t("bot.send")}
        >
          <Send size={14} aria-hidden="true" />
        </Button>
      </div>
    </aside>
  );
};

export default StudioAssistant;
