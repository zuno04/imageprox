import type { WatermarkSettings } from "@/types";

export const DEFAULT_WATERMARK: WatermarkSettings = {
  enabled: false,
  mode: "text",
  text: "ImageProx",
  tiled: false,
  color: "#ffffff",
  position: "bottom-right",
  opacity: 0.7,
  fontSize: 5,
};

const FONT_STACK =
  "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image for watermarking"));
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Unexpected result while reading image"));
    };
    reader.readAsDataURL(blob);
  });

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not decode image for watermarking"));
    image.src = src;
  });

const outputType = (inputType: string): string => {
  if (inputType === "image/png") return "image/png";
  if (inputType === "image/webp") return "image/webp";
  if (inputType === "image/avif") return "image/avif";
  return "image/jpeg";
};

async function encodeCanvas(canvas: HTMLCanvasElement, mime: string): Promise<Blob> {
  const attempt = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mime, 0.92);
  });
  if (attempt && (mime !== "image/avif" || attempt.type === "image/avif")) {
    return attempt;
  }
  const fallback = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mime === "image/avif" ? "image/webp" : "image/jpeg", 0.92);
  });
  if (!fallback) throw new Error("Failed to encode watermarked image");
  return fallback;
}

/**
 * Draws a text or logo watermark (single or diagonal tiled) onto an
 * already-compressed image. Returns the original blob when disabled.
 */
export async function applyWatermark(
  blob: Blob,
  settings: WatermarkSettings
): Promise<Blob> {
  if (!settings.enabled) return blob;
  const isImageMode = settings.mode === "image" && Boolean(settings.imageDataUrl);
  if (!isImageMode && !settings.text.trim()) return blob;

  const image = await loadImage(await blobToDataUrl(blob));
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.drawImage(image, 0, 0);
  ctx.globalAlpha = Math.min(1, Math.max(0.05, settings.opacity || 0.7));

  const padding = Math.round(canvas.width * 0.03);

  if (isImageMode && settings.imageDataUrl) {
    const logo = await loadImage(settings.imageDataUrl);
    const targetWidth = Math.max(
      24,
      Math.round(((settings.fontSize || 12) / 100) * canvas.width * 2)
    );
    const ratio = logo.naturalHeight / (logo.naturalWidth || 1);
    const targetHeight = Math.round(targetWidth * ratio);

    if (settings.tiled) {
      const stepX = Math.max(targetWidth * 1.8, 120);
      const stepY = Math.max(targetHeight * 2.2, 120);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((-25 * Math.PI) / 180);
      for (let y = -canvas.height; y < canvas.height; y += stepY) {
        for (let x = -canvas.width; x < canvas.width; x += stepX) {
          ctx.drawImage(logo, x, y, targetWidth, targetHeight);
        }
      }
      ctx.restore();
    } else {
      let x = padding;
      let y = canvas.height - padding - targetHeight;
      switch (settings.position) {
        case "top-left":
          y = padding;
          break;
        case "top-right":
          x = canvas.width - padding - targetWidth;
          y = padding;
          break;
        case "center":
          x = (canvas.width - targetWidth) / 2;
          y = (canvas.height - targetHeight) / 2;
          break;
        case "bottom-left":
          break;
        case "bottom-right":
        default:
          x = canvas.width - padding - targetWidth;
          break;
      }
      ctx.drawImage(logo, x, y, targetWidth, targetHeight);
    }
  } else {
    const fontSize = Math.max(
      12,
      Math.round(((settings.fontSize || 5) / 100) * canvas.width)
    );
    ctx.font = `600 ${fontSize}px ${FONT_STACK}`;
    ctx.fillStyle = settings.color || "#ffffff";
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = Math.round(fontSize * 0.35);

    const textWidth = ctx.measureText(settings.text).width;

    if (settings.tiled) {
      const stepX = Math.max(textWidth + fontSize * 2, 160);
      const stepY = Math.max(fontSize * 4, 120);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((-25 * Math.PI) / 180);
      for (let y = -canvas.height; y < canvas.height; y += stepY) {
        for (let x = -canvas.width; x < canvas.width; x += stepX) {
          ctx.fillText(settings.text, x, y);
        }
      }
      ctx.restore();
    } else {
      let x = padding;
      let y = canvas.height - padding;

      switch (settings.position) {
        case "top-left":
          y = padding + fontSize;
          break;
        case "top-right":
          x = canvas.width - padding - textWidth;
          y = padding + fontSize;
          break;
        case "center":
          x = (canvas.width - textWidth) / 2;
          y = (canvas.height + fontSize) / 2;
          break;
        case "bottom-left":
          y = canvas.height - padding;
          break;
        case "bottom-right":
        default:
          x = canvas.width - padding - textWidth;
          y = canvas.height - padding;
          break;
      }

      ctx.fillText(settings.text, x, y);
    }
  }

  return encodeCanvas(canvas, outputType(blob.type));
}
