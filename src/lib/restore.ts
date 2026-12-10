/**
 * 100% client-side, zero-dependency Canvas DSP image restoration:
 * - Edge-preserving bilateral denoise / JPEG de-blocking
 * - Gray-world white balance + percentile contrast stretch
 * - Crisp unsharp-mask deblurring
 * - Damaged / truncated file rescue via browser decode + clean re-encode
 */

export interface RestoreOptions {
  denoise?: boolean;
  autoColor?: boolean;
  deblur?: boolean;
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
 * Fast edge-preserving bilateral filter (radius 2) for JPEG de-blocking & noise reduction.
 */
function bilateralDenoise(imageData: ImageData): ImageData {
  const { width, height, data } = imageData;
  const out = new Uint8ClampedArray(data);
  const sigmaColor = 32;
  const twoSigmaColorSq = 2 * sigmaColor * sigmaColor;

  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const centerIdx = (y * width + x) * 4;
      const cr = data[centerIdx];
      const cg = data[centerIdx + 1];
      const cb = data[centerIdx + 2];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let wSum = 0;

      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nIdx = ((y + dy) * width + (x + dx)) * 4;
          const nr = data[nIdx];
          const ng = data[nIdx + 1];
          const nb = data[nIdx + 2];

          const colorDistSq =
            (nr - cr) * (nr - cr) +
            (ng - cg) * (ng - cg) +
            (nb - cb) * (nb - cb);
          const spatialWeight = dx === 0 && dy === 0 ? 1 : 1 / (1 + dx * dx + dy * dy);
          const w = spatialWeight * Math.exp(-colorDistSq / twoSigmaColorSq);

          sumR += nr * w;
          sumG += ng * w;
          sumB += nb * w;
          wSum += w;
        }
      }

      if (wSum > 0) {
        out[centerIdx] = Math.round(sumR / wSum);
        out[centerIdx + 1] = Math.round(sumG / wSum);
        out[centerIdx + 2] = Math.round(sumB / wSum);
      }
    }
  }

  return new ImageData(out, width, height);
}

/**
 * Gray-world white balance + 1%–99% percentile contrast stretch.
 */
function autoColorAndContrast(imageData: ImageData): ImageData {
  const { width, height, data } = imageData;
  const out = new Uint8ClampedArray(data);
  const histR = new Uint32Array(256);
  const histG = new Uint32Array(256);
  const histB = new Uint32Array(256);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 16) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    histR[r]++;
    histG[g]++;
    histB[b]++;
    sumR += r;
    sumG += g;
    sumB += b;
    count++;
  }

  if (count === 0) return imageData;

  const avgR = sumR / count;
  const avgG = sumG / count;
  const avgB = sumB / count;
  const avgGray = (avgR + avgG + avgB) / 3 || 1;
  // Blend 50% toward neutral white balance to preserve natural warmth
  const gainR = 1 + ((avgGray / (avgR || 1)) - 1) * 0.5;
  const gainG = 1 + ((avgGray / (avgG || 1)) - 1) * 0.5;
  const gainB = 1 + ((avgGray / (avgB || 1)) - 1) * 0.5;

  const findBounds = (hist: Uint32Array) => {
    const lowTarget = count * 0.01;
    const highTarget = count * 0.99;
    let acc = 0;
    let min = 0;
    let max = 255;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= lowTarget) {
        min = i;
        break;
      }
    }
    acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= highTarget) {
        max = i;
        break;
      }
    }
    return { min, span: Math.max(1, max - min) };
  };

  const bR = findBounds(histR);
  const bG = findBounds(histG);
  const bB = findBounds(histB);

  for (let i = 0; i < data.length; i += 4) {
    const r = ((data[i] - bR.min) / bR.span) * 255 * gainR;
    const g = ((data[i + 1] - bG.min) / bG.span) * 255 * gainG;
    const b = ((data[i + 2] - bB.min) / bB.span) * 255 * gainB;
    out[i] = Math.min(255, Math.max(0, Math.round(r)));
    out[i + 1] = Math.min(255, Math.max(0, Math.round(g)));
    out[i + 2] = Math.min(255, Math.max(0, Math.round(b)));
  }

  return new ImageData(out, width, height);
}

/**
 * Unsharp-mask deblurring kernel.
 */
function unsharpDeblur(imageData: ImageData, amount = 0.45): ImageData {
  const { width, height, data } = imageData;
  const out = new Uint8ClampedArray(data);
  const kernel = [
    0, -amount, 0,
    -amount, 1 + 4 * amount, -amount,
    0, -amount, 0,
  ];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            const idx = ((y + ky) * width + (x + kx)) * 4 + c;
            sum += data[idx] * kernel[(ky + 1) * 3 + (kx + 1)];
          }
        }
        out[(y * width + x) * 4 + c] = Math.min(255, Math.max(0, Math.round(sum)));
      }
    }
  }

  return new ImageData(out, width, height);
}

let restoreWorker: Worker | null = null;

function runRestoreInWorker(
  imageData: ImageData,
  options: RestoreOptions
): Promise<ImageData> {
  if (typeof Worker === "undefined") {
    let out = imageData;
    if (options.denoise) out = bilateralDenoise(out);
    if (options.autoColor) out = autoColorAndContrast(out);
    if (options.deblur) out = unsharpDeblur(out);
    return Promise.resolve(out);
  }

  if (!restoreWorker) {
    restoreWorker = new Worker(
      new URL("../workers/restore.worker.ts", import.meta.url),
      { type: "module" }
    );
  }

  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const copy = new Uint8ClampedArray(imageData.data);
    const buffer = copy.buffer;

    const onMessage = (event: MessageEvent<{ id: string; buffer: ArrayBuffer }>) => {
      if (event.data.id !== id) return;
      restoreWorker?.removeEventListener("message", onMessage);
      resolve(
        new ImageData(
          new Uint8ClampedArray(event.data.buffer),
          imageData.width,
          imageData.height
        )
      );
    };

    restoreWorker!.addEventListener("message", onMessage);
    restoreWorker!.postMessage(
      {
        id,
        width: imageData.width,
        height: imageData.height,
        buffer,
        options,
      },
      [buffer]
    );
  });
}

export async function restoreImageDataUrl(
  imageSrc: string,
  options: RestoreOptions = { denoise: true, autoColor: true, deblur: true }
): Promise<string> {
  const img = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.drawImage(img, 0, 0);
  const initial = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const restored = await runRestoreInWorker(initial, options);

  ctx.putImageData(restored, 0, 0);
  return canvas.toDataURL("image/png");
}

export async function restoreImageFile(
  file: File,
  options: RestoreOptions = { denoise: true, autoColor: true, deblur: true }
): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const dataUrl = await restoreImageDataUrl(url, options);
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const baseName = file.name.replace(/\.[^/.]+$/, "");
    return new File([blob], `restored_${baseName}.png`, {
      type: "image/png",
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
