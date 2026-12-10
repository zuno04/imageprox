import React, { useState, useMemo, useEffect, Suspense, lazy } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Download,
  Eye,
  SplitSquareHorizontal,
  Copy,
  Layers,
  PenLine,
  Share2,
  FolderOutput,
  Sparkles,
  Code2,
  FileDown,
  Presentation,
  MoreHorizontal,
  Check,
  X,
} from "lucide-react";
import { generateZip } from "@/lib/jzip";
import { exportImagesToPdf } from "@/lib/pdfExport";
import { exportImagesToPptx } from "@/lib/pptxExport";
import {
  exportImagesToDirectoryOrZip,
  supportsDirectoryExport,
} from "@/lib/fileSystemExport";
import { generateSmartNameAndAlt } from "@/lib/aiNaming";
import {
  buildSavingsCard,
  copyImageFileToClipboard,
  dataUrlToFile,
  shareFiles,
} from "@/lib/share";
import type { ImageObject as ModalImageObject } from "@/components/modals/AdvancedImagePreviewModal";
import BeforeAfterSlider from "@/components/comparison/BeforeAfterSlider";
import ThumbnailGrid from "@/components/gallery/ThumbnailGrid";
import ColorPaletteBar from "@/components/gallery/ColorPaletteBar";
import StatsDashboard from "@/components/stats/StatsDashboard";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSelection } from "@/hooks/useSelection";
import { formatBytes } from "@/hooks/useStats";
import type { ConvertedImage, ViewMode } from "@/types";
import { loadFromLocalStorage, saveToLocalStorage } from "@/lib/utils";
import { v4 as uuidv4 } from "uuid";

const AdvancedImagePreviewModal = lazy(
  () => import("@/components/modals/AdvancedImagePreviewModal")
);
const ResponsiveGenerator = lazy(
  () => import("@/components/responsive/ResponsiveGenerator")
);

interface FileRenderDownloadProps {
  converted: ConvertedImage[];
  originalFiles?: File[];
  onOpenRenamer?: () => void;
  onSmartRename?: (index: number, newName: string) => void;
  onApplyEdit: (editedImage: {
    newSrc: string;
    originalIndex: number;
  }) => void;
  downloadAllTriggerRef?: React.MutableRefObject<(() => void) | null>;
}

interface ConvertedWithId {
  id: string;
  image: ConvertedImage;
}

