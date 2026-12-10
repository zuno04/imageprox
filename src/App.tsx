import {
  useState,
  useCallback,
  useMemo,
  useRef,
  useEffect,
  Suspense,
  lazy,
} from "react";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { Bot, Zap, Download, ShieldCheck, Layers, Sparkles } from "lucide-react";

import FileRenderDownload from "./components/FileRenderDownload";
import FileUpload from "./components/FileUpload";
import ConvertAction from "./components/ConvertAction";
import { Header } from "./components/layout/Header";
import { Footer } from "./components/layout/Footer";
import ProcessingHistory from "./components/history/ProcessingHistory";
import CommandPalette, {
  CommandIcons,
  type CommandItem,
} from "./components/command/CommandPalette";
import StudioAssistant from "./components/ai/StudioAssistant";
import StudioHero3D from "./components/studio/StudioHero3D";
import { Button } from "./components/ui/button";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { saveHistoryEntry, createHistoryEntry } from "./lib/storage";
import { saveToLocalStorage } from "./lib/utils";
import { registerImageProxWebMcp } from "./lib/webmcp";
import {
  loadLifetimeStats,
  recordLifetimeSavings,
  type LifetimeStats,
} from "./lib/lifetimeStats";
import { createSampleStudioPhoto } from "./lib/sampleImage";
import { applyPreset, DEFAULT_OPTIONS } from "./lib/presets";
import type { ConvertedImage, PresetType, ProcessingOptions } from "./types";

const ShortcutsDialog = lazy(
  () => import("./components/help/ShortcutsDialog")
);
const BulkRenamer = lazy(() => import("./components/rename/BulkRenamer"));

interface LaunchParamsLike {
  files?: Array<{ getFile: () => Promise<File> }>;
}

interface LaunchQueueWindow extends Window {
  launchQueue?: {
    setConsumer: (cb: (launchParams: LaunchParamsLike) => void) => void;
  };
}

