import { useTranslation } from "react-i18next";
import { ShieldCheck, Command, Keyboard, Sparkles, Heart } from "lucide-react";
import { ThemeToggle } from "../ui/ThemeToggle";
import LanguageSwitcher from "../LanguageSwitcher";
import { InstallButton } from "../pwa/InstallButton";
import { Button } from "../ui/button";
import { formatBytes } from "@/hooks/useStats";

interface HeaderProps {
  onOpenCommandPalette?: () => void;
  onOpenShortcuts?: () => void;
  lifetimeBytesSaved?: number;
  lifetimeFilesProcessed?: number;
}

export function Header({
  onOpenCommandPalette,
  onOpenShortcuts,
  lifetimeBytesSaved = 0,
  lifetimeFilesProcessed = 0,
}: HeaderProps) {
  const { t } = useTranslation();

  return (
    <header className="sticky top-0 z-40 w-full py-2.5 px-3 sm:px-6 border-b border-border/80 bg-background/85 backdrop-blur-md transition-colors duration-150">
      <div className="container mx-auto max-w-7xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/icons/icon-192.png"
            alt=""
            aria-hidden="true"
            className="w-8 h-8 rounded-lg shadow-sm ring-1 ring-border shrink-0 transition-transform duration-300 hover:scale-105 hover:rotate-3"
          />
          <span className="text-lg sm:text-xl font-bold tracking-tight text-foreground truncate">
            {t("header.title")}
          </span>
          <span className="hidden md:inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
            <ShieldCheck size={13} aria-hidden="true" />
            {t("header.privacyBadge")}
          </span>
          {lifetimeFilesProcessed > 0 && (
            <span className="hidden lg:inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 tabular-nums">
              <Sparkles size={12} aria-hidden="true" />
              {t("header.lifetimeSaved", {
                size: formatBytes(lifetimeBytesSaved),
                count: lifetimeFilesProcessed,
              })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenCommandPalette && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenCommandPalette}
              aria-label={t("command.title")}
              title={t("command.title")}
              className="h-9 px-2 sm:px-3 gap-1.5 text-xs"
            >
              <Command size={14} aria-hidden="true" />
              <span className="hidden sm:inline">{t("command.button")}</span>
              <kbd className="hidden md:inline px-1.5 py-0.5 text-[10px] font-mono bg-muted rounded border">
                ⌘K
              </kbd>
            </Button>
          )}
          {onOpenShortcuts && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onOpenShortcuts}
              aria-label={t("shortcuts.title")}
              title={t("shortcuts.title")}
              className="hidden sm:inline-flex h-9 w-9"
            >
              <Keyboard size={16} aria-hidden="true" />
            </Button>
          )}
          <InstallButton />
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-9 px-2.5 sm:px-3 gap-1.5 text-xs border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 donate-blink"
          >
            <a
              href="https://selar.com/showlove/zuno4?currency=XAF"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("donate.button")}
              title={t("donate.tooltip")}
            >
              <Heart size={14} className="fill-current donate-heart" aria-hidden="true" />
              <span>{t("donate.button")}</span>
            </a>
          </Button>
          <ThemeToggle />
          <LanguageSwitcher />
        </div>
      </div>
    </header>
  );
}
