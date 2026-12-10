/**
 * Extracts a 5-color dominant palette from any image locally using canvas
 * color quantization. Zero dependencies, 100% client-side.
 */

export interface PaletteColor {
  hex: string;
  rgb: [number, number, number];
  percentage: number;
}

function toHex(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");
}

export async function extractColorPalette(
  src: string | Blob,
  count = 5
): Promise<PaletteColor[]> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  const shouldRevoke = typeof src !== "string";

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not load image for palette"));
      el.src = url;
    });

    const canvas = document.createElement("canvas");
    const size = 64;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return [];

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const buckets = new Map<
      string,
      { r: number; g: number; b: number; count: number }
    >();
    let total = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue; // skip transparent pixels
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      // Quantize into 24-step buckets
      const qr = Math.round(r / 24) * 24;
      const qg = Math.round(g / 24) * 24;
      const qb = Math.round(b / 24) * 24;
      const key = `${qr},${qg},${qb}`;

      const bucket = buckets.get(key);
      if (bucket) {
        bucket.r += r;
        bucket.g += g;
        bucket.b += b;
        bucket.count += 1;
      } else {
        buckets.set(key, { r, g, b, count: 1 });
      }
      total += 1;
    }

    if (total === 0) return [];

    const sorted = Array.from(buckets.values()).sort(
      (a, b) => b.count - a.count
    );

    // Pick distinct colors (minimum Euclidean distance in RGB space)
    const picked: PaletteColor[] = [];
    for (const b of sorted) {
      const avgR = Math.round(b.r / b.count);
      const avgG = Math.round(b.g / b.count);
      const avgB = Math.round(b.b / b.count);

      const tooClose = picked.some((p) => {
        const dr = p.rgb[0] - avgR;
        const dg = p.rgb[1] - avgG;
        const db = p.rgb[2] - avgB;
        return Math.sqrt(dr * dr + dg * dg + db * db) < 48;
      });

      if (!tooClose) {
        picked.push({
          hex: `#${toHex(avgR)}${toHex(avgG)}${toHex(avgB)}`,
          rgb: [avgR, avgG, avgB],
          percentage: Math.round((b.count / total) * 100),
        });
      }
      if (picked.length >= count) break;
    }

    return picked;
  } finally {
    if (shouldRevoke) URL.revokeObjectURL(url);
  }
}
