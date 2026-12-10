import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Palette, Pipette } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { extractColorPalette, type PaletteColor } from "@/lib/colorPalette";

interface EyeDropperWindow extends Window {
  EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
}

interface ColorPaletteBarProps {
  source: string | Blob | null;
}

const ColorPaletteBar: React.FC<ColorPaletteBarProps> = ({ source }) => {
  const { t } = useTranslation();
  const [colors, setColors] = useState<PaletteColor[]>([]);

  useEffect(() => {
    if (!source) {
      setColors([]);
      return;
    }
    let cancelled = false;
    extractColorPalette(source, 5)
      .then((res) => {
        if (!cancelled) setColors(res);
      })
      .catch(() => {
        if (!cancelled) setColors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  if (colors.length === 0) return null;

  const copyHex = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      toast.success(`${hex} ${t("toast.copySuccess")}`);
    } catch {
      toast.error(t("toast.copyError"));
    }
  };

  const copyCssVars = async () => {
    const css = colors
      .map((c, i) => `  --palette-${i + 1}: ${c.hex};`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(`:root {\n${css}\n}`);
      toast.success(t("toast.copySuccess"));
    } catch {
      toast.error(t("toast.copyError"));
    }
  };

  const supportsEyeDropper =
    typeof window !== "undefined" &&
    typeof (window as EyeDropperWindow).EyeDropper === "function";

  const pickWithEyeDropper = async () => {
    const EyeDropperCtor = (window as EyeDropperWindow).EyeDropper;
    if (!EyeDropperCtor) return;
    try {
      const { sRGBHex } = await new EyeDropperCtor().open();
      await navigator.clipboard.writeText(sRGBHex);
      toast.success(`${sRGBHex} ${t("toast.copySuccess")}`);
    } catch {
      // Cancelled by user
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border bg-muted/30">
      <div className="flex items-center gap-2">
        <Palette size={14} className="text-muted-foreground" aria-hidden="true" />
        <span className="text-xs font-medium text-muted-foreground">
          {t("palette.title")}
        </span>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        {colors.map((c) => (
          <button
            key={c.hex}
            type="button"
            onClick={() => copyHex(c.hex)}
            title={`${c.hex} (${c.percentage}%)`}
            aria-label={t("palette.copyHex", { hex: c.hex })}
            className="group inline-flex items-center gap-1.5 px-2 py-1 rounded-md border bg-background hover:bg-muted text-xs font-mono transition-colors"
          >
            <span
              className="w-3.5 h-3.5 rounded-sm border border-black/15 dark:border-white/20 shrink-0"
              style={{
                backgroundColor: c.hex,
                forcedColorAdjust: "none",
              }}
              aria-hidden="true"
            />
            <span>{c.hex}</span>
          </button>
        ))}
        {supportsEyeDropper && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs px-2"
            onClick={pickWithEyeDropper}
            aria-label="EyeDropper"
          >
            <Pipette size={12} className="mr-1" aria-hidden="true" />
            Pick
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 text-xs px-2"
          onClick={copyCssVars}
        >
          <Copy size={12} className="mr-1" aria-hidden="true" />
          CSS
        </Button>
      </div>
    </div>
  );
};

export default ColorPaletteBar;
