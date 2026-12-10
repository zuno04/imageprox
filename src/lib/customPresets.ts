import type { CustomPreset, ProcessingOptions, WatermarkSettings } from "@/types";
import { loadFromLocalStorage, saveToLocalStorage } from "@/lib/utils";

const CUSTOM_PRESETS_KEY = "imageprox_custom_presets";

export function loadCustomPresets(): CustomPreset[] {
  const stored = loadFromLocalStorage<CustomPreset[]>(CUSTOM_PRESETS_KEY);
  return Array.isArray(stored) ? stored : [];
}

export function saveCustomPreset(
  name: string,
  options: ProcessingOptions,
  watermark?: WatermarkSettings
): CustomPreset {
  const presets = loadCustomPresets();
  const next: CustomPreset = {
    id: crypto.randomUUID(),
    name: name.trim() || "Custom Preset",
    options,
    watermark,
    createdAt: Date.now(),
  };
  const updated = [next, ...presets];
  saveToLocalStorage(CUSTOM_PRESETS_KEY, updated);
  return next;
}

export function deleteCustomPreset(id: string): CustomPreset[] {
  const updated = loadCustomPresets().filter((p) => p.id !== id);
  saveToLocalStorage(CUSTOM_PRESETS_KEY, updated);
  return updated;
}

export function exportCustomPresetsJson(): string {
  return JSON.stringify(loadCustomPresets(), null, 2);
}

export function importCustomPresetsJson(json: string): CustomPreset[] {
  const parsed = JSON.parse(json) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("Invalid presets JSON");
  }
  const existing = loadCustomPresets();
  const valid = parsed.filter(
    (item): item is CustomPreset =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as CustomPreset).name === "string" &&
      typeof (item as CustomPreset).options === "object"
  );
  const merged = [
    ...valid.map((p) => ({
      ...p,
      id: p.id || crypto.randomUUID(),
      createdAt: p.createdAt || Date.now(),
    })),
    ...existing,
  ];
  saveToLocalStorage(CUSTOM_PRESETS_KEY, merged);
  return merged;
}
