/// <reference lib="webworker" />

export interface RestoreWorkerRequest {
  id: string;
  width: number;
  height: number;
  buffer: ArrayBuffer;
  options: {
    denoise?: boolean;
    autoColor?: boolean;
    deblur?: boolean;
  };
}

function bilateralDenoise(
  data: Uint8ClampedArray,
  width: number,
  height: number
): Uint8ClampedArray {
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
          const spatialWeight =
            dx === 0 && dy === 0 ? 1 : 1 / (1 + dx * dx + dy * dy);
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

  return out;
}

function autoColorAndContrast(data: Uint8ClampedArray): Uint8ClampedArray {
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

  if (count === 0) return out;

  const avgR = sumR / count;
  const avgG = sumG / count;
  const avgB = sumB / count;
  const avgGray = (avgR + avgG + avgB) / 3 || 1;
  const gainR = 1 + (avgGray / (avgR || 1) - 1) * 0.5;
  const gainG = 1 + (avgGray / (avgG || 1) - 1) * 0.5;
  const gainB = 1 + (avgGray / (avgB || 1) - 1) * 0.5;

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

  return out;
}

function unsharpDeblur(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount = 0.45
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const kernel = [0, -amount, 0, -amount, 1 + 4 * amount, -amount, 0, -amount, 0];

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
        out[(y * width + x) * 4 + c] = Math.min(
          255,
          Math.max(0, Math.round(sum))
        );
      }
    }
  }

  return out;
}

self.onmessage = (event: MessageEvent<RestoreWorkerRequest>) => {
  const { id, width, height, buffer, options } = event.data;
  let data: Uint8ClampedArray = new Uint8ClampedArray(buffer);

  if (options.denoise) {
    data = bilateralDenoise(data, width, height);
  }
  if (options.autoColor) {
    data = autoColorAndContrast(data);
  }
  if (options.deblur) {
    data = unsharpDeblur(data, width, height);
  }

  const outBuffer = data.buffer as ArrayBuffer;
  self.postMessage({ id, buffer: outBuffer }, [outBuffer]);
};
