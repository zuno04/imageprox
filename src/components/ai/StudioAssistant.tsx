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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isOnDeviceAiSupported } from "@/lib/aiNaming";
import {
  planStudioTask,
  smartCropFiles,
  enhanceFiles,
  scanDocumentFiles,
  runGoogleGeminiImageEdit,
  runGeminiByokImageEdit,
  runOpenAiByokImageEdit,
} from "@/lib/studioAgent";
import {
  disconnectGoogleGemini,
  getGoogleClientId,
  isGoogleGeminiConnected,
  signInWithGoogleForGemini,
} from "@/lib/googleGeminiOAuth";
import {
  BYOK_PROVIDERS,
  getActiveByokProviderId,
  getByokProviderInfo,
  hasByokKey,
  removeEncryptedByokKey,
  saveEncryptedByokKey,
  setActiveByokProviderId,
  verifyByokKey,
  type ByokProviderId,
} from "@/lib/aiProviders";
import {
  AI_SLASH_COMMANDS,
  EXTERNAL_AI_PLATFORMS,
  type ExternalAiPlatform,
} from "@/lib/aiCommands";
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
  const [geminiConnected, setGeminiConnected] = useState(() =>
    isGoogleGeminiConnected()
  );
  const [connectingGemini, setConnectingGemini] = useState(false);
  const [byokOpen, setByokOpen] = useState(false);
  const [byokProvider, setByokProvider] = useState<ByokProviderId>(
    () => getActiveByokProviderId() ?? "gemini"
  );
  const [activeByok, setActiveByok] = useState<ByokProviderId | null>(() =>
    getActiveByokProviderId()
  );
  const [byokKeyInput, setByokKeyInput] = useState("");
  const [byokConfirmed, setByokConfirmed] = useState(false);
  const [verifyingByok, setVerifyingByok] = useState(false);
  const hasGoogleClientId = Boolean(getGoogleClientId());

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
        if (plan.nanoBananaPrompt && isGoogleGeminiConnected()) {
          try {
            workingFiles = await runGoogleGeminiImageEdit(
              workingFiles,
              plan.nanoBananaPrompt
            );
            edited = true;
          } catch {
            workingFiles = await enhanceFiles(
              workingFiles,
              plan.enhance ?? { autoColor: true, deblur: true, denoise: true }
            );
            edited = true;
          }
        } else if (
          plan.nanoBananaPrompt &&
          getActiveByokProviderId() === "gemini"
        ) {
          try {
            workingFiles = await runGeminiByokImageEdit(
              workingFiles,
              plan.nanoBananaPrompt
            );
            edited = true;
          } catch {
            workingFiles = await enhanceFiles(
              workingFiles,
              plan.enhance ?? { autoColor: true, deblur: true, denoise: true }
            );
            edited = true;
          }
        } else if (
          plan.nanoBananaPrompt &&
          getActiveByokProviderId() === "openai"
        ) {
          try {
            workingFiles = await runOpenAiByokImageEdit(
              workingFiles,
              plan.nanoBananaPrompt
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
          universalPrompt: plan.universalPrompt,
          externalPrompt:
            plan.universalPrompt || (plan.suggestConnectGemini ? trimmed : undefined),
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
              {geminiConnected
                ? "Google Gemini Connected"
                : activeByok
                  ? `${getByokProviderInfo(activeByok).shortName} (Encrypted Vault)`
                  : hasOnDeviceAi
                    ? t("bot.modeOnDevice")
                    : t("bot.modeLocalNlu")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            variant={geminiConnected ? "secondary" : "outline"}
            size="sm"
            className="h-9 px-2.5 text-[11px] gap-1.5"
            onClick={() => setAiLauncherOpen((v) => !v)}
            title="Connect your Google Gemini account or open AI apps"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                geminiConnected || activeByok ? "bg-emerald-500" : "bg-amber-400"
              }`}
              aria-hidden="true"
            />
            <span>
              {geminiConnected
                ? "Gemini"
                : activeByok
                  ? getByokProviderInfo(activeByok).shortName
                  : "Connect AI"}
            </span>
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
          {geminiConnected ? (
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                Google Gemini Linked (OAuth)
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[11px] text-destructive"
                onClick={() => {
                  disconnectGoogleGemini();
                  setGeminiConnected(false);
                  toast.info("Disconnected Google Gemini.");
                }}
              >
                Disconnect
              </Button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <p className="font-semibold">Connect directly to Google Gemini</p>
              {hasGoogleClientId ? (
                <Button
                  type="button"
                  size="sm"
                  className="w-full min-h-9 gap-1.5"
                  disabled={connectingGemini}
                  onClick={async () => {
                    setConnectingGemini(true);
                    try {
                      await signInWithGoogleForGemini();
                      setGeminiConnected(true);
                      setAiLauncherOpen(false);
                      toast.success("Google Gemini connected to ProxBot AI!");
                    } catch {
                      toast.error("Google sign-in was cancelled or failed.");
                    } finally {
                      setConnectingGemini(false);
                    }
                  }}
                >
                  {connectingGemini ? (
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles size={14} aria-hidden="true" />
                  )}
                  Sign in with Google (Link Gemini)
                </Button>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Using built-in Chrome Gemini Nano + Local NLU. (Set{" "}
                  <code>VITE_GOOGLE_CLIENT_ID</code> to enable Google OAuth sign-in.)
                </p>
              )}
            </div>
          )}

          <div className="pt-1.5 border-t space-y-1.5">
            <button
              type="button"
              onClick={() => setByokOpen((v) => !v)}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              {byokOpen
                ? "Hide Own API Key (AES-256-GCM)"
                : "Other AIs: Use Your Own API Key (Encrypted)"}
            </button>

            {byokOpen && (
              <div className="space-y-2 pt-1">
                <p className="text-[10px] text-muted-foreground leading-snug">
                  <strong>100% Serverless &amp; Client-Only:</strong> ImageProx has no backend and never sees your secrets. Your key is encrypted locally with Web Crypto AES-256-GCM. We encourage generating and using a <strong>free-tier key</strong> (e.g. Gemini or Qwen).
                </p>
                <div className="flex flex-wrap gap-1">
                  {BYOK_PROVIDERS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setByokProvider(p.id);
                        setByokKeyInput("");
                        if (hasByokKey(p.id)) {
                          setActiveByokProviderId(p.id);
                          setActiveByok(p.id);
                        }
                      }}
                      className={`px-2 py-1 rounded border text-[10px] font-medium ${
                        byokProvider === p.id
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background hover:bg-muted"
                      }`}
                    >
                      {p.shortName}
                      {hasByokKey(p.id) ? " •" : ""}
                    </button>
                  ))}
                </div>
                {(() => {
                  const info = getByokProviderInfo(byokProvider);
                  return (
                    <div className="p-2 rounded-lg border bg-background/80 space-y-1 text-[10px]">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            info.isFreeTier
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {info.tierLabel}
                        </span>
                        <a
                          href={info.keyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary font-medium hover:underline"
                        >
                          Get {info.shortName} key
                          <ExternalLink size={10} aria-hidden="true" />
                        </a>
                      </div>
                      <ol className="list-decimal list-inside space-y-0.5 text-muted-foreground">
                        {info.steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  );
                })()}
                <label className="flex items-start gap-2 text-[10px] text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={byokConfirmed}
                    onChange={(e) => setByokConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-border"
                  />
                  <span>
                    I confirm providing my own API key to be encrypted locally in this browser, and I bear sole responsibility for its usage.
                  </span>
                </label>
                <div className="flex gap-1.5">
                  <Input
                    type="password"
                    value={byokKeyInput}
                    onChange={(e) => setByokKeyInput(e.target.value)}
                    placeholder={getByokProviderInfo(byokProvider).placeholder}
                    className="h-8 text-xs"
                    aria-label={`${getByokProviderInfo(byokProvider).shortName} API Key`}
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 px-2.5 text-[11px]"
                    disabled={verifyingByok || !byokKeyInput.trim() || !byokConfirmed}
                    onClick={async () => {
                      const raw = byokKeyInput.trim();
                      setVerifyingByok(true);
                      try {
                        const ok = await verifyByokKey(byokProvider, raw);
                        if (!ok) {
                          toast.error("Key verification failed.");
                          return;
                        }
                        const saved = await saveEncryptedByokKey(byokProvider, raw);
                        if (!saved) {
                          toast.error("Web Crypto vault unavailable.");
                          return;
                        }
                        setByokKeyInput("");
                        setActiveByok(byokProvider);
                        toast.success(
                          `${getByokProviderInfo(byokProvider).shortName} key encrypted (AES-256-GCM).`
                        );
                      } finally {
                        setVerifyingByok(false);
                      }
                    }}
                  >
                    {verifyingByok ? (
                      <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                    ) : (
                      "Encrypt"
                    )}
                  </Button>
                  {hasByokKey(byokProvider) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2 text-[11px] text-destructive"
                      onClick={() => {
                        removeEncryptedByokKey(byokProvider);
                        setActiveByok(getActiveByokProviderId());
                        toast.info("Encrypted key deleted.");
                      }}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="pt-1.5 border-t space-y-1.5">
            <p className="text-[10px] text-muted-foreground">
              Or copy image &amp; open directly in:
            </p>
            <div className="flex flex-wrap gap-1.5">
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