const FileRenderDownload: React.FC<FileRenderDownloadProps> = ({
  converted,
  originalFiles,
  onApplyEdit,
  onOpenRenamer,
  onSmartRename,
  downloadAllTriggerRef,
}) => {
  const { t } = useTranslation();

  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [comparisonIndex, setComparisonIndex] = useState<number | null>(null);
  const [responsiveIndex, setResponsiveIndex] = useState<number | null>(null);
  const [expandedToolsIndex, setExpandedToolsIndex] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [exportBaseName, setExportBaseName] = useState("imageprox-export");
  const [shareTarget, setShareTarget] = useState<ConvertedImage | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(
    loadFromLocalStorage<ViewMode>("downloadViewMode") || "list"
  );

  const normalizedExportBase = (
    exportBaseName
      .trim()
      .replace(/\.(zip|pdf|pptx)$/i, "")
      .replace(/[/\\?%*:|"<>]/g, "-") || "imageprox-export"
  );

  // Add IDs to converted images for selection
  const convertedWithIds = useMemo<ConvertedWithId[]>(() => {
    return converted.map((img) => ({
      id: uuidv4(),
      image: img,
    }));
  }, [converted]);

  const selection = useSelection(convertedWithIds);

  useEffect(() => {
    selection.deselectAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [converted]);

  // Calculate stats only over files that succeeded
  const stats = useMemo(() => {
    const totalOriginalSize = originalFiles
      ? converted.reduce((acc, img, idx) => {
          const srcFile = originalFiles[img.sourceIndex ?? idx];
          return acc + (srcFile?.size ?? 0);
        }, 0)
      : 0;

    const totalProcessedSize = converted.reduce((acc, img) => {
      const base64 = img.image_data.split(",")[1] || "";
      return acc + Math.ceil((base64.length * 3) / 4);
    }, 0);

    const sizeSaved = Math.max(0, totalOriginalSize - totalProcessedSize);
    const compressionRatio =
      totalOriginalSize > 0
        ? ((totalOriginalSize - totalProcessedSize) / totalOriginalSize) * 100
        : 0;

    return {
      filesProcessed: converted.length,
      originalSize: formatBytes(totalOriginalSize),
      processedSize: formatBytes(totalProcessedSize),
      sizeSaved: formatBytes(sizeSaved),
      compressionRatio: `${Math.max(0, compressionRatio).toFixed(1)}%`,
    };
  }, [converted, originalFiles]);

  const downloadImagesZip = async () => {
    if (converted.length > 0) {
      toast.info(t("toast.downloadStarted"));
      try {
        await generateZip(converted, `${normalizedExportBase}.zip`);
        toast.success(t("toast.downloadComplete"));
      } catch {
        toast.error(t("toast.copyError"));
      }
    }
  };

  useEffect(() => {
    if (downloadAllTriggerRef) {
      downloadAllTriggerRef.current = () => {
        if (converted.length > 0) downloadImagesZip();
      };
    }
  });

  const handleSaveToFolder = async () => {
    if (converted.length === 0) return;
    const outcome = await exportImagesToDirectoryOrZip(converted);
    if (outcome === "directory") {
      toast.success(t("downloadResults.savedToFolder"));
    } else if (outcome === "zip") {
      toast.success(t("toast.downloadComplete"));
    }
  };

  const handleSmartNameAndAlt = async (image: ConvertedImage, index: number) => {
    try {
      const file = dataUrlToFile(image.image_data, image.image_name);
      const suggestion = await generateSmartNameAndAlt(file, image.image_name);
      const extMatch = image.image_name.match(/\.[^/.]+$/);
      const ext = extMatch ? extMatch[0] : ".jpg";
      const nextName = `${suggestion.slug}${ext}`;
      onSmartRename?.(index, nextName);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(suggestion.altText).catch(() => {});
      }
      toast.success(
        t("ai.smartNamed", { name: nextName, alt: suggestion.altText })
      );
    } catch {
      toast.error(t("toast.copyError"));
    }
  };

  const copyDataUri = async (image: ConvertedImage) => {
    try {
      await navigator.clipboard.writeText(image.image_data);
      toast.success(t("downloadResults.dataUriCopied"));
    } catch {
      toast.error(t("toast.copyError"));
    }
  };

  const handleExportPdf = async () => {
    const target = selection.hasSelection
      ? convertedWithIds
          .filter((c) => selection.selectedIds.has(c.id))
          .map((c) => c.image)
      : converted;
    if (target.length === 0) return;
    toast.info(t("toast.downloadStarted"));
    try {
      await exportImagesToPdf(target, `${normalizedExportBase}.pdf`);
      toast.success(t("export.pdfReady"));
    } catch {
      toast.error(t("export.pdfError"));
    }
  };

  const handleExportPptx = async () => {
    const target = selection.hasSelection
      ? convertedWithIds
          .filter((c) => selection.selectedIds.has(c.id))
          .map((c) => c.image)
      : converted;
    if (target.length === 0) return;
    toast.info(t("toast.downloadStarted"));
    try {
      await exportImagesToPptx(target, `${normalizedExportBase}.pptx`);
      toast.success(t("export.pptxReady"));
    } catch {
      toast.error(t("export.pptxError"));
    }
  };

  const commitInlineRename = (index: number, currentName: string) => {
    const trimmed = editingName.trim().replace(/[/\\?%*:|"<>]/g, "-");
    if (!trimmed) {
      setEditingIndex(null);
      return;
    }
    const origExt = currentName.match(/\.[^/.]+$/)?.[0] ?? "";
    const hasExt = /\.[a-z0-9]{2,5}$/i.test(trimmed);
    const nextName = hasExt ? trimmed : `${trimmed}${origExt}`;
    onSmartRename?.(index, nextName);
    setEditingIndex(null);
  };

  const downloadSelected = async () => {
    const selectedImages = convertedWithIds
      .filter((c) => selection.selectedIds.has(c.id))
      .map((c) => c.image);

    if (selectedImages.length > 0) {
      toast.info(t("toast.downloadStarted"));
      try {
        await generateZip(selectedImages);
        toast.success(t("toast.downloadComplete"));
      } catch {
        toast.error(t("toast.copyError"));
      }
    }
  };

  const copyImageToClipboard = async (image: ConvertedImage) => {
    try {
      const blob = await fetch(image.image_data).then((res) => res.blob());
      let pngBlob = blob;

      // The Clipboard API only accepts PNG, so re-encode anything else.
      if (blob.type !== "image/png") {
        pngBlob = await new Promise<Blob>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error("Canvas context unavailable"));
              return;
            }
            ctx.drawImage(img, 0, 0);
            canvas.toBlob((result) => {
              if (result) resolve(result);
              else reject(new Error("Failed to encode image"));
            }, "image/png");
          };
          img.onerror = () => reject(new Error("Failed to load image"));
          img.src = image.image_data;
        });
      }

      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": pngBlob }),
      ]);
      toast.success(t("toast.copySuccess"));
    } catch {
      toast.error(t("toast.copyError"));
    }
  };

  const handleShareImage = async (image: ConvertedImage) => {
    const outcome = await shareFiles(
      [dataUrlToFile(image.image_data, image.image_name)],
      image.image_name
    );
    if (outcome === "unsupported") {
      // Open cross-platform Share Sheet (desktop & browsers without Web Share Level 2)
      setShareTarget(image);
    }
  };

  const handleShareToPlatform = async (
    platform: "whatsapp" | "telegram" | "facebook"
  ) => {
    if (!shareTarget) return;
    const file = dataUrlToFile(shareTarget.image_data, shareTarget.image_name);
    const copied = await copyImageFileToClipboard(file);
    if (copied) {
      toast.success("Image copied! Paste (Ctrl+V) in the app to send.");
    } else {
      toast.info("Download the image below and attach it in the app.");
    }
    const shareText = encodeURIComponent(
      `Optimized with ImageProx (${shareTarget.image_name}) — https://imageprox.vercel.app/`
    );
    const appUrl = encodeURIComponent("https://imageprox.vercel.app/");
    const urls = {
      whatsapp: `https://wa.me/?text=${shareText}`,
      telegram: `https://t.me/share/url?url=${appUrl}&text=${shareText}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${appUrl}`,
    };
    window.open(urls[platform], "_blank", "noopener,noreferrer");
  };

  const handleShareCard = async () => {
    try {
      const card = await buildSavingsCard({
        ratioPercent: parseFloat(stats.compressionRatio) || 0,
        originalSize: stats.originalSize,
        processedSize: stats.processedSize,
        origin: window.location.host || window.location.origin,
        tagline: t("share.cardTagline"),
      });

      const outcome = await shareFiles([card], "ImageProx");
      if (outcome === "unsupported") {
        // Downloading keeps the card usable where the share sheet is missing.
        const url = URL.createObjectURL(card);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = card.name;
        anchor.click();
        URL.revokeObjectURL(url);
        toast.success(t("toast.downloadComplete"));
      }
    } catch {
      toast.error(t("toast.shareUnsupported"));
    }
  };

  const handleViewModeChange = (mode: ViewMode) => {
    const update = () => {
      setViewMode(mode);
      saveToLocalStorage("downloadViewMode", mode);
    };
    if (typeof document !== "undefined" && "startViewTransition" in document) {
      (document as Document & { startViewTransition: (cb: () => void) => void }).startViewTransition(update);
    } else {
      update();
    }
  };

  /**
   * Pairs a converted result with its source file. Failed compressions are
   * skipped when building the results, so `converted[i]` is not necessarily
   * `originalFiles[i]`; `sourceIndex` carries the real link.
   */
  const sourceIndexFor = (convertedIndex: number): number =>
    converted[convertedIndex]?.sourceIndex ?? convertedIndex;

  // Object URLs are created once per result and revoked when the pairing changes.
  const originalUrls = useMemo(() => {
    const urls = new Map<number, string>();
    if (!originalFiles) return urls;
    converted.forEach((image, index) => {
      const file = originalFiles[image.sourceIndex ?? index];
      if (file) urls.set(index, URL.createObjectURL(file));
    });
    return urls;
  }, [converted, originalFiles]);

  useEffect(() => {
    return () => {
      originalUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [originalUrls]);

  const getOriginalUrl = (index: number): string | null =>
    originalUrls.get(index) ?? null;

  return (
    <div className="w-full p-4 space-y-6">
      {converted.length > 0 ? (
        <>
          <h2 className="text-xl font-semibold text-center mb-4">
            {t("downloadResults.convertedFiles")}
          </h2>

          {onOpenRenamer && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={onOpenRenamer}
            >
              <PenLine size={16} className="mr-2" />
              {t("rename.title")}
            </Button>
          )}

          {/* Stats Dashboard */}
          {originalFiles && originalFiles.length > 0 && (
            <StatsDashboard {...stats} compact />
          )}

          {/* Extracted Dominant Color Palette from first output */}
          <ColorPaletteBar source={converted[0]?.image_data ?? null} />

          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={handleShareCard}
          >
            <Share2 size={16} className="mr-2" aria-hidden="true" />
            {t("downloadResults.shareCard")}
          </Button>

          {/* Comparison view */}
          {comparisonIndex !== null && originalFiles && (
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-medium">
                  {t("comparison.title")}
                </h3>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setComparisonIndex(null)}
                >
                  {t("preview.close")}
                </Button>
              </div>
              <BeforeAfterSlider
                beforeSrc={getOriginalUrl(comparisonIndex) || ""}
                afterSrc={converted[comparisonIndex]?.image_data || ""}
                beforeSize={
                  originalFiles[sourceIndexFor(comparisonIndex)]?.size
                }
                afterSize={
                  converted[comparisonIndex]
                    ? Math.ceil(
                        ((converted[comparisonIndex].image_data.split(",")[1] ||
                          "").length *
                          3) /
                          4
                      )
                    : undefined
                }
                className="h-64 rounded-lg"
              />
            </div>
          )}

          {viewMode === "grid" ? (
            <ThumbnailGrid
              items={convertedWithIds.map((c) => ({
                id: c.id,
                name: c.image.image_name,
                size: Math.ceil(
                  ((c.image.image_data.split(",")[1] || "").length * 3) / 4
                ),
                thumbnail: c.image.image_data,
                downloadUrl: c.image.image_data,
              }))}
              viewMode={viewMode}
              onViewModeChange={handleViewModeChange}
              selectedIds={selection.selectedIds}
              onSelect={selection.handleClick}
              onSelectAll={selection.selectAll}
              onDeselectAll={selection.deselectAll}
              onPreview={(index) => setPreviewIndex(index)}
              onRemove={() => {}} // No removal for converted
              onRemoveSelected={() => {}}
              showSelectionControls
            />
          ) : (
            <>
              {/* View mode toggle + selection */}
              <ThumbnailGrid
                items={convertedWithIds.map((c) => ({
                  id: c.id,
                  name: c.image.image_name,
                  size: Math.ceil(
                    ((c.image.image_data.split(",")[1] || "").length * 3) / 4
                  ),
                  thumbnail: c.image.image_data,
                  downloadUrl: c.image.image_data,
                }))}
                viewMode={viewMode}
                onViewModeChange={handleViewModeChange}
                selectedIds={selection.selectedIds}
                onSelect={selection.handleClick}
                onSelectAll={selection.selectAll}
                onDeselectAll={selection.deselectAll}
                onPreview={(index) => setPreviewIndex(index)}
                onRemove={() => {}}
                onRemoveSelected={() => {}}
                showSelectionControls={selection.hasSelection}
                hideItems
              />

              {/* List of converted images (mobile-first native cards with thumbnail + 44px actions) */}
              <div className="space-y-3 max-h-[28rem] overflow-y-auto pr-1">
                <ul className="space-y-3">
                  {converted.map((image, index) => {
                    const outBytes = Math.ceil(
                      ((image.image_data.split(",")[1] || "").length * 3) / 4
                    );
                    const origBytes =
                      originalFiles?.[image.sourceIndex ?? index]?.size ?? 0;
                    const savedPct =
                      origBytes > 0
                        ? Math.round(((origBytes - outBytes) / origBytes) * 100)
                        : 0;
                    const toolsOpen = expandedToolsIndex === index;
                    return (
                    <li
                      key={index}
                      className="flex flex-col gap-3 p-3 rounded-xl border bg-card text-card-foreground shadow-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={image.image_data}
                          alt={image.image_name}
                          onClick={() => setPreviewIndex(index)}
                          className="w-14 h-14 rounded-lg object-cover border shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          {editingIndex === index ? (
                            <div className="flex items-center gap-1.5">
                              <Input
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    commitInlineRename(index, image.image_name);
                                  } else if (e.key === "Escape") {
                                    setEditingIndex(null);
                                  }
                                }}
                                className="h-9 text-xs"
                                aria-label={t("rename.title")}
                                autoFocus
                              />
                              <Button
                                type="button"
                                size="icon"
                                variant="default"
                                className="h-9 w-9 shrink-0"
                                onClick={() =>
                                  commitInlineRename(index, image.image_name)
                                }
                                aria-label="Save filename"
                              >
                                <Check size={14} aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-9 w-9 shrink-0"
                                onClick={() => setEditingIndex(null)}
                                aria-label={t("preview.close")}
                              >
                                <X size={14} aria-hidden="true" />
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <a
                                download={image.image_name}
                                href={image.image_data}
                                title={t("downloadResults.downloadTitle", {
                                  fileName: image.image_name,
                                })}
                                className="text-sm font-semibold text-primary hover:underline truncate flex-1"
                              >
                                {image.image_name}
                              </a>
                              {onSmartRename && (
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                                  onClick={() => {
                                    setEditingIndex(index);
                                    setEditingName(image.image_name);
                                  }}
                                  aria-label={`Rename ${image.image_name}`}
                                  title={t("rename.title")}
                                >
                                  <PenLine size={14} aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                          )}
                          <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1 tabular-nums flex-wrap">
                            {origBytes > 0 && (
                              <span>{formatBytes(origBytes)} →</span>
                            )}
                            <span className="font-semibold text-foreground">
                              {formatBytes(outBytes)}
                            </span>
                            {origBytes > 0 && savedPct > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold">
                                -{savedPct}%
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Primary 44px touch actions */}
                      <div className="grid grid-cols-4 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 px-2 text-xs gap-1.5"
                          onClick={() => setPreviewIndex(index)}
                          aria-label={t("downloadResults.previewTitle", {
                            fileName: image.image_name,
                          })}
                        >
                          <Eye size={16} aria-hidden="true" />
                          <span className="hidden sm:inline">{t("comparison.after")}</span>
                        </Button>
                        <Button
                          variant="default"
                          className="min-h-11 px-2 text-xs gap-1.5"
                          asChild
                        >
                          <a
                            download={image.image_name}
                            href={image.image_data}
                            aria-label={t("downloadResults.downloadTitle", {
                              fileName: image.image_name,
                            })}
                          >
                            <Download size={16} aria-hidden="true" />
                            <span className="hidden sm:inline">Save</span>
                          </a>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 px-2 text-xs gap-1.5"
                          onClick={() => handleShareImage(image)}
                          aria-label={t("downloadResults.shareTitle", {
                            fileName: image.image_name,
                          })}
                        >
                          <Share2 size={16} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant={toolsOpen ? "secondary" : "outline"}
                          className="min-h-11 px-2 text-xs"
                          onClick={() =>
                            setExpandedToolsIndex(toolsOpen ? null : index)
                          }
                          aria-expanded={toolsOpen}
                          aria-label="More tools"
                        >
                          <MoreHorizontal size={16} aria-hidden="true" />
                        </Button>
                      </div>

                      {/* Expandable secondary tools */}
                      {toolsOpen && (
                        <div className="flex flex-wrap gap-2 pt-2 border-t">
                          {originalUrls.has(index) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-10 text-xs gap-1.5"
                              onClick={() =>
                                setComparisonIndex(
                                  comparisonIndex === index ? null : index
                                )
                              }
                            >
                              <SplitSquareHorizontal size={15} aria-hidden="true" />
                              {t("comparison.toggle")}
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-10 text-xs gap-1.5"
                            onClick={() => copyImageToClipboard(image)}
                          >
                            <Copy size={15} aria-hidden="true" />
                            PNG
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-10 text-xs gap-1.5"
                            onClick={() => copyDataUri(image)}
                          >
                            <Code2 size={15} aria-hidden="true" />
                            Data URI
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-10 text-xs gap-1.5"
                            onClick={() => handleSmartNameAndAlt(image, index)}
                          >
                            <Sparkles size={15} aria-hidden="true" />
                            SEO Name
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-10 text-xs gap-1.5"
                            onClick={() => setResponsiveIndex(index)}
                          >
                            <Layers size={15} aria-hidden="true" />
                            {t("responsive.title")}
                          </Button>
                        </div>
                      )}
                    </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}

          {/* Custom Export Filename (ZIP / PDF / PPTX) */}
          <div className="space-y-1.5 pt-1">
            <Label
              htmlFor="export-base-name"
              className="text-xs text-muted-foreground"
            >
              Export filename (.zip / .pdf / .pptx)
            </Label>
            <Input
              id="export-base-name"
              value={exportBaseName}
              onChange={(e) => setExportBaseName(e.target.value)}
              placeholder="imageprox-export"
              className="h-10 text-sm"
            />
          </div>

          {/* Download buttons */}
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={downloadImagesZip}
              disabled={converted.length === 0}
              className="flex-1"
            >
              <Download size={18} className="mr-2" aria-hidden="true" />
              {t("downloadResults.downloadAllZip")}
            </Button>
            {supportsDirectoryExport() && (
              <Button
                type="button"
                variant="outline"
                onClick={handleSaveToFolder}
                disabled={converted.length === 0}
              >
                <FolderOutput size={18} className="mr-2" aria-hidden="true" />
                {t("downloadResults.saveToFolder")}
              </Button>
            )}
            {selection.hasSelection && (
              <Button onClick={downloadSelected} variant="outline">
                <Download size={18} className="mr-2" aria-hidden="true" />
                {t("gallery.selected", { count: selection.selectedCount })}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={handleExportPdf}
              disabled={converted.length === 0}
              className="min-h-10"
            >
              <FileDown size={17} className="mr-1.5" aria-hidden="true" />
              {t("export.pdfButton")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleExportPptx}
              disabled={converted.length === 0}
              className="min-h-10"
            >
              <Presentation size={17} className="mr-1.5" aria-hidden="true" />
              {t("export.pptxButton")}
            </Button>
          </div>

          {/* Cross-platform Share Dialog (Desktop & fallback when OS file-share is unavailable) */}
          <Dialog
            open={shareTarget !== null}
            onOpenChange={(open) => {
              if (!open) setShareTarget(null);
            }}
          >
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Share2 size={18} aria-hidden="true" />
                  Share Image
                </DialogTitle>
              </DialogHeader>
              {shareTarget && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 p-2.5 rounded-lg border bg-muted/30">
                    <img
                      src={shareTarget.image_data}
                      alt={shareTarget.image_name}
                      className="w-14 h-14 rounded-md object-cover border shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">
                        {shareTarget.image_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Copy &amp; paste directly into WhatsApp, Telegram, Discord, or Facebook.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="default"
                      className="min-h-11"
                      onClick={() => copyImageToClipboard(shareTarget)}
                    >
                      <Copy size={16} className="mr-1.5" aria-hidden="true" />
                      Copy Image
                    </Button>
                    <Button variant="outline" className="min-h-11" asChild>
                      <a
                        download={shareTarget.image_name}
                        href={shareTarget.image_data}
                      >
                        <Download size={16} className="mr-1.5" aria-hidden="true" />
                        Save File
                      </a>
                    </Button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 border-t">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-10 text-xs"
                      onClick={() => handleShareToPlatform("whatsapp")}
                    >
                      WhatsApp
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-10 text-xs"
                      onClick={() => handleShareToPlatform("telegram")}
                    >
                      Telegram
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-10 text-xs"
                      onClick={() => handleShareToPlatform("facebook")}
                    >
                      Facebook
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>

          {/* Responsive sizes dialog */}
          <Dialog
            open={responsiveIndex !== null}
            onOpenChange={(open) => {
              if (!open) setResponsiveIndex(null);
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>{t("responsive.title")}</DialogTitle>
              </DialogHeader>
              {responsiveIndex !== null && converted[responsiveIndex] && (
                <Suspense fallback={<div className="py-8 text-center text-sm text-muted-foreground">Loading...</div>}>
                  <ResponsiveGenerator
                    imageSrc={converted[responsiveIndex].image_data}
                    imageName={converted[responsiveIndex].image_name}
                    onDownload={async (generated) => {
                      await generateZip(
                        generated.map((img) => ({
                          image_name: img.name,
                          image_data: img.data,
                        }))
                      );
                      toast.success(t("toast.downloadComplete"));
                    }}
                  />
                </Suspense>
              )}
            </DialogContent>
          </Dialog>

          {/* Preview Modal */}
          {previewIndex !== null && (
            <Suspense fallback={null}>
              <AdvancedImagePreviewModal
                isOpen={previewIndex !== null}
                onClose={() => setPreviewIndex(null)}
                images={converted.map(
                  (img): ModalImageObject => ({
                    src: img.image_data,
                    alt: `Preview of ${img.image_name}`,
                    title: img.image_name,
                  })
                )}
                currentIndex={previewIndex}
                onNavigate={(newIndex) => setPreviewIndex(newIndex)}
                onApplyEdit={onApplyEdit}
              />
            </Suspense>
          )}
        </>
      ) : (
        <div className="text-center text-muted-foreground p-8 border rounded-lg">
          <p>{t("downloadResults.noDownload")}</p>
          <p className="text-sm">{t("downloadResults.processFirst")}</p>
        </div>
      )}
    </div>
  );
};

export default FileRenderDownload;
