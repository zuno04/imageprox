/**
 * Client-side intelligent document & object scanner:
 * - Estimates surrounding surface/table color & variance from outer border ring.
 * - Uses 3x3 Sobel edge gradients + adaptive foreground contrast to separate
 *   cards, receipts, and documents from their background surface.
 * - Supports both automatic bounding detection and manual user crop bounds.
 */

export type ScanStyle = "original" | "magic" | "bw";

export interface DocBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PercentCropBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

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
 * Intelligent object/document bounding-box detector.
 * Separates an ID card / document / photo from the table or surface behind it
 * using outer-ring surface statistics + 3x3 Sobel edge gradients.
 */
export function detectDocumentBounds(canvas: HTMLCanvasElement): DocBounds {
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width < 16 || canvas.height < 16) {
    return { x: 0, y: 0, w: canvas.width, h: canvas.height };
  }

  const sampleW = 240;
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

  // Precompute luminance buffer
  const lumBuf = new Float32Array(sampleW * sampleH);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lumBuf[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  // 1. Estimate surrounding surface (table/desk) from outer 4% border ring
  const ringX = Math.max(2, Math.round(sampleW * 0.04));
  const ringY = Math.max(2, Math.round(sampleH * 0.04));
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgLum = 0;
  let bgCount = 0;

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      if (
        x < ringX ||
        x >= sampleW - ringX ||
        y < ringY ||
        y >= sampleH - ringY
      ) {
        const idx = (y * sampleW + x) * 4;
        bgR += data[idx];
        bgG += data[idx + 1];
        bgB += data[idx + 2];
        bgLum += lumBuf[y * sampleW + x];
        bgCount++;
      }
    }
  }
  bgR /= bgCount || 1;
  bgG /= bgCount || 1;
  bgB /= bgCount || 1;
  bgLum /= bgCount || 1;

  // Measure surface variance (MAD) so we adapt to uniform vs textured tables
  let lumMad = 0;
  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      if (
        x < ringX ||
        x >= sampleW - ringX ||
        y < ringY ||
        y >= sampleH - ringY
      ) {
        lumMad += Math.abs(lumBuf[y * sampleW + x] - bgLum);
      }
    }
  }
  lumMad /= bgCount || 1;

  const colorThresh = Math.max(24, lumMad * 3.2);
  const lumThresh = Math.max(16, lumMad * 2.4);

  const rowFg = new Float32Array(sampleH);
  const colFg = new Float32Array(sampleW);
  const rowEdge = new Float32Array(sampleH);
  const colEdge = new Float32Array(sampleW);

  // 2. Compute foreground-vs-surface mask + 3x3 Sobel directional edges
  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const p = y * sampleW + x;
      const idx = p * 4;

      const tl = lumBuf[p - sampleW - 1];
      const tc = lumBuf[p - sampleW];
      const tr = lumBuf[p - sampleW + 1];
      const ml = lumBuf[p - 1];
      const mr = lumBuf[p + 1];
      const bl = lumBuf[p + sampleW - 1];
      const bc = lumBuf[p + sampleW];
      const br = lumBuf[p + sampleW + 1];

      const gx = Math.abs(-tl + tr - 2 * ml + 2 * mr - bl + br);
      const gy = Math.abs(-tl - 2 * tc - tr + bl + 2 * bc + br);
      const grad = gx + gy;

      const colorDiff =
        Math.abs(data[idx] - bgR) +
        Math.abs(data[idx + 1] - bgG) +
        Math.abs(data[idx + 2] - bgB);
      const lumDiff = Math.abs(lumBuf[p] - bgLum);

      const isObject =
        colorDiff > colorThresh || lumDiff > lumThresh || grad > 75;

      if (isObject) {
        rowFg[y] += 1;
        colFg[x] += 1;
      }
      if (gy > 48) rowEdge[y] += 1;
      if (gx > 48) colEdge[x] += 1;
    }
  }

  const minRowHits = sampleW * 0.14;
  const minColHits = sampleH * 0.14;
  const minRowEdge = sampleW * 0.2;
  const minColEdge = sampleH * 0.2;

  const isRowDoc = (y: number) =>
    rowFg[y] >= minRowHits || rowEdge[y] >= minRowEdge;
  const isColDoc = (x: number) =>
    colFg[x] >= minColHits || colEdge[x] >= minColEdge;

  let top = 0;
  while (top < sampleH - 1 && !isRowDoc(top)) top++;
  let bottom = sampleH - 1;
  while (bottom > top && !isRowDoc(bottom)) bottom--;

  let left = 0;
  while (left < sampleW - 1 && !isColDoc(left)) left++;
  let right = sampleW - 1;
  while (right > left && !isColDoc(right)) right--;

  // 3. Snap outer boundaries to strong Sobel card/document edges if border noise bled out
  const snapRangeY = Math.round(sampleH * 0.25);
  const snapRangeX = Math.round(sampleW * 0.25);

  if (top <= 2) {
    let bestY = top;
    let bestE = minRowEdge;
    for (let y = 2; y < snapRangeY; y++) {
      if (rowEdge[y] > bestE) {
        bestE = rowEdge[y];
        bestY = y;
      }
    }
    if (bestY > 2) top = bestY;
  }
  if (bottom >= sampleH - 3) {
    let bestY = bottom;
    let bestE = minRowEdge;
    for (let y = sampleH - 3; y > sampleH - snapRangeY; y--) {
      if (rowEdge[y] > bestE) {
        bestE = rowEdge[y];
        bestY = y;
      }
    }
    if (bestY < sampleH - 3) bottom = bestY;
  }
  if (left <= 2) {
    let bestX = left;
    let bestE = minColEdge;
    for (let x = 2; x < snapRangeX; x++) {
      if (colEdge[x] > bestE) {
        bestE = colEdge[x];
        bestX = x;
      }
    }
    if (bestX > 2) left = bestX;
  }
  if (right >= sampleW - 3) {
    let bestX = right;
    let bestE = minColEdge;
    for (let x = sampleW - 3; x > sampleW - snapRangeX; x--) {
      if (colEdge[x] > bestE) {
        bestE = colEdge[x];
        bestX = x;
      }
    }
    if (bestX < sampleW - 3) right = bestX;
  }

  const boxW = (right - left + 1) / sampleW;
  const boxH = (bottom - top + 1) / sampleH;

  if (boxW < 0.18 || boxH < 0.18) {
    return { x: 0, y: 0, w: canvas.width, h: canvas.height };
  }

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

  // Slight 0.6% outer breathing room so rounded corners aren't clipped
  const pad = 0.006;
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

