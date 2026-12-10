import React, { useState, useCallback, useEffect, useRef, Suspense, lazy } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  UploadCloud,
  FolderOpen,
  XCircle,
  FileImage,
  Eye,
  Link,
  Info,
  RotateCw,
  Palette,
  Sparkles,
  Wand2,
  Camera,
  ScanText,
} from "lucide-react";
import { createSampleStudioPhoto } from "@/lib/sampleImage";
import { restoreImageFile } from "@/lib/restore";
import { processDocumentScan } from "@/lib/docScanner";
import { toast } from "sonner";
import AdvancedImagePreviewModal, {
  type ImageObject as ModalImageObject,
} from "@/components/modals/AdvancedImagePreviewModal";
import ExifInspectorDialog from "@/components/modals/ExifInspectorDialog";

const CameraStudioModal = lazy(
  () => import("@/components/modals/CameraStudioModal")
);
import ThumbnailGrid from "@/components/gallery/ThumbnailGrid";
import DropzoneOverlay from "@/components/upload/DropzoneOverlay";
import UrlImporter from "@/components/upload/UrlImporter";
import { useDropzone } from "@/hooks/useDropzone";
import { useSelection } from "@/hooks/useSelection";
import type { ConvertedImage, ViewMode } from "@/types";
import { loadFromLocalStorage, saveToLocalStorage } from "@/lib/utils";
import { rotateImage, toGrayscale } from "@/lib/imageFilters";
import { v4 as uuidv4 } from "uuid";

interface FileUploadProps {
  images: File[];
  setImages: React.Dispatch<React.SetStateAction<File[]>>;
  setConverted: (convertedImages: ConvertedImage[]) => void;
  onApplyEdit?: (editedImage: {
    newSrc: string;
    originalIndex: number;
  }) => void;
  openTriggerRef?: React.MutableRefObject<(() => void) | null>;
  viewModeToggleRef?: React.MutableRefObject<(() => void) | null>;
}

const DEFAULT_ACCEPT = ["image/*"];

