import imageCompression, { type Options } from "browser-image-compression";
import { computeVisualDiff } from "@/lib/visualDiff";
import { decodeHeic, isHeicFile } from "@/lib/heic";

export interface AutoTuneResult {
  optimalQuality: number; // 0.45..0.95
  fidelityPercent: number;
  estimatedBytes: number;
}

/**
 * Binary-searches JPEG/WebP/AVIF quality to find the smallest file size that
 * maintains at least `targetFidelity` (default 96%) visual fidelity.
 */
export async function autoTuneCompression(
  inputFile: File,
  baseOptions: Pick<Options, "maxSizeMB" | "maxWidthOrHeight" | "fileType" | "preserveExif">,
  targetFidelity = 96
): Promise<AutoTuneResult> {
  const file = isHeicFile(inputFile) ? await decodeHeic(inputFile) : inputFile;
  const origUrl = URL.createObjectURL(file);

  try {
    let low = 0.45;
    let high = 0.95;
    let bestQuality = 0.8;
    let bestFidelity = 100;
    let bestBytes = file.size;

    // 4 binary-search iterations (~0.03 precision) for fast responsiveness
    for (let step = 0; step < 4; step++) {
      const mid = Math.round(((low + high) / 2) * 100) / 100;
      const candidate = await imageCompression(file, {
        ...baseOptions,
        initialQuality: mid,
        useWebWorker: true,
      });

      const candUrl = URL.createObjectURL(candidate);
      try {
        const diff = await computeVisualDiff(origUrl, candUrl);
        if (diff.fidelityPercent >= targetFidelity) {
          bestQuality = mid;
          bestFidelity = diff.fidelityPercent;
          bestBytes = candidate.size;
          high = mid; // Try even smaller quality
        } else {
          low = mid; // Need higher quality
        }
      } finally {
        URL.revokeObjectURL(candUrl);
      }
    }

    return {
      optimalQuality: bestQuality,
      fidelityPercent: bestFidelity,
      estimatedBytes: bestBytes,
    };
  } finally {
    URL.revokeObjectURL(origUrl);
  }
}
