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
  KeyRound,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isOnDeviceAiSupported } from "@/lib/aiNaming";
import {
  planStudioTask,
  smartCropFiles,
  enhanceFiles,
  scanDocumentFiles,
  runGenerativeEditOnFiles,
} from "@/lib/studioAgent";
import {
  AI_PROVIDERS,
  clearProviderApiKey,
  getActiveProviderAuth,
  getActiveProviderId,
  getProviderApiKey,
  getProviderInfo,
  setActiveProviderId,
  setProviderApiKey,
  verifyProviderKey,
  type AiProviderId,
} from "@/lib/aiProviders";
import { exportImagesToPdf } from "@/lib/pdfExport";
import { exportImagesToPptx } from "@/lib/pptxExport";
import { assimilateOrganismSkill, loadOrganism } from "@/lib/organism";
import { toast } from "sonner";
import type { ConvertedImage, ProcessingOptions } from "@/types";

interface Message {
  id: string;
  role: "bot" | "user";
  text: string;
  quickReplies?: string[];
  showFileActions?: boolean;
  showConnectAi?: boolean;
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
  externalPrompt?: string | null;
  onClearExternalPrompt?: () => void;
  onOrganismEvolved?: () => void;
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
  externalPrompt,
  onClearExternalPrompt,
  onOrganismEvolved,
}) => {
  const { t, i18n } = useTranslation();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(() =>
    getActiveProviderId()
  );
  const [keyInput, setKeyInput] = useState(() =>
    getProviderApiKey(getActiveProviderId())
  );
  const [activeAuth, setActiveAuth] = useState(() => getActiveProviderAuth());
  const [verifyingKey, setVerifyingKey] = useState(false);

  const [messages, setMessages] = useState<Message[]>(() => {
    const evolvedChips = loadOrganism()
      .skills.slice(0, 2)
      .map((s) => s.prompt);
    const chips = Array.from(
      new Set([
        t("bot.chipProfile"),
        t("bot.chipRestore"),
        t("bot.chipWeb"),
        t("bot.chipScanPdf"),
        ...evolvedChips,
      ])
    ).slice(0, 5);
    return [
      {
        id: "welcome",
        role: "bot",
        text: t("bot.welcome"),
        quickReplies: chips,
      },
    ];
  });
  const listRef = useRef<HTMLDivElement>(null);
  const sendPromptRef = useRef<(text: string) => Promise<void>>(async () => {});
  const hasOnDeviceAi = isOnDeviceAiSupported();

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open, busy, aiPanelOpen]);

  useEffect(() => {
    if (open && externalPrompt) {
      const next = externalPrompt;
      onClearExternalPrompt?.();
      void sendPromptRef.current(next);
    }
  }, [open, externalPrompt, onClearExternalPrompt]);

  if (!open) return null;

  const selectedInfo = getProviderInfo(selectedProvider);
  const activeInfo = activeAuth ? getProviderInfo(activeAuth.provider) : null;

  const handleSelectProvider = (id: AiProviderId) => {
    setSelectedProvider(id);
    setKeyInput(getProviderApiKey(id));
    if (getProviderApiKey(id).length > 8) {
      setActiveProviderId(id);
      setActiveAuth(getActiveProviderAuth());
    }
  };

  const handleSaveProviderKey = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    setVerifyingKey(true);
    try {
      const valid = await verifyProviderKey(selectedProvider, trimmed);
      if (!valid) {
        toast.error(`Invalid ${selectedInfo.shortName} API key or network error.`);
        return;
      }
      setProviderApiKey(selectedProvider, trimmed);
      setActiveProviderId(selectedProvider);
      setActiveAuth(getActiveProviderAuth());
      setAiPanelOpen(false);
      toast.success(`${selectedInfo.shortName} connected locally in your browser!`);
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleDisconnectProvider = () => {
    clearProviderApiKey(selectedProvider);
    setKeyInput("");
    setActiveAuth(getActiveProviderAuth());
    toast.info(`${selectedInfo.shortName} key removed from browser storage.`);
  };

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
        firstFile: files[0],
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

        const auth = getActiveProviderAuth();
        if (
          plan.nanoBananaPrompt &&
          auth &&
          getProviderInfo(auth.provider).supportsImageEdit
        ) {
          try {
            workingFiles = await runGenerativeEditOnFiles(
              workingFiles,
              plan.nanoBananaPrompt,
              auth.provider,
              auth.apiKey
            );
            edited = true;
          } catch {
            workingFiles = await enhanceFiles(
              workingFiles,
              plan.enhance ?? { autoColor: true, deblur: true, denoise: true }
            );
            edited = true;
          }
        } else if (plan.enhance) {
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

      const didExecute = Boolean(
        edited ||
          plan.runProcess ||
          (plan.optionsPatch && Object.keys(plan.optionsPatch).length > 0) ||
          (plan.exportAction && plan.exportAction !== "none")
      );
      if (didExecute) {
        assimilateOrganismSkill(trimmed);
        onOrganismEvolved?.();
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now() + 1}`,
          role: "bot",
          text: plan.reply,
          quickReplies: plan.quickReplies,
          showConnectAi: plan.suggestConnectGemini && !activeAuth,
          executed: didExecute,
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

  sendPromptRef.current = sendPrompt;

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
      className="fixed bottom-16 lg:bottom-4 right-3 sm:right-6 z-40 w-[calc(100vw-1.5rem)] sm:w-[27rem] rounded-2xl border bg-card/95 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-primary/5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
            <Bot size={17} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{t("bot.title")}</p>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
              <ShieldCheck size={11} aria-hidden="true" />
              {activeInfo
                ? `${activeInfo.shortName} (BYOK)`
                : hasOnDeviceAi
                  ? t("bot.modeOnDevice")
                  : t("bot.modeLocalNlu")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            variant={activeInfo ? "secondary" : "outline"}
            size="sm"
            className="h-9 px-2.5 text-[11px] gap-1"
            onClick={() => setAiPanelOpen((v) => !v)}
            title="Connect Gemini, ChatGPT, Claude, Qwen, DeepSeek, or OpenRouter"
          >
            <KeyRound
              size={13}
              className={activeInfo ? "text-emerald-500" : ""}
              aria-hidden="true"
            />
            <span>{activeInfo ? activeInfo.shortName : "Connect AI"}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={() => onOpenChange(false)}
            aria-label={t("preview.close")}
          >
            <X size={17} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {aiPanelOpen && (
        <div className="p-3 border-b bg-muted/40 space-y-2.5 text-xs">
          <div className="flex flex-wrap gap-1">
            {AI_PROVIDERS.map((p) => {
              const hasKey = getProviderApiKey(p.id).length > 8;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectProvider(p.id)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    selectedProvider === p.id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background hover:bg-muted"
                  }`}
                >
                  {p.shortName}
                  {hasKey ? " •" : ""}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold truncate">{selectedInfo.name}</span>
            <a
              href={selectedInfo.keyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline shrink-0"
            >
              Get key
              <ExternalLink size={11} aria-hidden="true" />
            </a>
          </div>

          <p className="text-[11px] text-muted-foreground">
            {selectedInfo.note}. Stored only in your browser.
          </p>

          <div className="flex gap-1.5">
            <Input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={selectedInfo.placeholder}
              className="h-9 text-xs"
              aria-label={`${selectedInfo.shortName} API Key`}
            />
            <Button
              type="button"
              size="sm"
              className="h-9 px-3 shrink-0"
              disabled={verifyingKey || !keyInput.trim()}
              onClick={handleSaveProviderKey}
            >
              {verifyingKey ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                "Save"
              )}
            </Button>
            {getProviderApiKey(selectedProvider).length > 8 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-9 px-2 text-destructive shrink-0"
                onClick={handleDisconnectProvider}
              >
                Off
              </Button>
            )}
          </div>
        </div>
      )}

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

            {m.showConnectAi && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-9 text-xs gap-1.5"
                onClick={() => setAiPanelOpen(true)}
              >
                <KeyRound size={13} aria-hidden="true" />
                Connect Gemini / ChatGPT / Claude / Qwen / DeepSeek
              </Button>
            )}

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
            <span>Executing...</span>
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
