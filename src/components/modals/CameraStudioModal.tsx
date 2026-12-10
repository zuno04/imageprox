import React, { useEffect, useRef, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Camera,
  SwitchCamera,
  ScanText,
  Check,
  Trash2,
  FileDown,
  AlertCircle,
} from "lucide-react";
import { processDocumentScan, type ScanStyle } from "@/lib/docScanner";
import { exportImagesToPdf } from "@/lib/pdfExport";
import { toast } from "sonner";

interface CameraStudioModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode?: "photo" | "scan";
  onCaptureFiles: (files: File[]) => void;
}

interface CapturedItem {
  id: string;
  file: File;
  previewUrl: string;
}

const CameraStudioModal: React.FC<CameraStudioModalProps> = ({
  open,
  onOpenChange,
  initialMode = "photo",
  onCaptureFiles,
}) => {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [mode, setMode] = useState<"photo" | "scan">(initialMode);
  const [facingMode, setFacingMode] = useState<"user" | "environment">(
    initialMode === "scan" ? "environment" : "user"
  );
  const [autoCrop, setAutoCrop] = useState(true);
  const [scanStyle, setScanStyle] = useState<ScanStyle>("magic");
  const [captured, setCaptured] = useState<CapturedItem[]>([]);
  const capturedRef = useRef<CapturedItem[]>([]);
  capturedRef.current = captured;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setFacingMode(initialMode === "scan" ? "environment" : "user");
    }
  }, [open, initialMode]);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }

    let cancelled = false;
    setError(null);

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t("camera.unsupported"));
        return;
      }
      stopStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof DOMException && err.name === "NotAllowedError"
              ? t("camera.permissionDenied")
              : t("camera.startError")
          );
        }
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, stopStream, t]);

  useEffect(() => {
    return () => {
      capturedRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const handleCapture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || busy) return;
    setBusy(true);

    try {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const targetAspect = 4 / 3;
      const videoAspect = vw / vh;

      // Match the visible object-cover 4:3 viewport so the scan guide aligns with the capture
      let sx = 0;
      let sy = 0;
      let sw = vw;
      let sh = vh;
      if (videoAspect > targetAspect) {
        sw = Math.round(vh * targetAspect);
        sx = Math.round((vw - sw) / 2);
      } else if (videoAspect < targetAspect) {
        sh = Math.round(vw / targetAspect);
        sy = Math.round((vh - sh) / 2);
      }

      const canvas = document.createElement("canvas");
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Mirror selfie capture if front camera in photo mode
      if (mode === "photo" && facingMode === "user") {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

      let blob: Blob;
      if (mode === "scan") {
        blob = await processDocumentScan(canvas, {
          autoCrop,
          style: scanStyle,
        });
      } else {
        const rawBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.92)
        );
        if (!rawBlob) throw new Error("Capture failed");
        blob = rawBlob;
      }

      const ext = mode === "scan" ? "png" : "jpg";
      const prefix = mode === "scan" ? "scan" : facingMode === "user" ? "selfie" : "photo";
      const file = new File(
        [blob],
        `${prefix}-${Date.now().toString(36)}.${ext}`,
        { type: blob.type, lastModified: Date.now() }
      );
      const previewUrl = URL.createObjectURL(file);
      setCaptured((prev) => [
        ...prev,
        { id: crypto.randomUUID(), file, previewUrl },
      ]);
    } catch {
      toast.error(t("camera.captureError"));
    } finally {
      setBusy(false);
    }
  };

  const handleFinishToStudio = () => {
    if (captured.length === 0) return;
    onCaptureFiles(captured.map((c) => c.file));
    captured.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setCaptured([]);
    onOpenChange(false);
  };

  const handleDirectPdf = async () => {
    if (captured.length === 0) return;
    setBusy(true);
    try {
      const converted = await Promise.all(
        captured.map(
          (item) =>
            new Promise<{ image_name: string; image_data: string }>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve({
                  image_name: item.file.name,
                  image_data: String(reader.result),
                });
              reader.onerror = () => reject(new Error("Read failed"));
              reader.readAsDataURL(item.file);
            })
        )
      );
      await exportImagesToPdf(converted, "scanned-documents.pdf");
      toast.success(t("export.pdfReady"));
    } catch {
      toast.error(t("export.pdfError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {mode === "scan" ? (
              <ScanText size={18} aria-hidden="true" />
            ) : (
              <Camera size={18} aria-hidden="true" />
            )}
            {t("camera.title")}
          </DialogTitle>
          <DialogDescription>{t("camera.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={mode === "photo" ? "default" : "outline"}
              className="min-h-11"
              onClick={() => {
                setMode("photo");
                setFacingMode("user");
              }}
            >
              <Camera size={15} className="mr-1.5" aria-hidden="true" />
              {t("camera.modePhoto")}
            </Button>
            <Button
              type="button"
              variant={mode === "scan" ? "default" : "outline"}
              className="min-h-11"
              onClick={() => {
                setMode("scan");
                setFacingMode("environment");
              }}
            >
              <ScanText size={15} className="mr-1.5" aria-hidden="true" />
              {t("camera.modeScan")}
            </Button>
          </div>

          <input
            ref={nativeCameraInputRef}
            type="file"
            accept="image/*"
            capture={facingMode === "user" ? "user" : "environment"}
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setBusy(true);
              try {
                let finalFile = file;
                if (mode === "scan") {
                  const url = URL.createObjectURL(file);
                  const img = new Image();
                  await new Promise<void>((resolve, reject) => {
                    img.onload = () => resolve();
                    img.onerror = () => reject(new Error("Load failed"));
                    img.src = url;
                  });
                  const c = document.createElement("canvas");
                  c.width = img.naturalWidth;
                  c.height = img.naturalHeight;
                  const cctx = c.getContext("2d");
                  if (cctx) {
                    cctx.drawImage(img, 0, 0);
                    const blob = await processDocumentScan(c, {
                      autoCrop,
                      style: scanStyle,
                    });
                    finalFile = new File(
                      [blob],
                      `scan-${Date.now().toString(36)}.png`,
                      { type: blob.type, lastModified: Date.now() }
                    );
                  }
                  URL.revokeObjectURL(url);
                }
                const previewUrl = URL.createObjectURL(finalFile);
                setCaptured((prev) => [
                  ...prev,
                  { id: crypto.randomUUID(), file: finalFile, previewUrl },
                ]);
              } catch {
                toast.error(t("camera.captureError"));
              } finally {
                setBusy(false);
              }
            }}
          />

          {/* Live Camera Viewport */}
          <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-black flex items-center justify-center">
            {error ? (
              <div className="p-4 text-center text-sm text-red-300 flex flex-col items-center gap-3">
                <AlertCircle size={24} aria-hidden="true" />
                <span>{error}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="min-h-11 px-4"
                  onClick={() => nativeCameraInputRef.current?.click()}
                >
                  <Camera size={15} className="mr-1.5" aria-hidden="true" />
                  {mode === "scan" ? t("camera.scanPage") : t("camera.takePhoto")}
                </Button>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`w-full h-full object-cover ${
                    mode === "photo" && facingMode === "user" ? "-scale-x-100" : ""
                  }`}
                />
                {mode === "scan" && (
                  <div
                    className="pointer-events-none absolute inset-5 border-2 border-dashed border-emerald-400/80 rounded-lg"
                    aria-hidden="true"
                  />
                )}
              </>
            )}

            <Button
              type="button"
              size="icon"
              variant="secondary"
              className="absolute top-3 right-3 h-11 w-11 rounded-full bg-black/60 text-white hover:bg-black/80"
              onClick={() =>
                setFacingMode((prev) =>
                  prev === "user" ? "environment" : "user"
                )
              }
              aria-label={t("camera.switchCamera")}
              title={t("camera.switchCamera")}
            >
              <SwitchCamera size={18} aria-hidden="true" />
            </Button>
          </div>

          {/* Document Scanner Controls */}
          {mode === "scan" && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border bg-muted/30 text-xs">
              <div className="flex items-center gap-2.5 min-h-10">
                <Checkbox
                  id="docAutoCrop"
                  checked={autoCrop}
                  onCheckedChange={(v) => setAutoCrop(v === true)}
                />
                <Label htmlFor="docAutoCrop" className="text-xs cursor-pointer">
                  {t("camera.autoCrop")}
                </Label>
              </div>
              <div className="flex items-center gap-1.5">
                {(["magic", "bw", "original"] as ScanStyle[]).map((s) => (
                  <Button
                    key={s}
                    type="button"
                    size="sm"
                    variant={scanStyle === s ? "default" : "outline"}
                    className="min-h-9 text-xs px-3"
                    onClick={() => setScanStyle(s)}
                  >
                    {t(`camera.style_${s}`)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Shutter Button */}
          <Button
            type="button"
            className="w-full min-h-11"
            disabled={Boolean(error) || busy}
            onClick={handleCapture}
          >
            <Camera size={17} className="mr-2" aria-hidden="true" />
            {mode === "scan" ? t("camera.scanPage") : t("camera.takePhoto")}
          </Button>

          {/* Captured Queue */}
          {captured.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {t("camera.capturedCount", { count: captured.length })}
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {captured.map((item, idx) => (
                  <div
                    key={item.id}
                    className="relative w-16 h-16 rounded-md overflow-hidden border shrink-0 group"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(item.previewUrl);
                        setCaptured((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      aria-label={t("fileUpload.removeTitle", {
                        fileName: item.file.name,
                      })}
                      className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/70 text-white"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="flex-1 min-h-10"
                  onClick={handleFinishToStudio}
                >
                  <Check size={15} className="mr-1.5" aria-hidden="true" />
                  {t("camera.addToStudio", { count: captured.length })}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-10"
                  disabled={busy}
                  onClick={handleDirectPdf}
                >
                  <FileDown size={15} className="mr-1.5" aria-hidden="true" />
                  PDF
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CameraStudioModal;
