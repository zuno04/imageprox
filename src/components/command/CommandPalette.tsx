import React, { useMemo, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Search,
  Upload,
  Zap,
  Download,
  PenLine,
  Sparkles,
  Keyboard,
  SunMoon,
  LayoutGrid,
} from "lucide-react";

export interface CommandItem {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: CommandItem[];
}

const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onOpenChange,
  commands,
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return commands.filter(
      (cmd) =>
        !cmd.disabled &&
        (!q ||
          cmd.label.toLowerCase().includes(q) ||
          cmd.category.toLowerCase().includes(q))
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const execute = (cmd: CommandItem | undefined) => {
    if (!cmd || cmd.disabled) return;
    onOpenChange(false);
    cmd.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length > 0 ? (prev + 1) % filtered.length : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length > 0
          ? (prev - 1 + filtered.length) % filtered.length
          : 0
      );
    } else if (e.key === "Enter" && filtered[activeIndex]) {
      e.preventDefault();
      execute(filtered[activeIndex]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg p-0 overflow-hidden gap-0">
        <DialogHeader className="sr-only">
          <DialogTitle>{t("command.title")}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center border-b px-3">
          <Search
            size={16}
            className="text-muted-foreground mr-2 shrink-0"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("command.placeholder")}
            aria-label={t("command.placeholder")}
            className="border-0 focus-visible:ring-0 shadow-none h-12 text-sm"
            autoFocus
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              {t("command.empty")}
            </p>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                onClick={() => execute(cmd)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-left transition-colors ${
                  idx === activeIndex
                    ? "bg-primary text-primary-foreground"
                    : "hover:bg-muted"
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {cmd.icon}
                  <span className="truncate">{cmd.label}</span>
                  <span
                    className={`text-xs ${
                      idx === activeIndex
                        ? "text-primary-foreground/80"
                        : "text-muted-foreground"
                    }`}
                  >
                    {cmd.category}
                  </span>
                </span>
                {cmd.shortcut && (
                  <kbd
                    className={`px-1.5 py-0.5 text-xs font-mono rounded border ${
                      idx === activeIndex
                        ? "border-primary-foreground/30 bg-primary-foreground/15"
                        : "bg-muted"
                    }`}
                  >
                    {cmd.shortcut}
                  </kbd>
                )}
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const CommandIcons = {
  Upload,
  Zap,
  Download,
  PenLine,
  Sparkles,
  Keyboard,
  SunMoon,
  LayoutGrid,
};

export default CommandPalette;
