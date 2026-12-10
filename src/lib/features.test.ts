import { describe, expect, it, beforeEach } from "vitest";
import {
  loadCustomPresets,
  saveCustomPreset,
  deleteCustomPreset,
  exportCustomPresetsJson,
  importCustomPresetsJson,
} from "./customPresets";
import { generateSmartNameAndAlt } from "./aiNaming";
import { matchesShortcut } from "./shortcuts";

describe("customPresets", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("saves, loads, and deletes custom presets", () => {
    const saved = saveCustomPreset("Blog Hero", {
      maxSizeMB: 0.4,
      maxWidthOrHeight: 1600,
      outputFormat: "image/webp",
      compressionMode: "lossy",
      quality: 0.85,
      keepExif: false,
    });

    expect(loadCustomPresets()).toHaveLength(1);
    expect(loadCustomPresets()[0].name).toBe("Blog Hero");

    const exported = exportCustomPresetsJson();
    localStorage.clear();
    expect(loadCustomPresets()).toHaveLength(0);

    const imported = importCustomPresetsJson(exported);
    expect(imported).toHaveLength(1);

    const remaining = deleteCustomPreset(saved.id);
    expect(remaining).toHaveLength(0);
  });
});

describe("aiNaming", () => {
  it("generates SEO slug and alt text via local heuristic when LanguageModel is absent", async () => {
    const blob = new Blob(["test"], { type: "image/jpeg" });
    const result = await generateSmartNameAndAlt(
      blob,
      "IMG_sunset_golden_gate.jpg",
      1920,
      1080
    );

    expect(result.source).toBe("heuristic");
    expect(result.slug).toBe("sunset-golden-gate");
    expect(result.altText).toContain("1920x1080");
  });
});

describe("shortcuts", () => {
  it("matches shifted '?' key for showShortcuts", () => {
    const event = new KeyboardEvent("keydown", { key: "?", shiftKey: true });
    expect(
      matchesShortcut(event, {
        key: "?",
        modifiers: [],
        description: "shortcuts.showShortcuts",
        action: "showShortcuts",
      })
    ).toBe(true);
  });
});
