import React, { useState, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import imageCompression, { type Options } from "browser-image-compression";
import { toast } from "sonner";
import { BookmarkPlus, Trash2, RotateCcw, XCircle, Gauge, Sparkles } from "lucide-react";
import FormatBenchmarkModal from "@/components/modals/FormatBenchmarkModal";
import { autoTuneCompression } from "@/lib/autoTune";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { saveToLocalStorage, loadFromLocalStorage } from "@/lib/utils";
import { applyWatermark, DEFAULT_WATERMARK } from "@/lib/watermark";
import {
  loadCustomPresets,
  saveCustomPreset,
  deleteCustomPreset,
} from "@/lib/customPresets";
import { formatBytes } from "@/hooks/useStats";
import PresetSelector from "@/components/presets/PresetSelector";
import ProcessingProgress from "@/components/progress/ProcessingProgress";
import FormatSuggestion from "@/components/ai/FormatSuggestion";
import QualitySuggestion from "@/components/ai/QualitySuggestion";
import { applyPreset, DEFAULT_OPTIONS } from "@/lib/presets";
import { decodeHeic, isHeicFile } from "@/lib/heic";
import { encodeWithWasmCodec, type WasmTargetFormat } from "@/lib/wasmCodecs";
import type {
  CompressionMode,
  ConvertedImage,
  CustomPreset,
  PresetType,
  ProcessingOptions,
  ProcessingStatus,
  OutputFormat,
  WatermarkPosition,
  WatermarkSettings,
} from "@/types";

interface ConvertActionProps {
  images: File[];
  setConverted: React.Dispatch<React.SetStateAction<ConvertedImage[]>>;
  onProcessingComplete?: (
    originalFiles: File[],
    converted: ConvertedImage[],
    options: ProcessingOptions
  ) => void;
  processTriggerRef?: React.MutableRefObject<(() => void) | null>;
}

interface FileProgressItem {
  id: string;
  name: string;
  status: ProcessingStatus;
  progress: number;
  error?: string;
}

const ConvertAction: React.FC<ConvertActionProps> = ({
  images,
  setConverted,
  onProcessingComplete,
  processTriggerRef,
}) => {
  const LOCAL_STORAGE_MAX_SIZE_KEY = "compressionMaxSizeMB";
  const LOCAL_STORAGE_MAX_DIMENSION_KEY = "compressionMaxWidthOrHeight";
  const LOCAL_STORAGE_OUTPUT_FORMAT_KEY = "compressionOutputFormat";
  const LOCAL_STORAGE_COMPRESSION_MODE_KEY = "compressionQualityMode";
  const LOCAL_STORAGE_QUALITY_KEY = "compressionQualityValue";
  const LOCAL_STORAGE_KEEP_EXIF_KEY = "compressionKeepExif";
  const LOCAL_STORAGE_WATERMARK_KEY = "compressionWatermark";

  const [maxSizeMB, setMaxSizeMB] = useState<number>(
    loadFromLocalStorage<number>(LOCAL_STORAGE_MAX_SIZE_KEY) || 1
  );
  const [maxWidthOrHeight, setMaxWidthOrHeight] = useState<number>(
    loadFromLocalStorage<number>(LOCAL_STORAGE_MAX_DIMENSION_KEY) || 1920
  );
  const [outputFormat, setOutputFormat] = useState<string>(
    loadFromLocalStorage<string>(LOCAL_STORAGE_OUTPUT_FORMAT_KEY) || "original"
  );
  const [compressionMode, setCompressionMode] = useState<string>(
    loadFromLocalStorage<string>(LOCAL_STORAGE_COMPRESSION_MODE_KEY) || "lossy"
  );
  const [qualityPercent, setQualityPercent] = useState<number>(() => {
    const stored = loadFromLocalStorage<number>(LOCAL_STORAGE_QUALITY_KEY);
    if (typeof stored === "number" && stored >= 10 && stored <= 100) return stored;
    return compressionMode === "high" ? 100 : 80;
  });
  const [keepExif, setKeepExif] = useState<boolean>(
    loadFromLocalStorage<boolean>(LOCAL_STORAGE_KEEP_EXIF_KEY) ?? false
  );
  const [useWasmCodecs, setUseWasmCodecs] = useState<boolean>(false);
  const [watermark, setWatermark] = useState<WatermarkSettings>(
    loadFromLocalStorage<WatermarkSettings>(LOCAL_STORAGE_WATERMARK_KEY) ??
      DEFAULT_WATERMARK
  );
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(() =>
    loadCustomPresets()
  );
  const [newPresetName, setNewPresetName] = useState("");
  const [estimatedSizeBytes, setEstimatedSizeBytes] = useState<number | null>(
    null
  );

  const updateWatermark = (patch: Partial<WatermarkSettings>) => {
    const next = { ...watermark, ...patch };
    setWatermark(next);
    saveToLocalStorage(LOCAL_STORAGE_WATERMARK_KEY, next);
  };

  const [selectedPreset, setSelectedPreset] = useState<PresetType>("custom");
  const [processing, setProcessing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [fileProgress, setFileProgress] = useState<FileProgressItem[]>([]);
  const [failedIndices, setFailedIndices] = useState<number[]>([]);
  const [benchmarkOpen, setBenchmarkOpen] = useState(false);
  const [autoTuning, setAutoTuning] = useState(false);
  const cancelledRef = useRef(false);
  const { t } = useTranslation();

  // Live size estimate for the first file (debounced 350ms, skips HEIC)
  useEffect(() => {
    const first = images[0];
    if (!first || isHeicFile(first) || processing) {
      setEstimatedSizeBytes(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const opts: Options = {
          maxSizeMB,
          maxWidthOrHeight,
          useWebWorker: true,
          preserveExif: keepExif,
        };
        if (outputFormat === "image/png") {
          opts.fileType = "image/png";
        } else {
          opts.initialQuality = qualityPercent / 100;
          opts.alwaysKeepResolution = compressionMode === "high";
          if (outputFormat !== "original") {
            opts.fileType = outputFormat;
          }
        }
        const preview = await imageCompression(first, opts);
        if (!cancelled) setEstimatedSizeBytes(preview.size);
      } catch {
        if (!cancelled) setEstimatedSizeBytes(null);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    images,
    maxSizeMB,
    maxWidthOrHeight,
    outputFormat,
    compressionMode,
    qualityPercent,
    keepExif,
    processing,
  ]);

  const handlePresetChange = (presetId: PresetType) => {
    setSelectedPreset(presetId);
    if (presetId === "custom") return;

    const newOptions = applyPreset(DEFAULT_OPTIONS, presetId);
    setMaxSizeMB(newOptions.maxSizeMB);
    setMaxWidthOrHeight(newOptions.maxWidthOrHeight);
    if (newOptions.outputFormat !== "original") {
      setOutputFormat(newOptions.outputFormat);
    } else {
      setOutputFormat("original");
    }
    setCompressionMode(newOptions.compressionMode);
    const nextQuality = newOptions.compressionMode === "high" ? 100 : 80;
    setQualityPercent(nextQuality);
    setKeepExif(newOptions.keepExif);

    saveToLocalStorage(LOCAL_STORAGE_MAX_SIZE_KEY, newOptions.maxSizeMB);
    saveToLocalStorage(
      LOCAL_STORAGE_MAX_DIMENSION_KEY,
      newOptions.maxWidthOrHeight
    );
    saveToLocalStorage(
      LOCAL_STORAGE_OUTPUT_FORMAT_KEY,
      newOptions.outputFormat === "original"
        ? "original"
        : newOptions.outputFormat
    );
    saveToLocalStorage(LOCAL_STORAGE_COMPRESSION_MODE_KEY, newOptions.compressionMode);
    saveToLocalStorage(LOCAL_STORAGE_QUALITY_KEY, nextQuality);
    saveToLocalStorage(LOCAL_STORAGE_KEEP_EXIF_KEY, newOptions.keepExif);
  };

  const handleApplyCustomPreset = (preset: CustomPreset) => {
    const o = preset.options;
    setSelectedPreset("custom");
    setMaxSizeMB(o.maxSizeMB);
    setMaxWidthOrHeight(o.maxWidthOrHeight);
    setOutputFormat(o.outputFormat);
    setCompressionMode(o.compressionMode);
    const q = o.quality ? Math.round(o.quality * 100) : o.compressionMode === "high" ? 100 : 80;
    setQualityPercent(q);
    setKeepExif(o.keepExif);
    if (preset.watermark) {
      setWatermark(preset.watermark);
      saveToLocalStorage(LOCAL_STORAGE_WATERMARK_KEY, preset.watermark);
    }
    saveToLocalStorage(LOCAL_STORAGE_MAX_SIZE_KEY, o.maxSizeMB);
    saveToLocalStorage(LOCAL_STORAGE_MAX_DIMENSION_KEY, o.maxWidthOrHeight);
    saveToLocalStorage(LOCAL_STORAGE_OUTPUT_FORMAT_KEY, o.outputFormat);
    saveToLocalStorage(LOCAL_STORAGE_COMPRESSION_MODE_KEY, o.compressionMode);
    saveToLocalStorage(LOCAL_STORAGE_QUALITY_KEY, q);
    saveToLocalStorage(LOCAL_STORAGE_KEEP_EXIF_KEY, o.keepExif);
  };

  const handleSaveCustomPreset = () => {
    if (!newPresetName.trim()) return;
    saveCustomPreset(
      newPresetName,
      {
        maxSizeMB,
        maxWidthOrHeight,
        outputFormat: outputFormat as OutputFormat,
        compressionMode: compressionMode as CompressionMode,
        quality: qualityPercent / 100,
        keepExif,
      },
      watermark
    );
    setCustomPresets(loadCustomPresets());
    setNewPresetName("");
    toast.success(t("presets.saved"));
  };

  const handleMaxSizeChange = (value: string) => {
    const newSize = parseFloat(value);
    const valid = newSize > 0 ? newSize : 1;
    setMaxSizeMB(valid);
    setSelectedPreset("custom");
    saveToLocalStorage(LOCAL_STORAGE_MAX_SIZE_KEY, valid);
  };

  const handleMaxWidthOrHeightChange = (value: string) => {
    const newDim = parseInt(value, 10);
    const valid = newDim > 0 ? newDim : 1920;
    setMaxWidthOrHeight(valid);
    setSelectedPreset("custom");
    saveToLocalStorage(LOCAL_STORAGE_MAX_DIMENSION_KEY, valid);
  };

  const convertBlobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () =>
        reject(new Error(t("convertAction.errorFailedToReadBlob")));
      reader.onload = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error(t("convertAction.errorUnexpectedResultFormat")));
        }
      };
      reader.readAsDataURL(blob);
    });

  const handleFormatSuggestion = useCallback(
    (format: OutputFormat) => {
      setOutputFormat(format);
      setSelectedPreset("custom");
      saveToLocalStorage(LOCAL_STORAGE_OUTPUT_FORMAT_KEY, format);
    },
    [LOCAL_STORAGE_OUTPUT_FORMAT_KEY]
  );

  const handleQualitySuggestion = useCallback(
    (suggestedMaxSizeMB: number) => {
      setMaxSizeMB(suggestedMaxSizeMB);
      setSelectedPreset("custom");
      saveToLocalStorage(LOCAL_STORAGE_MAX_SIZE_KEY, suggestedMaxSizeMB);
    },
    [LOCAL_STORAGE_MAX_SIZE_KEY]
  );

  const processImages = async (
    imageFiles: File[],
    indicesToRun?: number[]
  ): Promise<{ results: ConvertedImage[]; failed: number[] } | undefined> => {
    setError(null);
    cancelledRef.current = false;

    const targetIndices =
      indicesToRun ?? imageFiles.map((_, idx) => idx);

    const initialProgress: FileProgressItem[] = targetIndices.map((idx) => ({
      id: `file-${idx}`,
      name: imageFiles[idx].name,
      status: "pending" as ProcessingStatus,
      progress: 0,
    }));
    setFileProgress(initialProgress);

    const actualFormat = outputFormat;
    let useWasmAvifFallback = false;
    if (outputFormat === "image/avif") {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      if (!canvas.toDataURL("image/avif").startsWith("data:image/avif")) {
        // Use @jsquash/avif WASM encoder when native canvas AVIF isn't supported
        useWasmAvifFallback = true;
      }
    }

    const options: Options = {
      maxSizeMB,
      maxWidthOrHeight,
      useWebWorker: true,
      preserveExif: keepExif,
    };

    if (actualFormat === "image/png") {
      options.fileType = "image/png";
    } else {
      options.initialQuality = qualityPercent / 100;
      options.alwaysKeepResolution = compressionMode === "high";
      if (actualFormat !== "original") {
        options.fileType = actualFormat;
      }
    }

    const resultsByPos = new Map<number, ConvertedImage>();
    const failed: number[] = [];

    const concurrency = Math.max(
      1,
      Math.min(4, typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2)
    );
    let cursor = 0;

    const worker = async () => {
      while (cursor < targetIndices.length && !cancelledRef.current) {
        const pos = cursor++;
        const i = targetIndices[pos];
        const uploadedFile = imageFiles[i];

        setFileProgress((prev) =>
          prev.map((fp, idx) =>
            idx === pos ? { ...fp, status: "processing", progress: 0 } : fp
          )
        );

        try {
          // HEIC decoding inside per-file try/catch so one bad file doesn't abort the batch
          const file = isHeicFile(uploadedFile)
            ? await decodeHeic(uploadedFile)
            : uploadedFile;

          if (cancelledRef.current) return;

          let compressed: Blob;
          const targetWasmFormat =
            actualFormat !== "original"
              ? (actualFormat as WasmTargetFormat)
              : undefined;

          if ((useWasmCodecs || useWasmAvifFallback) && targetWasmFormat && !keepExif) {
            setFileProgress((prev) =>
              prev.map((fp, idx) => (idx === pos ? { ...fp, progress: 50 } : fp))
            );
            compressed = await encodeWithWasmCodec(file, targetWasmFormat, {
              qualityPercent,
              maxWidthOrHeight,
            });
          } else {
            compressed = await imageCompression(file, {
              ...options,
              onProgress: (progress: number) => {
                setFileProgress((prev) =>
                  prev.map((fp, idx) =>
                    idx === pos
                      ? { ...fp, progress: Math.round(progress) }
                      : fp
                  )
                );
              },
            });
          }

          if (cancelledRef.current) return;

          const watermarked = await applyWatermark(compressed, watermark);
          const base64 = await convertBlobToBase64(watermarked);
          let filename =
            t("convertAction.reducedFileNamePrefix") + file.name;
          if (actualFormat !== "original") {
            const ext = actualFormat.split("/")[1];
            filename =
              t("convertAction.reducedFileNamePrefix") +
              file.name.replace(/\.[^/.]+$/, "") +
              `.${ext}`;
          }
          resultsByPos.set(pos, {
            image_name: filename,
            image_data: base64,
            sourceIndex: i,
          });

          setFileProgress((prev) =>
            prev.map((fp, idx) =>
              idx === pos
                ? { ...fp, status: "completed", progress: 100 }
                : fp
            )
          );
        } catch (fileErr) {
          failed.push(i);
          const message =
            fileErr instanceof Error
              ? fileErr.message
              : t("convertAction.errorUnknown");

          setFileProgress((prev) =>
            prev.map((fp, idx) =>
              idx === pos ? { ...fp, status: "error", error: message } : fp
            )
          );

          toast.error(
            t("convertAction.compressionFailed", { message }),
            { description: uploadedFile.name }
          );
        }
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(concurrency, targetIndices.length) }, () =>
          worker()
        )
      );

      const orderedResults = targetIndices
        .map((_, pos) => resultsByPos.get(pos))
        .filter((item): item is ConvertedImage => item !== undefined);

      return { results: orderedResults, failed };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t("convertAction.errorUnknown");
      setError(t("convertAction.compressionFailed", { message }));
      return undefined;
    }
  };

  const handleConversion = useCallback(
    async (indicesToRun?: number[]) => {
      if (!images.length) return;
      setProcessing(true);
      setFailedIndices([]);
      toast.info(
        t("toast.processingStarted", {
          count: indicesToRun ? indicesToRun.length : images.length,
        })
      );

      const outcome = await processImages(images, indicesToRun);
      if (cancelledRef.current) {
        toast.info(t("progress.cancelled"));
      } else if (outcome) {
        setFailedIndices(outcome.failed);
        if (outcome.results.length > 0) {
          if (indicesToRun && indicesToRun.length > 0) {
            setConverted((prev) => {
              const bySource = new Map<number, ConvertedImage>();
              prev.forEach((item, idx) => {
                bySource.set(item.sourceIndex ?? idx, item);
              });
              outcome.results.forEach((item, idx) => {
                bySource.set(item.sourceIndex ?? idx, item);
              });
              return Array.from(bySource.entries())
                .sort((a, b) => a[0] - b[0])
                .map(([, item]) => item);
            });
          } else {
            setConverted(outcome.results);
          }
          toast.success(
            t("toast.processingComplete", { count: outcome.results.length })
          );
          onProcessingComplete?.(images, outcome.results, {
            maxSizeMB,
            maxWidthOrHeight,
            outputFormat: outputFormat as OutputFormat,
            compressionMode: compressionMode as CompressionMode,
            quality: qualityPercent / 100,
            keepExif,
          });
        } else {
          toast.error(t("toast.processingError"));
        }
      }

      setProcessing(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      images,
      maxSizeMB,
      maxWidthOrHeight,
      outputFormat,
      compressionMode,
      qualityPercent,
      keepExif,
      watermark,
      useWasmCodecs,
    ]
  );

  useEffect(() => {
    if (processTriggerRef) {
      processTriggerRef.current = () => {
        if (!processing && images.length > 0) handleConversion();
      };
    }
  }, [processTriggerRef, processing, images.length, handleConversion]);

  return (
    <div className="flex flex-col items-center justify-center space-y-4 p-4 md:w-auto w-full">
      {!processing ? (
        <>
          {/* Preset Selector */}
          <PresetSelector
            selectedPreset={selectedPreset}
            onSelectPreset={handlePresetChange}
            compact
            className="w-full"
          />

          {/* Custom User Presets */}
          <div className="w-full space-y-2 border-t border-border pt-3">
            <div className="flex gap-2">
              <Input
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
                placeholder={t("presets.savePlaceholder")}
                className="h-8 text-xs"
                aria-label={t("presets.savePlaceholder")}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 text-xs"
                disabled={!newPresetName.trim()}
                onClick={handleSaveCustomPreset}
              >
                <BookmarkPlus size={14} className="mr-1" aria-hidden="true" />
                {t("presets.saveButton")}
              </Button>
            </div>
            {customPresets.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {customPresets.map((cp) => (
                  <div
                    key={cp.id}
                    className="inline-flex items-center border rounded-md overflow-hidden bg-muted/40"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyCustomPreset(cp)}
                      className="px-2 py-1 text-xs hover:bg-muted transition-colors"
                    >
                      {cp.name}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomPresets(deleteCustomPreset(cp.id))
                      }
                      aria-label={t("presets.deleteCustom", { name: cp.name })}
                      className="px-1.5 py-1 text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* AI Suggestions */}
          <FormatSuggestion
            files={images}
            currentFormat={outputFormat as OutputFormat}
            onApply={handleFormatSuggestion}
            className="w-full"
          />
          <QualitySuggestion
            files={images}
            currentMaxSizeMB={maxSizeMB}
            onApply={handleQualitySuggestion}
            className="w-full"
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-2 w-full">
            <div className="space-y-2">
              <Label htmlFor="maxSizeMB">
                {t("convertAction.maxSizeLabel")}
              </Label>
              <Input
                id="maxSizeMB"
                type="number"
                value={maxSizeMB}
                onChange={(e) => handleMaxSizeChange(e.target.value)}
                min="0.1"
                step="0.1"
                className="w-full min-w-[100px]"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="maxWidthOrHeight">
                {t("convertAction.maxDimensionLabel")}
              </Label>
              <Input
                id="maxWidthOrHeight"
                type="number"
                value={maxWidthOrHeight}
                onChange={(e) => handleMaxWidthOrHeightChange(e.target.value)}
                min="100"
                step="10"
                className="w-full min-w-[100px]"
              />
            </div>
            <div className="space-y-2">
              <Label>{t("convertAction.outputFormatLabel")}</Label>
              <Select
                value={outputFormat}
                onValueChange={(val) => {
                  setOutputFormat(val);
                  setSelectedPreset("custom");
                  saveToLocalStorage(LOCAL_STORAGE_OUTPUT_FORMAT_KEY, val);
                }}
              >
                <SelectTrigger className="w-full min-w-[100px]">
                  <SelectValue
                    placeholder={t("convertAction.selectFormatPlaceholder")}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="original">
                    {t("convertAction.formatOriginal")}
                  </SelectItem>
                  <SelectItem value="image/png">
                    {t("convertAction.formatPng")}
                  </SelectItem>
                  <SelectItem value="image/jpeg">
                    {t("convertAction.formatJpg")}
                  </SelectItem>
                  <SelectItem value="image/webp">
                    {t("convertAction.formatWebp")}
                  </SelectItem>
                  <SelectItem value="image/avif">
                    {t("convertAction.formatAvif")}
                  </SelectItem>
                </SelectContent>
              </Select>
              {outputFormat === "image/webp" && (
                <p className="text-xs text-muted-foreground">
                  {t("convertAction.webpWarning")}
                </p>
              )}
              {outputFormat === "image/avif" && (
                <p className="text-xs text-muted-foreground">
                  {t("convertAction.avifWarning")}
                </p>
              )}
            </div>
          </div>

          <div className="w-full px-4 space-y-2">
            <Label>{t("convertAction.compressionModeLabel")}</Label>
            <RadioGroup
              value={compressionMode}
              onValueChange={(val) => {
                setCompressionMode(val);
                const nextQ = val === "high" ? 100 : 80;
                setQualityPercent(nextQ);
                setSelectedPreset("custom");
                saveToLocalStorage(LOCAL_STORAGE_COMPRESSION_MODE_KEY, val);
                saveToLocalStorage(LOCAL_STORAGE_QUALITY_KEY, nextQ);
              }}
              className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-4"
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="lossy" id="lossy" />
                <Label htmlFor="lossy">
                  {t("convertAction.modeAggressive")}
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="high" id="high" />
                <Label htmlFor="high">
                  {t("convertAction.modeHighQuality")}
                </Label>
              </div>
            </RadioGroup>

            {/* Fine-grained Quality Slider + Live Size Estimate */}
            {outputFormat !== "image/png" && (
              <div className="pt-2 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="qualitySlider">
                    {t("convertAction.qualitySliderLabel", {
                      quality: qualityPercent,
                    })}
                  </Label>
                  {estimatedSizeBytes !== null && (
                    <span className="text-muted-foreground">
                      {t("convertAction.estimatedSize", {
                        size: formatBytes(estimatedSizeBytes),
                      })}
                    </span>
                  )}
                </div>
                <Slider
                  id="qualitySlider"
                  min={10}
                  max={100}
                  step={5}
                  value={[qualityPercent]}
                  onValueChange={([val]) => {
                    setQualityPercent(val);
                    saveToLocalStorage(LOCAL_STORAGE_QUALITY_KEY, val);
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-primary"
                  disabled={autoTuning || !images[0]}
                  onClick={async () => {
                    if (!images[0]) return;
                    setAutoTuning(true);
                    try {
                      const res = await autoTuneCompression(images[0], {
                        maxSizeMB,
                        maxWidthOrHeight,
                        fileType: outputFormat !== "original" ? outputFormat : undefined,
                        preserveExif: keepExif,
                      });
                      const q = Math.round(res.optimalQuality * 100);
                      setQualityPercent(q);
                      saveToLocalStorage(LOCAL_STORAGE_QUALITY_KEY, q);
                      toast.success(
                        t("convertAction.autoTuned", {
                          quality: q,
                          fidelity: res.fidelityPercent,
                          size: formatBytes(res.estimatedBytes),
                        })
                      );
                    } catch {
                      toast.error(t("convertAction.errorUnknown"));
                    } finally {
                      setAutoTuning(false);
                    }
                  }}
                >
                  <Sparkles size={12} className="mr-1" aria-hidden="true" />
                  {autoTuning
                    ? t("convertAction.autoTuning")
                    : t("convertAction.autoTuneButton")}
                </Button>
              </div>
            )}
          </div>

          <div className="w-full px-4 flex items-center space-x-2">
            <Checkbox
              id="keepExif"
              checked={keepExif}
              onCheckedChange={(val: boolean) => {
                setKeepExif(val);
                saveToLocalStorage(LOCAL_STORAGE_KEEP_EXIF_KEY, val);
              }}
            />
            <Label htmlFor="keepExif">
              {t("convertAction.keepExifLabel")}
            </Label>
          </div>

          <div className="w-full px-4 flex items-center justify-between gap-2">
            <Label htmlFor="useWasmCodecs" className="text-xs text-muted-foreground">
              {t("convertAction.wasmCodecsLabel")}
            </Label>
            <Switch
              id="useWasmCodecs"
              checked={useWasmCodecs}
              onCheckedChange={setUseWasmCodecs}
            />
          </div>

          <div className="w-full px-4 space-y-3 border-t border-border pt-4">
            <div className="flex items-center justify-between">
              <Label htmlFor="watermarkEnabled">
                {t("watermark.title")}
              </Label>
              <Switch
                id="watermarkEnabled"
                checked={watermark.enabled}
                onCheckedChange={(checked) =>
                  updateWatermark({ enabled: checked })
                }
              />
            </div>

            {watermark.enabled && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={watermark.mode !== "image" ? "default" : "outline"}
                    onClick={() => updateWatermark({ mode: "text" })}
                  >
                    {t("watermark.modeText")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={watermark.mode === "image" ? "default" : "outline"}
                    onClick={() => updateWatermark({ mode: "image" })}
                  >
                    {t("watermark.modeImage")}
                  </Button>
                </div>

                {watermark.mode === "image" ? (
                  <div className="space-y-2">
                    <Label htmlFor="watermarkLogo">
                      {t("watermark.uploadLogo")}
                    </Label>
                    <Input
                      id="watermarkLogo"
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === "string") {
                            updateWatermark({ imageDataUrl: reader.result });
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                    <div className="space-y-2">
                      <Label htmlFor="watermarkText">{t("watermark.text")}</Label>
                      <Input
                        id="watermarkText"
                        value={watermark.text}
                        maxLength={60}
                        onChange={(e) => updateWatermark({ text: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="watermarkColor">{t("watermark.color")}</Label>
                      <Input
                        id="watermarkColor"
                        type="color"
                        value={watermark.color || "#ffffff"}
                        onChange={(e) => updateWatermark({ color: e.target.value })}
                        className="w-12 h-9 p-1 cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="watermarkPosition">
                      {t("watermark.position")}
                    </Label>
                    <Select
                      value={watermark.position}
                      disabled={Boolean(watermark.tiled)}
                      onValueChange={(value) =>
                        updateWatermark({
                          position: value as WatermarkPosition,
                        })
                      }
                    >
                      <SelectTrigger id="watermarkPosition" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="top-left">
                          {t("watermark.positions.topLeft")}
                        </SelectItem>
                        <SelectItem value="top-right">
                          {t("watermark.positions.topRight")}
                        </SelectItem>
                        <SelectItem value="bottom-left">
                          {t("watermark.positions.bottomLeft")}
                        </SelectItem>
                        <SelectItem value="bottom-right">
                          {t("watermark.positions.bottomRight")}
                        </SelectItem>
                        <SelectItem value="center">
                          {t("watermark.positions.center")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="watermarkOpacity">
                      {t("watermark.opacity")}
                    </Label>
                    <Input
                      id="watermarkOpacity"
                      type="number"
                      min="0.1"
                      max="1"
                      step="0.1"
                      value={watermark.opacity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) {
                          updateWatermark({
                            opacity: Math.min(1, Math.max(0.1, val)),
                          });
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="watermarkTiled"
                    checked={Boolean(watermark.tiled)}
                    onCheckedChange={(checked) =>
                      updateWatermark({ tiled: checked === true })
                    }
                  />
                  <Label htmlFor="watermarkTiled" className="text-sm">
                    {t("watermark.tiled")}
                  </Label>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 w-full justify-center">
            <Button
              onClick={() => handleConversion()}
              disabled={images.length === 0 || processing}
              className="flex-1 min-h-11"
            >
              {t("convertAction.processButton", { count: images.length })}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={images.length === 0 || processing}
              onClick={() => setBenchmarkOpen(true)}
              title={t("benchmark.title")}
            >
              <Gauge size={16} className="mr-1.5" aria-hidden="true" />
              {t("benchmark.button")}
            </Button>
            {failedIndices.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => handleConversion(failedIndices)}
              >
                <RotateCcw size={16} className="mr-2" aria-hidden="true" />
                {t("progress.retryFailed", { count: failedIndices.length })}
              </Button>
            )}
          </div>

          <FormatBenchmarkModal
            open={benchmarkOpen}
            onOpenChange={setBenchmarkOpen}
            file={images[0] ?? null}
            quality={qualityPercent / 100}
            maxWidthOrHeight={maxWidthOrHeight}
            onSelectFormat={(fmt) => {
              setOutputFormat(fmt);
              setSelectedPreset("custom");
              saveToLocalStorage(LOCAL_STORAGE_OUTPUT_FORMAT_KEY, fmt);
            }}
          />

          {error && <p className="text-sm text-destructive">{error}</p>}
        </>
      ) : (
        <div className="w-full space-y-4">
          <ProcessingProgress files={fileProgress} />
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => {
              cancelledRef.current = true;
            }}
          >
            <XCircle size={16} className="mr-2" aria-hidden="true" />
            {t("progress.cancel")}
          </Button>
        </div>
      )}
    </div>
  );
};

export default ConvertAction;
