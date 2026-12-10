import React, { useState, useRef, useEffect, useMemo } from "react";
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
  ExternalLink,
  Copy,
  Slash,
  LogIn,
  LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isOnDeviceAiSupported } from "@/lib/aiNaming";
import {
  planStudioTask,
  smartCropFiles,
  enhanceFiles,
  scanDocumentFiles,
  runConnectedAiEditOnFiles,
} from "@/lib/studioAgent";
import {
  AI_SLASH_COMMANDS,
  EXTERNAL_AI_PLATFORMS,
  type ExternalAiPlatform,
} from "@/lib/aiCommands";
import {
  CONNECTED_AI_MODELS,
  disconnectAiAccount,
  getSelectedAiModelId,
  isAiAccountConnected,
  setSelectedAiModelId,
  startAiOAuthLogin,
  type ConnectedModelId,
} from "@/lib/aiOAuth";
import { copyImageFileToClipboard } from "@/lib/share";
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
  externalPrompt?: string;
  universalPrompt?: string;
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
  const [aiLauncherOpen, setAiLauncherOpen] = useState(false);
  const [lastPrompt, setLastPrompt] = useState("");
  const [oauthConnected, setOauthConnected] = useState(() =>
    isAiAccountConnected()
  );
  const [selectedModel, setSelectedModel] = useState<ConnectedModelId>(() =>
    getSelectedAiModelId()
  );

  const [messages, setMessages] = useState<Message[]>(() => {
    const evolvedChips = loadOrganism()
      .skills.slice(0, 2)
      .map((s) => s.prompt);
    const chips = Array.from(
      new Set([
        "/studioquality",
        "/identitylock",
        "/upscale",
        "/cleanup",
        "/deglare",
        t("bot.chipProfile"),
        ...evolvedChips,
      ])
    ).slice(0, 6);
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
    if (open) {
      setOauthConnected(isAiAccountConnected());
      setSelectedModel(getSelectedAiModelId());
    }
  }, [open]);

  const slashMatches = useMemo(() => {
    const trimmed = input.trimStart();
    if (!trimmed.startsWith("/")) return [];
    const lastToken = trimmed.split(/\s+/).pop()?.toLowerCase() || "/";
    if (!lastToken.startsWith("/")) return [];
    return AI_SLASH_COMMANDS.filter(
      (c) =>
        c.command.includes(lastToken) ||
        c.title.toLowerCase().includes(lastToken.slice(1)) ||
        c.aliases?.some((a) => a.includes(lastToken))
    ).slice(0, 6);
  }, [input]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open, busy, aiLauncherOpen]);

  useEffect(() => {
    if (open && externalPrompt) {
      const next = externalPrompt;
      onClearExternalPrompt?.();
      void sendPromptRef.current(next);
    }
  }, [open, externalPrompt, onClearExternalPrompt]);

  if (!open) return null;

  const activeModelInfo =
    CONNECTED_AI_MODELS.find((m) => m.id === selectedModel) ??
    CONNECTED_AI_MODELS[0];

  const openExternalAiWindow = async (
    target: ExternalAiPlatform,
    promptOverride?: string
  ) => {
    const promptToUse = (promptOverride ?? lastPrompt) || input.trim();
    if (files[0]) {
      const copied = await copyImageFileToClipboard(files[0]);
      if (copied) {
        toast.success(
          `Image copied! Paste (Ctrl+V) in ${target.name} to edit.`
        );
      } else {
        toast.info(`Opening ${target.name} — attach your image there.`);
      }
    } else if (promptToUse && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(promptToUse).catch(() => {});
      toast.info(`Opening ${target.name} in a new window...`);
    }

    const url = target.buildUrl(promptToUse);
    window.open(
      url,
      "_blank",
      "noopener,noreferrer,width=1024,height=760"
    );
  };

  const copyUniversalPrompt = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(
        "Universal prompt copied! Works in Gemini, ChatGPT, Claude, Grok, Meta AI, Qwen & DeepSeek."
      );
    } catch {
      toast.error("Could not copy prompt.");
    }
  };

  const sendPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    setLastPrompt(trimmed);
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
            universalPrompt: plan.universalPrompt,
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
        if (plan.nanoBananaPrompt && isAiAccountConnected()) {
          try {
            workingFiles = await runConnectedAiEditOnFiles(
              workingFiles,
              plan.nanoBananaPrompt
            );
            edited = true;
          } catch {
            // Fall back to local Canvas DSP if generative model fails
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
          universalPrompt: plan.universalPrompt,
          externalPrompt:
            !oauthConnected && (plan.universalPrompt || plan.suggestConnectGemini)
              ? plan.universalPrompt || trimmed
              : undefined,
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
              {oauthConnected
                ? `${activeModelInfo.label} (OAuth Connected)`
                : hasOnDeviceAi
                  ? t("bot.modeOnDevice")
                  : t("bot.modeLocalNlu")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            variant={oauthConnected ? "secondary" : "outline"}
            size="sm"
            className="h-9 px-2.5 text-[11px] gap-1.5"
            onClick={() => setAiLauncherOpen((v) => !v)}
            title="Connect AI Account (OAuth) or select Gemini, ChatGPT, Claude, Qwen, DeepSeek, Grok, Meta"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                oauthConnected ? "bg-emerald-500" : "bg-amber-400"
              }`}
              aria-hidden="true"
            />
            <span>{oauthConnected ? activeModelInfo.label : "Connect AI"}</span>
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

      {aiLauncherOpen && (
        <div className="p-3 border-b bg-muted/40 space-y-2.5 text-xs">
          {oauthConnected ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  In-App AI Connected (OAuth)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px] text-destructive gap-1"
                  onClick={() => {
                    disconnectAiAccount();
                    setOauthConnected(false);
                    toast.info("Disconnected AI account.");
                  }}
                >
                  <LogOut size={11} aria-hidden="true" />
                  Disconnect
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Active AI brain for ProxBot NLU &amp; Studio:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {CONNECTED_AI_MODELS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedModel(m.id);
                      setSelectedAiModelId(m.id);
                      toast.success(`ProxBot switched to ${m.label}`);
                    }}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      selectedModel === m.id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background hover:bg-muted"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold">
                Select AI Brain for ProxBot NLU (No API key)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {CONNECTED_AI_MODELS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedModel(m.id);
                      setSelectedAiModelId(m.id);
                    }}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      selectedModel === m.id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background hover:bg-muted"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                className="w-full min-h-9 gap-1.5"
                onClick={() => void startAiOAuthLogin()}
              >
                <LogIn size={14} aria-hidden="true" />
                Connect {activeModelInfo.label} via OAuth (No API Key)
              </Button>
              <div className="pt-1.5 border-t space-y-1.5">
                <p className="text-[10px] text-muted-foreground">
                  Or open in external tab (copies image to clipboard):
                </p>
                <div className="flex flex-wrap gap-1">
                  {EXTERNAL_AI_PLATFORMS.map((target) => (
                    <Button
                      key={target.id}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[10px] gap-1 px-2"
                      onClick={() => openExternalAiWindow(target)}
                    >
                      <ExternalLink size={10} aria-hidden="true" />
                      {target.name}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          )}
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

            {m.universalPrompt && (
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="min-h-8 text-[11px] gap-1"
                  onClick={() => copyUniversalPrompt(m.universalPrompt!)}
                >
                  <Copy size={11} aria-hidden="true" />
                  Copy Universal Prompt
                </Button>
              </div>
            )}

            {m.externalPrompt && (
              <div className="flex flex-wrap gap-1.5">
                {EXTERNAL_AI_PLATFORMS.map((target) => (
                  <Button
                    key={target.id}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-8 text-[11px] gap-1 px-2"
                    onClick={() => openExternalAiWindow(target, m.externalPrompt)}
                  >
                    <ExternalLink size={10} aria-hidden="true" />
                    {target.name}
                  </Button>
                ))}
              </div>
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

      {/* Slash-Command Autocomplete */}
      {slashMatches.length > 0 && (
        <div className="border-t bg-muted/60 px-2.5 py-2 space-y-1 max-h-40 overflow-y-auto">
          {slashMatches.map((cmd) => (
            <button
              key={cmd.command}
              type="button"
              onClick={() => sendPrompt(cmd.command)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-background flex items-center justify-between gap-2 text-xs transition-colors"
            >
              <span className="font-mono font-semibold text-primary flex items-center gap-1 shrink-0">
                <Slash size={11} aria-hidden="true" />
                {cmd.command.slice(1)}
              </span>
              <span className="text-[11px] text-muted-foreground truncate">
                {cmd.shortDesc}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="p-2.5 border-t flex items-center gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={busy}
          placeholder="Type /studioquality, /identitylock, /upscale..."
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
