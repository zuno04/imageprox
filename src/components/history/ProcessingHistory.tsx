import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { History, Trash2, RotateCcw, FileImage } from "lucide-react";
import type { HistoryEntry, ProcessingOptions } from "@/types";
import { getHistoryEntries, clearHistory, formatTimestamp } from "@/lib/storage";
import { formatBytes } from "@/hooks/useStats";
import { cn } from "@/lib/utils";

interface ProcessingHistoryProps {
  onRestoreSettings?: (options: ProcessingOptions) => void;
  onRestoreSession?: (entry: HistoryEntry) => void;
  onCleared?: () => void;
  refreshKey?: number;
  className?: string;
}

const ProcessingHistory: React.FC<ProcessingHistoryProps> = ({
  onRestoreSettings,
  onRestoreSession,
  onCleared,
  refreshKey = 0,
  className,
}) => {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadHistory = async () => {
    setIsLoading(true);
    const historyEntries = await getHistoryEntries();
    setEntries(historyEntries);
    setIsLoading(false);
  };

  useEffect(() => {
    loadHistory();
  }, [refreshKey]);

  const handleClearHistory = async () => {
    await clearHistory();
    setEntries([]);
    onCleared?.();
  };

  if (isLoading) {
    return (
      <div className={cn("flex items-center justify-center p-8", className)}>
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className={cn("text-center p-6", className)}>
        <History
          size={40}
          className="mx-auto text-muted-foreground/50 mb-3"
          aria-hidden="true"
        />
        <p className="text-sm text-muted-foreground">{t("history.noHistory")}</p>
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <History size={16} aria-hidden="true" />
          {t("history.title")}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleClearHistory}
          className="text-destructive hover:text-destructive min-h-9 text-xs"
        >
          <Trash2 size={14} className="mr-1.5" aria-hidden="true" />
          {t("history.clearHistory")}
        </Button>
      </div>

      <div className="space-y-2 max-h-80 overflow-y-auto">
        {entries.map((entry) => {
          const canReopen = Boolean(
            onRestoreSession &&
              ((entry.originalFiles && entry.originalFiles.length > 0) ||
                (entry.convertedImages && entry.convertedImages.length > 0))
          );

          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => {
                if (canReopen) {
                  onRestoreSession?.(entry);
                } else {
                  onRestoreSettings?.(entry.options);
                }
              }}
              className="w-full text-left flex items-center justify-between gap-3 p-3 bg-muted/40 hover:bg-muted/80 rounded-lg border border-transparent hover:border-primary/30 transition-colors min-h-12"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-muted rounded-full shrink-0">
                  <FileImage
                    size={16}
                    className="text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">
                      {entry.filesCount} file{entry.filesCount > 1 ? "s" : ""}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatTimestamp(entry.timestamp)}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums truncate">
                    Saved {formatBytes(entry.stats.sizeSaved)} (
                    {entry.stats.compressionRatio.toFixed(1)}%)
                  </div>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 text-xs font-medium text-primary shrink-0">
                <RotateCcw size={14} aria-hidden="true" />
                {canReopen ? t("history.reopen") : t("history.restore")}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default ProcessingHistory;
