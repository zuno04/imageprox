/**
 * Subject-aware focal point detection using the browser's FaceDetector API
 * (Shape Detection API) with a fast canvas edge-saliency center-of-mass fallback.
 * 100% client-side, zero dependencies.
 */

export interface FocalPoint {
  /** Normalized horizontal center (0..1) */
  x: number;
  /** Normalized vertical center (0..1) */
  y: number;
  source: "face-detector" | "saliency";
}

interface FaceDetectorInstance {
  detect: (
    image: HTMLImageElement | HTMLCanvasElement
  ) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
}

interface FaceDetectorWindow extends Window {
  FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => FaceDetectorInstance;
}

export async function detectSubjectFocalPoint(
  img: HTMLImageElement
): Promise<FocalPoint> {
  // 1. Try native FaceDetector API when available
  if (typeof window !== "undefined") {
    const FD = (window as FaceDetectorWindow).FaceDetector;
    if (typeof FD === "function") {
      try {
        const detector = new FD({ fastMode: true, maxDetectedFaces: 3 });
        const faces = await detector.detect(img);
        if (faces.length > 0 && img.naturalWidth > 0 && img.naturalHeight > 0) {
          let sumX = 0;
          let sumY = 0;
          for (const f of faces) {
            sumX += f.boundingBox.x + f.boundingBox.width / 2;
            sumY += f.boundingBox.y + f.boundingBox.height / 2;
          }
          return {
            x: Math.max(0, Math.min(1, sumX / faces.length / img.naturalWidth)),
            y: Math.max(0, Math.min(1, sumY / faces.length / img.naturalHeight)),
            source: "face-detector",
          };
        }
      } catch {
        // Fall through to saliency heuristic
      }
    }
  }

  // 2. Fast canvas edge-saliency center-of-mass fallback
  const canvas = document.createElement("canvas");
  const size = 64;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { x: 0.5, y: 0.5, source: "saliency" };

  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  let weightedX = 0;
  let weightedY = 0;
  let totalWeight = 0;

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = (y * size + x) * 4;
      const rightIdx = (y * size + (x + 1)) * 4;
      const downIdx = ((y + 1) * size + x) * 4;

      const gx =
        Math.abs(data[idx] - data[rightIdx]) +
        Math.abs(data[idx + 1] - data[rightIdx + 1]) +
        Math.abs(data[idx + 2] - data[rightIdx + 2]);
      const gy =
        Math.abs(data[idx] - data[downIdx]) +
        Math.abs(data[idx + 1] - data[downIdx + 1]) +
        Math.abs(data[idx + 2] - data[downIdx + 2]);

      const weight = gx + gy;
      if (weight > 40) {
        weightedX += x * weight;
        weightedY += y * weight;
        totalWeight += weight;
      }
    }
  }

  if (totalWeight === 0) {
    return { x: 0.5, y: 0.5, source: "saliency" };
  }

  return {
    x: Math.max(0.15, Math.min(0.85, weightedX / totalWeight / size)),
    y: Math.max(0.15, Math.min(0.85, weightedY / totalWeight / size)),
    source: "saliency",
  };
}
