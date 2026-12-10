import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ShieldAlert, ShieldCheck, Info, Trash2 } from "lucide-react";
import {
  inspectImageMetadata,
  stripImageMetadata,
  type ImageMetadata,
} from "@/lib/exif";
import { formatBytes } from "@/hooks/useStats";
import { toast } from "sonner";

interface ExifInspectorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: File | null;
  onStripMetadata?: (strippedFile: File) => void;
}

const ExifInspectorDialog: React.FC<ExifInspectorDialogProps> = ({
  open,
  onOpenChange,
  file,
  onStripMetadata,
}) => {
  const { t } = useTranslation();
  const [meta, setMeta] = useState<ImageMetadata | null>(null);
  const [loading, setLoading] = useState(false);
  const [stripping, setStripping] = useState(false);

  useEffect(() => {
    if (!open || !file) {
      setMeta(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    inspectImageMetadata(file)
      .then((res) => {
        if (!cancelled) setMeta(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, file]);

  const handleStrip = async () => {
    if (!file || !onStripMetadata) return;
    setStripping(true);
    try {
      const cleanFile = await stripImageMetadata(file);
      onStripMetadata(cleanFile);
      toast.success(t("exif.strippedSuccess"));
      onOpenChange(false);
    } catch {
      toast.error(t("exif.stripError"));
    } finally {
      setStripping(false);
    }
  };

  const rows: { label: string; value?: string | number }[] = meta
    ? [
        { label: t("exif.fileName"), value: meta.fileName },
        { label: t("exif.fileSize"), value: formatBytes(meta.fileSize) },
        { label: t("exif.mimeType"), value: meta.mimeType },
        {
          label: t("exif.dimensions"),
          value:
            meta.width && meta.height
              ? `${meta.width} × ${meta.height} px`
              : undefined,
        },
        { label: t("exif.cameraMake"), value: meta.cameraMake },
        { label: t("exif.cameraModel"), value: meta.cameraModel },
        { label: t("exif.dateTime"), value: meta.dateTime },
        { label: t("exif.exposure"), value: meta.exposureTime },
        {
          label: t("exif.aperture"),
          value: meta.fNumber ? `f/${meta.fNumber}` : undefined,
        },
        { label: t("exif.iso"), value: meta.iso },
        {
          label: t("exif.focalLength"),
          value: meta.focalLength ? `${meta.focalLength} mm` : undefined,
        },
        { label: t("exif.software"), value: meta.software },
      ].filter((r) => r.value !== undefined && r.value !== "")
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Info size={18} aria-hidden="true" />
            {t("exif.title")}
          </DialogTitle>
          <DialogDescription>{t("exif.description")}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-8">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : meta ? (
          <div className="space-y-4">
            <div
              className={`flex items-center gap-2 p-3 rounded-lg border text-sm ${
                meta.hasGps
                  ? "bg-destructive/10 border-destructive/30 text-destructive"
                  : meta.hasExif
                  ? "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400"
                  : "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {meta.hasGps ? (
                <ShieldAlert size={18} className="shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck size={18} className="shrink-0" aria-hidden="true" />
              )}
              <span>
                {meta.hasGps
                  ? t("exif.gpsDetected")
                  : meta.hasExif
                  ? t("exif.exifDetected")
                  : t("exif.clean")}
              </span>
            </div>

            <div className="border rounded-md divide-y max-h-64 overflow-y-auto text-sm">
              {rows.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between px-3 py-2 gap-4"
                >
                  <span className="text-muted-foreground">{row.label}</span>
                  <span className="font-medium truncate text-right">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>

            {meta.hasExif && onStripMetadata && (
              <Button
                variant="destructive"
                className="w-full"
                onClick={handleStrip}
                disabled={stripping}
              >
                <Trash2 size={16} className="mr-2" aria-hidden="true" />
                {t("exif.stripButton")}
              </Button>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default ExifInspectorDialog;