export function detectDocumentPercentBounds(
  canvas: HTMLCanvasElement
): PercentCropBounds {
  if (canvas.width <= 0 || canvas.height <= 0) {
    return { x: 4, y: 4, width: 92, height: 92 };
  }
  const b = detectDocumentBounds(canvas);
  return {
    x: Math.round((b.x / canvas.width) * 1000) / 10,
    y: Math.round((b.y / canvas.height) * 1000) / 10,
    width: Math.max(10, Math.round((b.w / canvas.width) * 1000) / 10),
    height: Math.max(10, Math.round((b.h / canvas.height) * 1000) / 10),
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
  options: {
    autoCrop?: boolean;
    style?: ScanStyle;
    manualPercentBounds?: PercentCropBounds;
  } = {}
): Promise<Blob> {
  const { autoCrop = true, style = "magic", manualPercentBounds } = options;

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

  let bounds: DocBounds;
  if (manualPercentBounds) {
    const x = Math.max(
      0,
      Math.round((manualPercentBounds.x / 100) * srcCanvas.width)
    );
    const y = Math.max(
      0,
      Math.round((manualPercentBounds.y / 100) * srcCanvas.height)
    );
    const w = Math.max(
      1,
      Math.min(
        srcCanvas.width - x,
        Math.round((manualPercentBounds.width / 100) * srcCanvas.width)
      )
    );
    const h = Math.max(
      1,
      Math.min(
        srcCanvas.height - y,
        Math.round((manualPercentBounds.height / 100) * srcCanvas.height)
      )
    );
    bounds = { x, y, w, h };
  } else if (autoCrop) {
    bounds = detectDocumentBounds(srcCanvas);
  } else {
    bounds = { x: 0, y: 0, w: srcCanvas.width, h: srcCanvas.height };
  }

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
