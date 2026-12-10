import { loadFromLocalStorage, saveToLocalStorage } from "@/lib/utils";

const LIFETIME_STATS_KEY = "imageprox_lifetime_stats";

export interface LifetimeStats {
  filesProcessed: number;
  bytesSaved: number;
}

export function loadLifetimeStats(): LifetimeStats {
  const stored = loadFromLocalStorage<LifetimeStats>(LIFETIME_STATS_KEY);
  if (
    stored &&
    typeof stored.filesProcessed === "number" &&
    typeof stored.bytesSaved === "number"
  ) {
    return stored;
  }
  return { filesProcessed: 0, bytesSaved: 0 };
}

export function recordLifetimeSavings(
  filesCount: number,
  bytesSaved: number
): LifetimeStats {
  const current = loadLifetimeStats();
  const next: LifetimeStats = {
    filesProcessed: current.filesProcessed + Math.max(0, filesCount),
    bytesSaved: current.bytesSaved + Math.max(0, bytesSaved),
  };
  saveToLocalStorage(LIFETIME_STATS_KEY, next);
  return next;
}

export function resetLifetimeStats(): LifetimeStats {
  const zero: LifetimeStats = { filesProcessed: 0, bytesSaved: 0 };
  saveToLocalStorage(LIFETIME_STATS_KEY, zero);
  return zero;
}