function App() {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();

  const [imagesToProcess, setImagesToProcess] = useState<File[]>([]);
  const [convertedImages, setConvertedImages] = useState<ConvertedImage[]>([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [renamerOpen, setRenamerOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [lifetimeStats, setLifetimeStats] = useState<LifetimeStats>(() =>
    loadLifetimeStats()
  );

  const openFilesRef = useRef<(() => void) | null>(null);
  const processRef = useRef<(() => void) | null>(null);
  const downloadAllRef = useRef<(() => void) | null>(null);
  const toggleViewRef = useRef<(() => void) | null>(null);

  // PWA File Handling API
  useEffect(() => {
    const win = window as LaunchQueueWindow;
    if (!win.launchQueue?.setConsumer) return;

    win.launchQueue.setConsumer(async (launchParams) => {
      if (!launchParams.files?.length) return;
      const loaded = await Promise.all(
        launchParams.files.map((handle) => handle.getFile())
      );
      if (loaded.length > 0) {
        setImagesToProcess((prev) => [...prev, ...loaded]);
        setConvertedImages([]);
      }
    });
  }, []);

  // Global Cmd/Ctrl+K for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // WebMCP tool registration
  const countsRef = useRef({ uploadedCount: 0, convertedCount: 0 });
  useEffect(() => {
    countsRef.current = {
      uploadedCount: imagesToProcess.length,
      convertedCount: convertedImages.length,
    };
  }, [imagesToProcess.length, convertedImages.length]);
  useEffect(() => {
    return registerImageProxWebMcp({
      getStats: () => countsRef.current,
    });
  }, []);

  const handleApplyEditToConvertedImage = ({
    newSrc,
    originalIndex,
  }: {
    newSrc: string;
    originalIndex: number;
  }) => {
    setConvertedImages((prevConverted) => {
      const updatedConverted = [...prevConverted];
      if (updatedConverted[originalIndex]) {
        updatedConverted[originalIndex] = {
          ...updatedConverted[originalIndex],
          image_data: newSrc,
        };
      }
      return updatedConverted;
    });
  };

  const handleApplyEditToUploadFile = async ({
    newSrc,
    originalIndex,
  }: {
    newSrc: string;
    originalIndex: number;
  }) => {
    if (!imagesToProcess[originalIndex]) return;

    const originalFile = imagesToProcess[originalIndex];
    const newFileName = `edited_${originalFile.name}`;

    try {
      const response = await fetch(newSrc);
      const blob = await response.blob();
      const newFile = new File([blob], newFileName, {
        type: blob.type || originalFile.type,
        lastModified: new Date().getTime(),
      });

      setImagesToProcess((prevFiles) => {
        const updatedFiles = [...prevFiles];
        updatedFiles[originalIndex] = newFile;
        return updatedFiles;
      });
    } catch (error) {
      console.error("Error converting edited image back to File:", error);
    }
  };

  const handleProcessingComplete = useCallback(
    (
      originalFiles: File[],
      converted: ConvertedImage[],
      options: ProcessingOptions
    ) => {
      const totalOriginalSize = converted.reduce((acc, img, idx) => {
        const src = originalFiles[img.sourceIndex ?? idx];
        return acc + (src?.size ?? 0);
      }, 0);

      const totalProcessedSize = converted.reduce((acc, img) => {
        const base64 = img.image_data.split(",")[1] || "";
        return acc + Math.ceil((base64.length * 3) / 4);
      }, 0);

      const sizeSaved = Math.max(0, totalOriginalSize - totalProcessedSize);
      const compressionRatio =
        totalOriginalSize > 0
          ? ((totalOriginalSize - totalProcessedSize) / totalOriginalSize) *
            100
          : 0;

      setLifetimeStats(recordLifetimeSavings(converted.length, sizeSaved));

      const entry = createHistoryEntry(converted.length, options, {
        filesProcessed: converted.length,
        totalOriginalSize,
        totalProcessedSize,
        compressionRatio: Math.max(0, compressionRatio),
        sizeSaved,
      });

      saveHistoryEntry(entry).then(() => {
        setHistoryRefreshKey((k) => k + 1);
      });
    },
    []
  );

  const handleBulkRename = useCallback(
    (renamedFiles: { original: string; renamed: string }[]) => {
      setConvertedImages((prev) =>
        prev.map((img, idx) => {
          const renameInfo = renamedFiles[idx];
          if (renameInfo) {
            return { ...img, image_name: renameInfo.renamed };
          }
          return img;
        })
      );
    },
    []
  );

  const handleSmartRename = useCallback((index: number, newName: string) => {
    setConvertedImages((prev) =>
      prev.map((img, idx) =>
        idx === index ? { ...img, image_name: newName } : img
      )
    );
  }, []);

  const handleRestoreSettings = useCallback(
    (options: Partial<ProcessingOptions>) => {
      if (options.maxSizeMB !== undefined)
        saveToLocalStorage("compressionMaxSizeMB", options.maxSizeMB);
      if (options.maxWidthOrHeight !== undefined)
        saveToLocalStorage(
          "compressionMaxWidthOrHeight",
          options.maxWidthOrHeight
        );
      if (options.outputFormat !== undefined)
        saveToLocalStorage("compressionOutputFormat", options.outputFormat);
      if (options.compressionMode !== undefined)
        saveToLocalStorage("compressionQualityMode", options.compressionMode);
      if (options.quality !== undefined)
        saveToLocalStorage(
          "compressionQualityValue",
          Math.round(options.quality * 100)
        );
      if (options.keepExif !== undefined)
        saveToLocalStorage("compressionKeepExif", options.keepExif);
      setSettingsVersion((version) => version + 1);
    },
    []
  );

  const handleLoadSample = useCallback(async () => {
    const sample = await createSampleStudioPhoto();
    setImagesToProcess((prev) => [...prev, sample]);
    setConvertedImages([]);
  }, []);

  const convertedFilenames = useMemo(
    () => convertedImages.map((img) => img.image_name),
    [convertedImages]
  );

  useKeyboardShortcuts({
    handlers: useMemo(
      () => ({
        openFiles: () => openFilesRef.current?.(),
        processImages: () => processRef.current?.(),
        downloadAll: () => downloadAllRef.current?.(),
        toggleView: () => toggleViewRef.current?.(),
        showShortcuts: () => setShortcutsOpen(true),
        escape: () => {
          setShortcutsOpen(false);
          setRenamerOpen(false);
          setCommandOpen(false);
        },
      }),
      []
    ),
  });

  const commandItems = useMemo<CommandItem[]>(
    () => [
      {
        id: "open-files",
        label: t("shortcuts.openFiles"),
        category: t("fileUpload.cardTitle"),
        shortcut: "Ctrl+O",
        icon: <CommandIcons.Upload size={15} aria-hidden="true" />,
        run: () => openFilesRef.current?.(),
      },
      {
        id: "try-sample",
        label: t("fileUpload.trySample"),
        category: t("fileUpload.cardTitle"),
        icon: <CommandIcons.Sparkles size={15} aria-hidden="true" />,
        run: handleLoadSample,
      },
      {
        id: "process",
        label: t("shortcuts.processImages"),
        category: t("convertAction.cardTitle"),
        shortcut: "Ctrl+Enter",
        disabled: imagesToProcess.length === 0,
        icon: <CommandIcons.Zap size={15} aria-hidden="true" />,
        run: () => processRef.current?.(),
      },
      {
        id: "download-all",
        label: t("shortcuts.downloadAll"),
        category: t("downloadResults.cardTitle"),
        shortcut: "Ctrl+Shift+S",
        disabled: convertedImages.length === 0,
        icon: <CommandIcons.Download size={15} aria-hidden="true" />,
        run: () => downloadAllRef.current?.(),
      },
      {
        id: "bulk-rename",
        label: t("rename.title"),
        category: t("downloadResults.cardTitle"),
        disabled: convertedImages.length === 0,
        icon: <CommandIcons.PenLine size={15} aria-hidden="true" />,
        run: () => setRenamerOpen(true),
      },
      {
        id: "toggle-view",
        label: t("shortcuts.toggleView"),
        category: t("gallery.viewGrid"),
        shortcut: "Ctrl+G",
        disabled: imagesToProcess.length === 0,
        icon: <CommandIcons.LayoutGrid size={15} aria-hidden="true" />,
        run: () => toggleViewRef.current?.(),
      },
      {
        id: "ai-assistant",
        label: t("bot.title"),
        category: "AI",
        icon: <Bot size={15} aria-hidden="true" />,
        run: () => setAssistantOpen(true),
      },
      ...(["web", "email", "social-media", "thumbnail", "print"] as PresetType[]).map(
        (preset) => ({
          id: `preset-${preset}`,
          label: `${t("presets.title")}: ${t(
            `presets.${preset === "social-media" ? "socialMedia" : preset}`
          )}`,
          category: t("presets.title"),
          icon: <CommandIcons.Sparkles size={15} aria-hidden="true" />,
          run: () => handleRestoreSettings(applyPreset(DEFAULT_OPTIONS, preset)),
        })
      ),
      {
        id: "toggle-theme",
        label: t("command.toggleTheme"),
        category: "UI",
        icon: <CommandIcons.SunMoon size={15} aria-hidden="true" />,
        run: () => setTheme(theme === "dark" ? "light" : "dark"),
      },
      {
        id: "shortcuts",
        label: t("shortcuts.title"),
        category: "Help",
        shortcut: "?",
        icon: <CommandIcons.Keyboard size={15} aria-hidden="true" />,
        run: () => setShortcutsOpen(true),
      },
    ],
    [
      t,
      imagesToProcess.length,
      convertedImages.length,
      handleLoadSample,
      handleRestoreSettings,
      theme,
      setTheme,
    ]
  );

  const hasImages = imagesToProcess.length > 0;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col overflow-x-hidden selection:bg-primary selection:text-primary-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-md focus:bg-primary focus:text-primary-foreground"
      >
        {t("a11y.skipToContent")}
      </a>

      <Header
        onOpenCommandPalette={() => setCommandOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        lifetimeBytesSaved={lifetimeStats.bytesSaved}
        lifetimeFilesProcessed={lifetimeStats.filesProcessed}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="container mx-auto max-w-7xl w-full flex-grow px-3 py-5 sm:px-6 md:py-8 pb-24 lg:pb-10 space-y-6"
      >
        {!hasImages ? (
          /* Mobile-First Zero-Friction Studio Onboarding */
          <div className="max-w-3xl mx-auto space-y-6 studio-fade-up">
            <div className="text-center space-y-3 pt-2">
              <StudioHero3D />
              <h1
                className="font-extrabold tracking-tight text-primary"
                style={{ fontSize: "clamp(1.75rem, 1.2rem + 2.5vw, 3rem)" }}
              >
                {t("convertAction.title")}
              </h1>
              <p className="hero-subtitle text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
                {t("convertAction.subTitle")}
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border bg-card">
                  <ShieldCheck size={13} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  {t("studio.pillPrivacy")}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border bg-card">
                  <Layers size={13} className="text-primary" aria-hidden="true" />
                  {t("studio.pillFormats")}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border bg-card">
                  <Sparkles size={13} className="text-primary" aria-hidden="true" />
                  {t("studio.pillAi")}
                </span>
              </div>
            </div>

            <section className="bg-card text-card-foreground p-3 sm:p-6 rounded-xl border shadow-lg">
              <FileUpload
                images={imagesToProcess}
                setImages={setImagesToProcess}
                setConverted={setConvertedImages}
                onApplyEdit={handleApplyEditToUploadFile}
                openTriggerRef={openFilesRef}
                viewModeToggleRef={toggleViewRef}
              />
            </section>

            <section className="bg-card text-card-foreground p-4 sm:p-6 rounded-xl border shadow-sm">
              <ProcessingHistory
                refreshKey={historyRefreshKey}
                onRestoreSettings={handleRestoreSettings}
              />
            </section>
          </div>
        ) : (
          /* Mobile-First Pro Split Studio */
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {t("convertAction.title")}
              </h1>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAssistantOpen((prev) => !prev)}
                className="gap-1.5"
              >
                <Bot size={15} aria-hidden="true" />
                {t("bot.title")}
              </Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Main Stage: Upload Queue + Converted Results */}
              <div className="lg:col-span-7 space-y-5">
                <section className="bg-card text-card-foreground p-3 sm:p-5 rounded-xl border shadow-sm space-y-3">
                  <h2 className="text-base sm:text-lg font-semibold border-b border-border pb-2.5">
                    1. {t("fileUpload.cardTitle")}
                  </h2>
                  <FileUpload
                    images={imagesToProcess}
                    setImages={setImagesToProcess}
                    setConverted={setConvertedImages}
                    onApplyEdit={handleApplyEditToUploadFile}
                    openTriggerRef={openFilesRef}
                    viewModeToggleRef={toggleViewRef}
                  />
                </section>

                <section className="bg-card text-card-foreground p-3 sm:p-5 rounded-xl border shadow-sm space-y-3">
                  <h2 className="text-base sm:text-lg font-semibold border-b border-border pb-2.5">
                    3. {t("downloadResults.cardTitle")}
                  </h2>
                  <FileRenderDownload
                    converted={convertedImages}
                    originalFiles={imagesToProcess}
                    onApplyEdit={handleApplyEditToConvertedImage}
                    onOpenRenamer={() => setRenamerOpen(true)}
                    onSmartRename={handleSmartRename}
                    downloadAllTriggerRef={downloadAllRef}
                  />
                </section>
              </div>

              {/* Right Sticky Inspector: Controls + History */}
              <div className="lg:col-span-5 lg:sticky lg:top-16 space-y-5">
                <section className="bg-card text-card-foreground p-3 sm:p-5 rounded-xl border shadow-md space-y-3">
                  <h2 className="text-base sm:text-lg font-semibold border-b border-border pb-2.5">
                    2. {t("convertAction.cardTitle")}
                  </h2>
                  <ConvertAction
                    key={settingsVersion}
                    images={imagesToProcess}
                    setConverted={setConvertedImages}
                    onProcessingComplete={handleProcessingComplete}
                    processTriggerRef={processRef}
                  />
                </section>

                <section className="bg-card text-card-foreground p-4 rounded-xl border shadow-sm">
                  <ProcessingHistory
                    refreshKey={historyRefreshKey}
                    onRestoreSettings={handleRestoreSettings}
                  />
                </section>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Sticky Bottom Action Bar (one-thumb ergonomics) */}
      {hasImages && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-background/95 backdrop-blur-md border-t border-border px-3 py-2.5 flex items-center gap-2 shadow-lg">
          <Button
            type="button"
            className="flex-1 min-h-11"
            onClick={() => processRef.current?.()}
          >
            <Zap size={16} className="mr-1.5" aria-hidden="true" />
            {t("convertAction.processButton", { count: imagesToProcess.length })}
          </Button>
          {convertedImages.length > 0 && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => downloadAllRef.current?.()}
            >
              <Download size={16} className="mr-1.5" aria-hidden="true" />
              ZIP
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="min-h-11 min-w-11"
            onClick={() => setAssistantOpen((prev) => !prev)}
            aria-label={t("bot.title")}
          >
            <Bot size={18} aria-hidden="true" />
          </Button>
        </div>
      )}

      {/* Floating AI Assistant Toggle on Empty State */}
      {!hasImages && !assistantOpen && (
        <Button
          type="button"
          onClick={() => setAssistantOpen(true)}
          className="fixed bottom-4 right-4 z-30 rounded-full shadow-lg min-h-11 px-4 gap-2"
          aria-label={t("bot.title")}
        >
          <Bot size={18} aria-hidden="true" />
          <span className="text-xs font-medium">{t("bot.title")}</span>
        </Button>
      )}

      <StudioAssistant
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        imageCount={imagesToProcess.length}
        convertedCount={convertedImages.length}
        onApplyOptions={handleRestoreSettings}
        onTriggerProcess={() => processRef.current?.()}
        onTriggerDownload={() => downloadAllRef.current?.()}
      />

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        commands={commandItems}
      />

      <Footer />

      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsDialog
            open={shortcutsOpen}
            onOpenChange={setShortcutsOpen}
          />
        </Suspense>
      )}

      {renamerOpen && (
        <Suspense fallback={null}>
          <BulkRenamer
            open={renamerOpen}
            onOpenChange={setRenamerOpen}
            filenames={convertedFilenames}
            onApply={handleBulkRename}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
