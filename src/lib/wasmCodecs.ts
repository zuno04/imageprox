/**
 * Universal WebAssembly image codecs powered by @jsquash (Squoosh WASM):
 * - AVIF on every browser (including Safari)
 * - MozJPEG for smaller JPEGs
 * - OxiPNG for lossless PNG optimization
 * - WebP WASM encoder
 */

export type WasmTargetFormat =
  | "image/avif"
  | "image/webp"
  | "image/jpeg"
  | "image/png";

async function fileToResizedImageData(
  blob: Blob,
  maxWidthOrHeight: number
): Promise<ImageData> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = url;
    });

    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (maxWidthOrHeight > 0 && (w > maxWidthOrHeight || h > maxWidthOrHeight)) {
      const scale = Math.min(maxWidthOrHeight / w, maxWidthOrHeight / h);
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
    }

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function encodeWithWasmCodec(
  blob: Blob,
  format: WasmTargetFormat,
  options: { qualityPercent: number; maxWidthOrHeight: number }
): Promise<Blob> {
  const imageData = await fileToResizedImageData(
    blob,
    options.maxWidthOrHeight
  );
  const quality = Math.min(100, Math.max(1, Math.round(options.qualityPercent)));

  let encodedBuffer: ArrayBuffer;
  if (format === "image/avif") {
    const { encode } = await import("@jsquash/avif");
    encodedBuffer = await encode(imageData, { quality });
  } else if (format === "image/jpeg") {
    const { encode } = await import("@jsquash/jpeg");
    encodedBuffer = await encode(imageData, { quality });
  } else if (format === "image/webp") {
    const { encode } = await import("@jsquash/webp");
    encodedBuffer = await encode(imageData, { quality });
  } else {
    const { encode } = await import("@jsquash/png");
    encodedBuffer = await encode(imageData);
  }

  return new Blob([encodedBuffer], { type: format });
}
