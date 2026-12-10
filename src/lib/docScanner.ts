/**
 * Client-side document scanner & auto-crop engine:
 * - Detects document content bounds via luminance/edge variance and auto-crops margins
 * - Applies adaptive contrast & paper whitening ("Magic Clean") for crisp scans
 */

export type ScanStyle = "original" | "magic" | "bw";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image"));
    img.src = src;
  });
}

/**
 * Finds the tight bounding box of the main document / foreground region by
 * comparing edge energy & luminance against the outer border samples.
 */
function detectDocumentBounds(
  canvas: HTMLCanvasElement
): { x: number; y: number; w: number; h: number } {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { x: 0, y: 0, w: canvas.width, h: canvas.height };

  // Downsample for fast boundary analysis
  const sampleW = 160;
  const sampleH = Math.max(1, Math.round((canvas.height / canvas.width) * sampleW));
  const tmp = document.createElement("canvas");
  tmp.width = sampleW;
  tmp.height = sampleH;
  const tctx = tmp.getContext("2d");
  if (!tctx) return { x: 0, y: 0, w: canvas.width, h: canvas.height };

  tctx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const { data } = tctx.getImageData(0, 0, sampleW, sampleH);

  // Sample 4 corners as background reference
  const cornerIdx = [
    0,
    (sampleW - 1) * 4,
    (sampleH - 1) * sampleW * 4,
    ((sampleH - 1) * sampleW + (sampleW - 1)) * 4,
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const idx of cornerIdx) {
    bgR += data[idx];
    bgG += data[idx + 1];
    bgB += data[idx + 2];
  }
  bgR /= 4;
  bgG /= 4;
  bgB /= 4;

  let minX = sampleW;
  let minY = sampleH;
  let maxX = 0;
  let maxY = 0;
  let hits = 0;

  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = (y * sampleW + x) * 4;
      const rightIdx = idx + 4;
      const downIdx = idx + sampleW * 4;

      const bgDiff =
        Math.abs(data[idx] - bgR) +
        Math.abs(data[idx + 1] - bgG) +
        Math.abs(data[idx + 2] - bgB);
      const edge =
        Math.abs(data[idx] - data[rightIdx]) +
        Math.abs(data[idx] - data[downIdx]);

      if (bgDiff > 55 || edge > 45) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        hits++;
      }
    }
  }

  // Only crop if we found a meaningful inner region (at least 15% of frame, and smaller than 94%)
  const areaRatio = hits / (sampleW * sampleH);
  if (hits === 0 || areaRatio < 0.05 || maxX <= minX || maxY <= minY) {
    return { x: 0, y: 0, w: canvas.width, h: canvas.height };
  }

  const boxW = (maxX - minX) / sampleW;
  const boxH = (maxY - minY) / sampleH;
  if (boxW < 0.25 || boxH < 0.25 || (boxW > 0.94 && boxH > 0.94)) {
    return { x: 0, y: 0, w: canvas.width, h: canvas.height };
  }

  const pad = 0.02;
  const sx = Math.max(0, Math.floor((minX / sampleW - pad) * canvas.width));
  const sy = Math.max(0, Math.floor((minY / sampleH - pad) * canvas.height));
  const ex = Math.min(canvas.width, Math.ceil((maxX / sampleW + pad) * canvas.width));
  const ey = Math.min(canvas.height, Math.ceil((maxY / sampleH + pad) * canvas.height));

  return { x: sx, y: sy, w: Math.max(1, ex - sx), h: Math.max(1, ey - sy) };
}

function applyDocumentFilter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  style: ScanStyle
) {
  if (style === "original") return;
  const imageData = ctx.getImageData(0, 0, w, h);
  const d = imageData.data;

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (style === "bw") {
      // Crisp high-contrast B&W document threshold
      const v = lum > 142 ? 255 : lum < 75 ? 0 : Math.round(((lum - 75) / 67) * 255);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    } else {
      // Magic Color: whiten bright paper, deepen ink contrast
      const boost = (v: number) => {
        if (v > 185) return Math.min(255, Math.round(v + (255 - v) * 0.65));
        if (v < 90) return Math.max(0, Math.round(v * 0.78));
        return Math.min(255, Math.max(0, Math.round((v - 128) * 1.25 + 128)));
      };
      d[i] = boost(d[i]);
      d[i + 1] = boost(d[i + 1]);
      d[i + 2] = boost(d[i + 2]);
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

export async function processDocumentScan(
  source: string | HTMLCanvasElement,
  options: { autoCrop?: boolean; style?: ScanStyle } = {}
): Promise<Blob> {
  const { autoCrop = true, style = "magic" } = options;

  let srcCanvas: HTMLCanvasElement;
  if (typeof source === "string") {
    const img = await loadImage(source);
    srcCanvas = document.createElement("canvas");
    srcCanvas.width = img.naturalWidth || img.width;
    srcCanvas.height = img.naturalHeight || img.height;
    const sctx = srcCanvas.getContext("2d");
    if (!sctx) throw new Error("Canvas context unavailable");
    sctx.drawImage(img, 0, 0);
  } else {
    srcCanvas = source;
  }

  const bounds = autoCrop
    ? detectDocumentBounds(srcCanvas)
    : { x: 0, y: 0, w: srcCanvas.width, h: srcCanvas.height };

  const outCanvas = document.createElement("canvas");
  outCanvas.width = bounds.w;
  outCanvas.height = bounds.h;
  const octx = outCanvas.getContext("2d");
  if (!octx) throw new Error("Canvas context unavailable");

  octx.drawImage(
    srcCanvas,
    bounds.x,
    bounds.y,
    bounds.w,
    bounds.h,
    0,
    0,
    bounds.w,
    bounds.h
  );
  applyDocumentFilter(octx, bounds.w, bounds.h, style);

  const blob = await new Promise<Blob | null>((resolve) =>
    outCanvas.toBlob(resolve, "image/png")
  );
  if (!blob) throw new Error("Failed to encode scanned document");
  return blob;
}
