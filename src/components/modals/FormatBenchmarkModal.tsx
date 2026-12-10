import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import imageCompression from "browser-image-compression";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Gauge, Trophy, Check } from "lucide-react";
import { formatBytes } from "@/hooks/useStats";
import { isHeicFile, decodeHeic } from "@/lib/heic";
import type { OutputFormat } from "@/types";

interface BenchmarkResult {
  format: OutputFormat;
  label: string;
  size: number;
  durationMs: number;
  savingsPercent: number;
  supported: boolean;
}

interface FormatBenchmarkModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: File | null;
  quality: number;
  maxWidthOrHeight: number;
  onSelectFormat: (format: OutputFormat) => void;
}

const BENCHMARK_FORMATS: { format: OutputFormat; label: string }[] = [
  { format: "image/avif", label: "AVIF" },
  { format: "image/webp", label: "WebP" },
  { format: "image/jpeg", label: "JPEG" },
  { format: "image/png", label: "PNG" },
];

const FormatBenchmarkModal: React.FC<FormatBenchmarkModalProps> = ({
  open,
  onOpenChange,
  file,
  quality,
  maxWidthOrHeight,
  onSelectFormat,
}) => {
  const { t } = useTranslation();
  const [results, setResults] = useState<BenchmarkResult[]>([]);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!open || !file) {
      setResults([]);
      return;
    }

    let cancelled = false;
    setRunning(true);

    const runBenchmark = async () => {
      try {
        const source = isHeicFile(file) ? await decodeHeic(file) : file;
        const origSize = file.size || source.size;

        const entries = await Promise.all(
          BENCHMARK_FORMATS.map(async ({ format, label }) => {
            const start = performance.now();
            try {
              const out = await imageCompression(source, {
                maxSizeMB: 10,
                maxWidthOrHeight,
                initialQuality: quality,
                fileType: format,
                useWebWorker: true,
              });
              const durationMs = Math.round(performance.now() - start);
              const savingsPercent =
                origSize > 0
                  ? Math.round(((origSize - out.size) / origSize) * 100)
                  : 0;
              return {
                format,
                label,
                size: out.size,
                durationMs,
                savingsPercent,
                supported: true,
              };
            } catch {
              return {
                format,
                label,
                size: origSize,
                durationMs: 0,
                savingsPercent: 0,
                supported: false,
              };
            }
          })
        );

        if (!cancelled) {
          setResults(entries.sort((a, b) => a.size - b.size));
        }
      } finally {
        if (!cancelled) setRunning(false);
      }
    };

    runBenchmark();
    return () => {
      cancelled = true;
    };
  }, [open, file, quality, maxWidthOrHeight]);

  const winnerFormat = results.find((r) => r.supported)?.format;
  const maxResultSize = Math.max(...results.map((r) => r.size), 1);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Gauge size={18} aria-hidden="true" />
            {t("benchmark.title")}
          </DialogTitle>
          <DialogDescription>
            {file
              ? t("benchmark.subtitle", {
                  name: file.name,
                  size: formatBytes(file.size),
                })
              : ""}
          </DialogDescription>
        </DialogHeader>

        {running ? (
          <div className="py-10 flex flex-col items-center gap-3 text-sm text-muted-foreground">
            <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span>{t("benchmark.running")}</span>
          </div>
        ) : (
          <div className="space-y-3 py-2">
            {results.map((r) => {
              const isWinner = r.format === winnerFormat;
              const barWidth = Math.max(
                8,
                Math.round((r.size / maxResultSize) * 100)
              );

              return (
                <div
                  key={r.format}
                  className={`p-3 rounded-lg border space-y-2 ${
                    isWinner
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{r.label}</span>
                      {isWinner && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-primary text-primary-foreground">
                          <Trophy size={11} aria-hidden="true" />
                          {t("benchmark.smallest")}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs tabular-nums">
                      <span className="font-medium">{formatBytes(r.size)}</span>
                      <span
                        className={
                          r.savingsPercent > 0
                            ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                            : "text-muted-foreground"
                        }
                      >
                        {r.savingsPercent >= 0
                          ? `-${r.savingsPercent}%`
                          : `+${Math.abs(r.savingsPercent)}%`}
                      </span>
                      <span className="text-muted-foreground">
                        {r.durationMs}ms
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant={isWinner ? "default" : "outline"}
                        className="h-7 text-xs"
                        onClick={() => {
                          onSelectFormat(r.format);
                          onOpenChange(false);
                        }}
                      >
                        <Check size={12} className="mr-1" aria-hidden="true" />
                        {t("benchmark.useFormat")}
                      </Button>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isWinner ? "bg-primary" : "bg-muted-foreground/50"
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default FormatBenchmarkModal;
