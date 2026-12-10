/**
 * Computes a per-pixel perceptual difference heatmap and Visual Fidelity score
 * between an original and compressed image entirely on canvas.
 */

export interface VisualDiffResult {
  heatmapDataUrl: string;
  fidelityPercent: number;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image for diff"));
    img.src = src;
  });
}

export async function computeVisualDiff(
  beforeSrc: string,
  afterSrc: string
): Promise<VisualDiffResult> {
  const [beforeImg, afterImg] = await Promise.all([
    loadImg(beforeSrc),
    loadImg(afterSrc),
  ]);

  const maxDim = 512;
  const scale = Math.min(
    maxDim / (beforeImg.naturalWidth || 1),
    maxDim / (beforeImg.naturalHeight || 1),
    1
  );
  const w = Math.max(1, Math.round((beforeImg.naturalWidth || 256) * scale));
  const h = Math.max(1, Math.round((beforeImg.naturalHeight || 256) * scale));

  const c1 = document.createElement("canvas");
  const c2 = document.createElement("canvas");
  c1.width = c2.width = w;
  c1.height = c2.height = h;

  const ctx1 = c1.getContext("2d");
  const ctx2 = c2.getContext("2d");
  if (!ctx1 || !ctx2) throw new Error("Canvas context unavailable");

  ctx1.drawImage(beforeImg, 0, 0, w, h);
  ctx2.drawImage(afterImg, 0, 0, w, h);

  const d1 = ctx1.getImageData(0, 0, w, h).data;
  const d2 = ctx2.getImageData(0, 0, w, h).data;
  const out = ctx1.createImageData(w, h);
  const od = out.data;

  let sumSqDiff = 0;
  const totalChannels = w * h * 3;

  for (let i = 0; i < d1.length; i += 4) {
    const dr = d1[i] - d2[i];
    const dg = d1[i + 1] - d2[i + 1];
    const db = d1[i + 2] - d2[i + 2];
    sumSqDiff += dr * dr + dg * dg + db * db;

    const mag = Math.min(255, Math.round(((Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3) * 6));
    // Heatmap: dark slate where identical, neon magenta/amber where pixels differ
    od[i] = Math.min(255, 24 + mag * 1.4);
    od[i + 1] = Math.min(255, 24 + Math.max(0, mag - 120));
    od[i + 2] = Math.min(255, 40 + Math.round(mag * 0.9));
    od[i + 3] = 255;
  }

  ctx1.putImageData(out, 0, 0);

  const rmse = Math.sqrt(sumSqDiff / totalChannels);
  const fidelityPercent = Math.max(
    0,
    Math.min(100, Number((100 - (rmse / 255) * 100).toFixed(1)))
  );

  return {
    heatmapDataUrl: c1.toDataURL("image/png"),
    fidelityPercent,
  };
}
