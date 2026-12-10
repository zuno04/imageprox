/**
 * Client-side document scanner & auto-crop engine:
 * - Uses row/column projection profiles (luminance + Sobel edge density) so
 *   single noisy pixels never defeat cropping.
 * - Supports "Magic Color" (paper whitening + ink boost), "B&W", and "Original".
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
 * Computes a tight document bounding box using row/column projection profiles
 * comparing foreground brightness & edge energy against the outer border.
 */
export function detectDocumentBounds(
  canvas: HTMLCanvasElement
): { x: number; y: number; w: number; h: number } {
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width < 16 || canvas.height < 16) {
    return { x: 0, y: 0, w: canvas.width, h: canvas.height };
  }

  const sampleW = 160;
  const sampleH = Math.max(
    16,
    Math.round((canvas.height / canvas.width) * sampleW)
  );
  const tmp = document.createElement("canvas");
  tmp.width = sampleW;
  tmp.height = sampleH;
  const tctx = tmp.getContext("2d");
  if (!tctx) return { x: 0, y: 0, w: canvas.width, h: canvas.height };

  tctx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const { data } = tctx.getImageData(0, 0, sampleW, sampleH);

  // Estimate background color from outer 2px border median/average
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgCount = 0;
  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      if (x < 2 || x >= sampleW - 2 || y < 2 || y >= sampleH - 2) {
        const idx = (y * sampleW + x) * 4;
        bgR += data[idx];
        bgG += data[idx + 1];
        bgB += data[idx + 2];
        bgCount++;
      }
    }
  }
  bgR /= bgCount || 1;
  bgG /= bgCount || 1;
  bgB /= bgCount || 1;
  const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

  const rowScore = new Float32Array(sampleH);
  const colScore = new Float32Array(sampleW);

  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = (y * sampleW + x) * 4;
      const rightIdx = idx + 4;
      const downIdx = idx + sampleW * 4;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      const colorDiff =
        Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
      const edge =
        Math.abs(r - data[rightIdx]) +
        Math.abs(g - data[rightIdx + 1]) +
        Math.abs(b - data[rightIdx + 2]) +
        Math.abs(r - data[downIdx]) +
        Math.abs(g - data[downIdx + 1]) +
        Math.abs(b - data[downIdx + 2]);

      // Document pixel: brighter than dark desk OR distinct color/edge from background
      const isPaper =
        colorDiff > 45 || edge > 55 || (bgLum < 150 && lum - bgLum > 28);
      if (isPaper) {
        rowScore[y] += 1;
        colScore[x] += 1;
      }
    }
  }

  // A row/col belongs to the document if at least 15% of its pixels match
  const minRowHits = sampleW * 0.15;
  const minColHits = sampleH * 0.15;

  let top = 0;
  while (top < sampleH - 1 && rowScore[top] < minRowHits) top++;
  let bottom = sampleH - 1;
  while (bottom > top && rowScore[bottom] < minRowHits) bottom--;

  let left = 0;
  while (left < sampleW - 1 && colScore[left] < minColHits) left++;
  let right = sampleW - 1;
  while (right > left && colScore[right] < minColHits) right--;

  const boxW = (right - left + 1) / sampleW;
  const boxH = (bottom - top + 1) / sampleH;

  // Guard against degenerate tiny crops
  if (boxW < 0.2 || boxH < 0.2) {
    return { x: 0, y: 0, w: canvas.width, h: canvas.height };
  }

  // If the entire frame passed (e.g. bright desk), trim 4% outer scanner guide margin
  if (boxW > 0.96 && boxH > 0.96) {
    const mx = Math.round(canvas.width * 0.04);
    const my = Math.round(canvas.height * 0.04);
    return {
      x: mx,
      y: my,
      w: Math.max(1, canvas.width - mx * 2),
      h: Math.max(1, canvas.height - my * 2),
    };
  }

  const pad = 0.015;
  const sx = Math.max(0, Math.floor((left / sampleW - pad) * canvas.width));
  const sy = Math.max(0, Math.floor((top / sampleH - pad) * canvas.height));
  const ex = Math.min(
    canvas.width,
    Math.ceil(((right + 1) / sampleW + pad) * canvas.width)
  );
  const ey = Math.min(
    canvas.height,
    Math.ceil(((bottom + 1) / sampleH + pad) * canvas.height)
  );

  return {
    x: sx,
    y: sy,
    w: Math.max(1, ex - sx),
    h: Math.max(1, ey - sy),
  };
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
      const v =
        lum > 142 ? 255 : lum < 75 ? 0 : Math.round(((lum - 75) / 67) * 255);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    } else {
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