const FileUpload: React.FC<FileUploadProps> = ({
  images,
  setImages,
  setConverted,
  onApplyEdit,
  openTriggerRef,
  viewModeToggleRef,
}) => {
  const fileIdsRef = useRef<WeakMap<File, string>>(new WeakMap());
  const [thumbnails, setThumbnails] = useState<Map<File, string>>(
    () => new Map()
  );
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [exifIndex, setExifIndex] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>(
    loadFromLocalStorage<ViewMode>("uploadViewMode") || "list"
  );
  const [urlImporterOpen, setUrlImporterOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<"photo" | "scan">("photo");
  const { t } = useTranslation();

  // Stable IDs per File instance for selection
  const getFileId = useCallback((file: File): string => {
    const existing = fileIdsRef.current.get(file);
    if (existing) return existing;
    const id = uuidv4();
    fileIdsRef.current.set(file, id);
    return id;
  }, []);

  const itemsWithIds = images.map((file) => ({
    id: getFileId(file),
    file,
    thumbnail: thumbnails.get(file),
  }));

  const selection = useSelection(itemsWithIds);

  // Generate thumbnail for a file
  const generateThumbnail = useCallback((file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const maxSize = 200;
          let { width, height } = img;

          if (width > height) {
            if (width > maxSize) {
              height = (height * maxSize) / width;
              width = maxSize;
            }
          } else {
            if (height > maxSize) {
              width = (width * maxSize) / height;
              height = maxSize;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL("image/jpeg", 0.7));
          } else {
            resolve(e.target?.result as string);
          }
        };
        img.onerror = () => resolve(e.target?.result as string);
        img.src = e.target?.result as string;
      };
      reader.onerror = () => resolve("");
      reader.readAsDataURL(file);
    });
  }, []);

  // Generate missing thumbnails whenever `images` changes (e.g. from modal edits or EXIF strip)
  const pendingThumbnailsRef = useRef<Set<File>>(new Set());
  useEffect(() => {
    const missing = images.filter(
      (file) => !thumbnails.has(file) && !pendingThumbnailsRef.current.has(file)
    );
    if (missing.length === 0) return;

    missing.forEach((f) => pendingThumbnailsRef.current.add(f));
    let cancelled = false;

    Promise.all(
      missing.map(async (file) => ({
        file,
        thumb: await generateThumbnail(file),
      }))
    ).then((results) => {
      if (cancelled) return;
      setThumbnails((prev) => {
        const next = new Map(prev);
        for (const { file, thumb } of results) {
          next.set(file, thumb);
          pendingThumbnailsRef.current.delete(file);
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [images, thumbnails, generateThumbnail]);

  const addFiles = useCallback(
    (newFiles: File[]) => {
      newFiles.forEach((f) => {
        if (!fileIdsRef.current.has(f)) fileIdsRef.current.set(f, uuidv4());
      });
      setImages((prev) => [...prev, ...newFiles]);
      // Results from a previous batch no longer match the new file list.
      setConverted([]);
    },
    [setImages, setConverted]
  );

  // Enhanced dropzone
  const { isDragActive, getRootProps, getInputProps, open } = useDropzone({
    onDrop: addFiles,
    accept: DEFAULT_ACCEPT,
  });

  useEffect(() => {
    if (openTriggerRef) openTriggerRef.current = open;
  }, [open, openTriggerRef]);

  useEffect(() => {
    if (viewModeToggleRef) {
      viewModeToggleRef.current = () => {
        setViewMode((prev) => {
          const next = prev === "list" ? "grid" : "list";
          saveToLocalStorage("uploadViewMode", next);
          return next;
        });
      };
    }
  }, [viewModeToggleRef]);

  const handleUrlImport = useCallback(
    (file: File) => {
      addFiles([file]);
    },
    [addFiles]
  );

  const handleRemoveFile = (indexToRemove: number) => {
    if (previewIndex !== null) {
      if (indexToRemove === previewIndex) {
        handlePreviewClose();
      } else if (indexToRemove < previewIndex) {
        setPreviewIndex((prev) => (prev !== null ? prev - 1 : null));
      }
    }

    setImages((prev) => prev.filter((_, index) => index !== indexToRemove));
    setConverted([]);
  };

  const handleRemoveSelected = () => {
    const idsToRemove = selection.selectedIds;
    setImages((prev) =>
      prev.filter((file) => !idsToRemove.has(getFileId(file)))
    );
    selection.deselectAll();
    setConverted([]);
    if (previewIndex !== null) {
      handlePreviewClose();
    }
  };

  const handleRestoreOne = async (index: number) => {
    const file = images[index];
    if (!file || batchBusy) return;
    setBatchBusy(true);
    try {
      const restored = await restoreImageFile(file);
      setImages((prev) =>
        prev.map((f, idx) => (idx === index ? restored : f))
      );
      setConverted([]);
      toast.success(t("restore.applied"));
    } catch {
      toast.error(t("restore.error"));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleScanCleanOne = async (index: number) => {
    const file = images[index];
    if (!file || batchBusy) return;
    setBatchBusy(true);
    const url = URL.createObjectURL(file);
    try {
      const blob = await processDocumentScan(url, {
        autoCrop: true,
        style: "magic",
      });
      const baseName = file.name.replace(/\.[^/.]+$/, "");
      const scannedFile = new File([blob], `scan_${baseName}.png`, {
        type: "image/png",
        lastModified: Date.now(),
      });
      setImages((prev) =>
        prev.map((f, idx) => (idx === index ? scannedFile : f))
      );
      setConverted([]);
      toast.success(t("camera.scanApplied"));
    } catch {
      toast.error(t("camera.captureError"));
    } finally {
      URL.revokeObjectURL(url);
      setBatchBusy(false);
    }
  };

  const handleBatchTransform = async (mode: "rotate" | "grayscale") => {
    if (images.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      const transformed = await Promise.all(
        images.map(async (file) => {
          const url = URL.createObjectURL(file);
          try {
            const dataUrl =
              mode === "rotate" ? await rotateImage(url) : await toGrayscale(url);
            const res = await fetch(dataUrl);
            const blob = await res.blob();
            return new File([blob], file.name, {
              type: blob.type || "image/png",
              lastModified: Date.now(),
            });
          } finally {
            URL.revokeObjectURL(url);
          }
        })
      );
      setImages(transformed);
      setConverted([]);
    } catch (err) {
      console.error("Batch transform failed:", err);
    } finally {
      setBatchBusy(false);
    }
  };

  const handlePreviewOpen = (index: number) => {
    if (index < 0 || index >= images.length) {
      handlePreviewClose();
      return;
    }
    const fileToPreview = images[index];
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    const newPreviewUrl = URL.createObjectURL(fileToPreview);
    setPreviewUrl(newPreviewUrl);
    setPreviewIndex(index);
  };

  const handlePreviewClose = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
    }
    setPreviewIndex(null);
  };

  const handleViewModeChange = (mode: ViewMode) => {
    const update = () => {
      setViewMode(mode);
      saveToLocalStorage("uploadViewMode", mode);
    };
    if (typeof document !== "undefined" && "startViewTransition" in document) {
      (document as Document & { startViewTransition: (cb: () => void) => void }).startViewTransition(update);
    } else {
      update();
    }
  };

  const handleTrySample = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (batchBusy) return;
    setBatchBusy(true);
    try {
      const sample = await createSampleStudioPhoto();
      addFiles([sample]);
    } finally {
      setBatchBusy(false);
    }
  };

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  return (
    <div className="w-full p-4 space-y-6" {...getRootProps()}>
      {/* Full-page dropzone overlay */}
      <DropzoneOverlay isActive={isDragActive} />

      {/* Upload area */}
      <div>
        <input
          {...getInputProps()}
          id="file-upload"
          className="hidden"
        />
        <div
          role="button"
          tabIndex={0}
          onClick={() => open()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              open();
            }
          }}
          className="flex flex-col items-center justify-center w-full h-44 sm:h-48 border-2 border-dashed rounded-xl cursor-pointer bg-card hover:bg-muted/50 transition-colors px-4 text-center"
        >
          <div className="flex flex-col items-center justify-center pt-5 pb-6">
            <UploadCloud className="w-10 h-10 mb-3 text-muted-foreground" aria-hidden="true" />
            <p className="mb-2 text-sm text-muted-foreground">
              <span className="font-semibold text-primary">
                {t("fileUpload.clickToUpload")}
              </span>{" "}
              {t("fileUpload.dragAndDrop")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("fileUpload.imageTypes")}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {t("fileUpload.pasteHint")}
            </p>
          </div>
        </div>

        {/* Classic Files/Gallery picker + Camera, Scan, URL import + Try Sample buttons */}
        <div className="flex flex-wrap justify-center gap-2 mt-3">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              open();
            }}
            className="text-xs min-h-11 px-4"
          >
            <FolderOpen size={15} className="mr-1.5" aria-hidden="true" />
            {t("fileUpload.browseGallery")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setCameraMode("photo");
              setCameraOpen(true);
            }}
            className="text-xs min-h-11 px-3.5"
          >
            <Camera size={15} className="mr-1.5" aria-hidden="true" />
            {t("camera.takePhotoBtn")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setCameraMode("scan");
              setCameraOpen(true);
            }}
            className="text-xs min-h-11 px-3.5"
          >
            <ScanText size={15} className="mr-1.5" aria-hidden="true" />
            {t("camera.scanDocBtn")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setUrlImporterOpen(true);
            }}
            className="text-xs min-h-11 px-3.5"
          >
            <Link size={15} className="mr-1.5" aria-hidden="true" />
            {t("fileUpload.urlImport")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={batchBusy}
            onClick={handleTrySample}
            className="text-xs min-h-11 px-3.5"
          >
            <Sparkles size={15} className="mr-1.5" aria-hidden="true" />
            {t("fileUpload.trySample")}
          </Button>
        </div>
      </div>

      {/* File list / grid */}
      {itemsWithIds.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm font-medium text-foreground">
              {t("fileUpload.selectedFiles", {
                count: itemsWithIds.length,
              })}
            </p>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={batchBusy}
                onClick={() => handleBatchTransform("rotate")}
                title={t("batch.rotateAll")}
              >
                <RotateCw size={13} className="mr-1" aria-hidden="true" />
                {t("batch.rotateAll")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={batchBusy}
                onClick={() => handleBatchTransform("grayscale")}
                title={t("batch.grayscaleAll")}
              >
                <Palette size={13} className="mr-1" aria-hidden="true" />
                {t("batch.grayscaleAll")}
              </Button>
            </div>
          </div>

          {viewMode === "grid" ? (
            <ThumbnailGrid
              items={itemsWithIds.map((f) => ({
                id: f.id,
                name: f.file.name,
                size: f.file.size,
                thumbnail: f.thumbnail,
              }))}
              viewMode={viewMode}
              onViewModeChange={handleViewModeChange}
              selectedIds={selection.selectedIds}
              onSelect={selection.handleClick}
              onSelectAll={selection.selectAll}
              onDeselectAll={selection.deselectAll}
              onPreview={handlePreviewOpen}
              onRemove={handleRemoveFile}
              onRemoveSelected={handleRemoveSelected}
            />
          ) : (
            <>
              {/* View mode toggle */}
              <ThumbnailGrid
                items={itemsWithIds.map((f) => ({
                  id: f.id,
                  name: f.file.name,
                  size: f.file.size,
                  thumbnail: f.thumbnail,
                }))}
                viewMode={viewMode}
                onViewModeChange={handleViewModeChange}
                selectedIds={selection.selectedIds}
                onSelect={selection.handleClick}
                onSelectAll={selection.selectAll}
                onDeselectAll={selection.deselectAll}
                onPreview={handlePreviewOpen}
                onRemove={handleRemoveFile}
                onRemoveSelected={handleRemoveSelected}
                showSelectionControls={selection.hasSelection}
                hideItems
              />

              {/* List view */}
              <div className="border rounded-lg p-3 max-h-60 overflow-y-auto bg-card">
                <ul className="space-y-2">
                  {itemsWithIds.map((fileItem, index) => (
                    <li
                      key={fileItem.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-lg border border-border/50 bg-background/50 hover:bg-muted/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {fileItem.thumbnail ? (
                          <img
                            src={fileItem.thumbnail}
                            alt={fileItem.file.name}
                            className="w-11 h-11 rounded-md object-cover flex-shrink-0 border"
                          />
                        ) : (
                          <FileImage
                            size={22}
                            className="text-muted-foreground flex-shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className="text-sm font-medium truncate text-foreground"
                            title={fileItem.file.name}
                          >
                            {fileItem.file.name}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {(fileItem.file.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2 flex-wrap">
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-10 w-10"
                          disabled={batchBusy}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleScanCleanOne(index);
                          }}
                          aria-label={t("camera.scanCleanTitle")}
                          title={t("camera.scanCleanTitle")}
                        >
                          <ScanText size={17} aria-hidden="true" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-10 w-10"
                          disabled={batchBusy}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRestoreOne(index);
                          }}
                          aria-label={t("restore.autoAll")}
                          title={t("restore.autoAll")}
                        >
                          <Wand2 size={17} aria-hidden="true" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-10 w-10"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExifIndex(index);
                          }}
                          aria-label={t("exif.inspectTitle", {
                            fileName: fileItem.file.name,
                          })}
                          title={t("exif.inspectTitle", {
                            fileName: fileItem.file.name,
                          })}
                        >
                          <Info size={17} aria-hidden="true" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-10 w-10"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePreviewOpen(index);
                          }}
                          aria-label={t("fileUpload.previewTitle", {
                            fileName: fileItem.file.name,
                          })}
                          title={t("fileUpload.previewTitle", {
                            fileName: fileItem.file.name,
                          })}
                        >
                          <Eye size={17} aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive/80 h-10 w-10 rounded-full"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveFile(index);
                          }}
                          aria-label={t("fileUpload.removeTitle", {
                            fileName: fileItem.file.name,
                          })}
                          title={t("fileUpload.removeTitle", {
                            fileName: fileItem.file.name,
                          })}
                        >
                          <XCircle size={20} aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      )}

      {/* URL Importer Dialog */}
      <UrlImporter
        open={urlImporterOpen}
        onOpenChange={setUrlImporterOpen}
        onImport={handleUrlImport}
      />

      {/* Camera & Document Scanner Modal */}
      {cameraOpen && (
        <Suspense fallback={null}>
          <CameraStudioModal
            key={cameraMode}
            open={cameraOpen}
            onOpenChange={setCameraOpen}
            initialMode={cameraMode}
            onCaptureFiles={(files) => addFiles(files)}
          />
        </Suspense>
      )}

      {/* EXIF Inspector Dialog */}
      <ExifInspectorDialog
        open={exifIndex !== null}
        onOpenChange={(open) => {
          if (!open) setExifIndex(null);
        }}
        file={exifIndex !== null ? images[exifIndex] ?? null : null}
        onStripMetadata={(cleanFile) => {
          if (exifIndex === null) return;
          setImages((prev) =>
            prev.map((f, idx) => (idx === exifIndex ? cleanFile : f))
          );
          setConverted([]);
        }}
      />

      {/* Preview Modal */}
      {previewIndex !== null && images[previewIndex] && (
        <AdvancedImagePreviewModal
          isOpen={previewIndex !== null && !!previewUrl}
          onClose={handlePreviewClose}
          images={images.map(
            (file): ModalImageObject => ({
              src: "",
              alt: t("fileUpload.previewAlt", {
                fileName: file.name,
              }),
              title: file.name,
            })
          )}
          currentIndex={previewIndex}
          onNavigate={(newIndex) => handlePreviewOpen(newIndex)}
          imageOverrideSrc={previewUrl}
          onApplyEdit={onApplyEdit}
        />
      )}
    </div>
  );
};

export default FileUpload;
