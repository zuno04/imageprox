import React, { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  Bot,
  Send,
  Sparkles,
  X,
  ShieldCheck,
  Loader2,
  Upload,
  Camera,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isOnDeviceAiSupported } from "@/lib/aiNaming";
import {
  planStudioTask,
  smartCropFiles,
  enhanceFiles,
  scanDocumentFiles,
} from "@/lib/studioAgent";
import { exportImagesToPdf } from "@/lib/pdfExport";
import { exportImagesToPptx } from "@/lib/pptxExport";
import { toast } from "sonner";
import type { ConvertedImage, ProcessingOptions } from "@/types";

interface Message {
  id: string;
  role: "bot" | "user";
  text: string;
  quickReplies?: string[];
  showFileActions?: boolean;
  executed?: boolean;
}

interface StudioAssistantProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: File[];
  convertedImages: ConvertedImage[];
  onReplaceFiles: (files: File[]) => void;
  onApplyOptions: (patch: Partial<ProcessingOptions>) => void;
  onScheduleProcess: () => void;
  onTriggerDownload: () => void;
  onOpenCamera: () => void;
  onOpenUpload: () => void;
}

const StudioAssistant: React.FC<StudioAssistantProps> = ({
  open,
  onOpenChange,
  files,
  convertedImages,
  onReplaceFiles,
  onApplyOptions,
  onScheduleProcess,
  onTriggerDownload,
  onOpenCamera,
  onOpenUpload,
}) => {
  const { t, i18n } = useTranslation();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: "welcome",
      role: "bot",
      text: t("bot.welcome"),
      quickReplies: [
        t("bot.chipProfile"),
        t("bot.chipRestore"),
        t("bot.chipWeb"),
        t("bot.chipScanPdf"),
      ],
    },
  ]);
  const listRef = useRef<HTMLDivElement>(null);
  const hasOnDeviceAi = isOnDeviceAiSupported();

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open, busy]);

  if (!open) return null;

  const sendPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    const userMsg: Message = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setBusy(true);

    try {
      const plan = await planStudioTask(trimmed, {
        imageCount: files.length,
        convertedCount: convertedImages.length,
        language: i18n.resolvedLanguage || i18n.language || "en",
      });

      if (plan.needsFiles) {
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now() + 1}`,
            role: "bot",
            text: plan.reply,
            showFileActions: true,
          },
        ]);
        return;
      }

      let workingFiles = files;
      let edited = false;

      if (workingFiles.length > 0) {
        if (plan.scanDoc) {
          workingFiles = await scanDocumentFiles(workingFiles);
          edited = true;
        }
        if (plan.smartCrop) {
          workingFiles = await smartCropFiles(workingFiles, plan.smartCrop);
          edited = true;
        }
        if (plan.enhance) {
          workingFiles = await enhanceFiles(workingFiles, plan.enhance);
          edited = true;
        }
        if (edited) {
          onReplaceFiles(workingFiles);
        }
      }

      if (plan.optionsPatch && Object.keys(plan.optionsPatch).length > 0) {
        onApplyOptions(plan.optionsPatch);
      }

      if (plan.runProcess && workingFiles.length > 0) {
        onScheduleProcess();
      }

      if (plan.exportAction === "download") {
        onTriggerDownload();
      } else if (plan.exportAction === "pdf" && convertedImages.length > 0) {
        await exportImagesToPdf(convertedImages, "imageprox-export.pdf");
        toast.success(t("export.pdfReady"));
      } else if (plan.exportAction === "pptx" && convertedImages.length > 0) {
        await exportImagesToPptx(convertedImages, "imageprox-slides.pptx");
        toast.success(t("export.pptxReady"));
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now() + 1}`,
          role: "bot",
          text: plan.reply,
          quickReplies: plan.quickReplies,
          executed: Boolean(
            edited ||
              plan.runProcess ||
              (plan.optionsPatch && Object.keys(plan.optionsPatch).length > 0) ||
              (plan.exportAction && plan.exportAction !== "none")
          ),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now() + 1}`,
          role: "bot",
          text: "Something went wrong while processing that request. Please try again.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      sendPrompt(input);
    }
  };

  return (
    <aside
      aria-label={t("bot.title")}
      className="fixed bottom-16 lg:bottom-4 right-3 sm:right-6 z-40 w-[calc(100vw-1.5rem)] sm:w-[26rem] rounded-2xl border bg-card/95 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b bg-primary/5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
            <Bot size={17} aria-hidden="true" />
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
          className="h-10 w-10"
          onClick={() => onOpenChange(false)}
          aria-label={t("preview.close")}
        >
          <X size={17} aria-hidden="true" />
        </Button>
      </div>

      <div
        ref={listRef}
        className="p-3 space-y-3 max-h-72 overflow-y-auto text-sm"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col gap-1.5 ${
              m.role === "user" ? "items-end" : "items-start"
            }`}
          >
            <div
              className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                m.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground"
              }`}
            >
              {m.executed && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400 mr-1.5">
                  <CheckCircle2 size={11} aria-hidden="true" />
                  Done
                </span>
              )}
              {m.text}
            </div>

            {m.showFileActions && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-10 text-xs gap-1.5"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenUpload();
                  }}
                >
                  <Upload size={13} aria-hidden="true" />
                  {t("mobile.tabUpload")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-10 text-xs gap-1.5"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenCamera();
                  }}
                >
                  <Camera size={13} aria-hidden="true" />
                  {t("camera.takePhoto")}
                </Button>
              </div>
            )}

            {m.quickReplies && m.quickReplies.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-w-full">
                {m.quickReplies.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    disabled={busy}
                    onClick={() => sendPrompt(reply)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border bg-background hover:bg-muted text-[11px] font-medium transition-colors text-left"
                  >
                    <Sparkles
                      size={10}
                      className="text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span>{reply}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {busy && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground px-2">
            <Loader2 size={14} className="animate-spin text-primary" aria-hidden="true" />
            <span>Executing on your device...</span>
          </div>
        )}
      </div>

      <div className="p-2.5 border-t flex items-center gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={busy}
          placeholder={t("bot.placeholder")}
          aria-label={t("bot.placeholder")}
          className="h-11 text-xs"
        />
        <Button
          type="button"
          size="icon"
          className="h-11 w-11 shrink-0"
          disabled={!input.trim() || busy}
          onClick={() => sendPrompt(input)}
          aria-label={t("bot.send")}
        >
          {busy ? (
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          ) : (
            <Send size={15} aria-hidden="true" />
          )}
        </Button>
      </div>
    </aside>
  );
};

export default StudioAssistant;
