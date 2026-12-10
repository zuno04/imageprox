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
import { detectDocumentBounds } from "./docScanner";
import { planStudioTask } from "./studioAgent";
import { parseSlashCommands } from "./aiCommands";
import {
  assimilateOrganismSkill,
  evaluateOrganismCouncil,
  recordOrganismExperience,
  resetOrganism,
  runOrganismSecurityAudit,
} from "./organism";
import { DEFAULT_OPTIONS } from "./presets";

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

describe("docScanner", () => {
  it("falls back safely when canvas 2d context is unavailable in jsdom", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const bounds = detectDocumentBounds(canvas);
    expect(bounds).toEqual({ x: 0, y: 0, w: 400, h: 300 });
  });
});

describe("studioAgent", () => {
  it("plans automatic smart-crop, enhancement, and optimization for a selfie profile picture", async () => {
    const plan = await planStudioTask(
      "Make this selfie a good, well cropped profile picture",
      { imageCount: 1, convertedCount: 0 }
    );
    expect(plan.smartCrop).toBe("square");
    expect(plan.enhance).toEqual({ autoColor: true, deblur: true, denoise: false });
    expect(plan.optionsPatch?.outputFormat).toBe("image/webp");
    expect(plan.optionsPatch?.maxWidthOrHeight).toBe(1024);
    expect(plan.runProcess).toBe(true);
  });

  it("asks a clarifying question with quick replies for ambiguous prompts", async () => {
    const plan = await planStudioTask("make this look better", {
      imageCount: 1,
      convertedCount: 0,
    });
    expect(plan.needsClarification).toBe(true);
    expect(plan.quickReplies?.length).toBeGreaterThan(0);
  });

  it("prompts for files when none are loaded", async () => {
    const plan = await planStudioTask("crop my selfie", {
      imageCount: 0,
      convertedCount: 0,
    });
    expect(plan.needsFiles).toBe(true);
  });

  it("understands non-English commands (fr/es/de/zh-CN) even offline", async () => {
    const frPlan = await planStudioTask(
      "Fais de ce selfie une belle photo de profil",
      { imageCount: 1, convertedCount: 0, language: "fr" }
    );
    expect(frPlan.smartCrop).toBe("square");
    expect(frPlan.runProcess).toBe(true);

    const zhPlan = await planStudioTask("扫描文档并导出 PDF", {
      imageCount: 1,
      convertedCount: 0,
      language: "zh-CN",
    });
    expect(zhPlan.scanDoc).toBe(true);
    expect(zhPlan.exportAction).toBe("pdf");
  });
});

describe("organism", () => {
  it("evolves DNA preferences, assimilates skills, and evaluates council", () => {
    resetOrganism();
    const g1 = recordOrganismExperience(
      { ...DEFAULT_OPTIONS, outputFormat: "image/avif", maxSizeMB: 0.4 },
      72
    );
    expect(g1.totalExperiences).toBe(1);
    expect(g1.experiences.length).toBe(1);

    const g2 = assimilateOrganismSkill("Remove glare from my ID card");
    expect(g2.skills.some((s) => s.prompt === "Remove glare from my ID card")).toBe(true);
    expect(g2.generation).toBeGreaterThanOrEqual(2);

    const votes = evaluateOrganismCouncil(g2, DEFAULT_OPTIONS, 2);
    expect(votes).toHaveLength(5);

    localStorage.setItem("imageprox_gemini_api_key", "legacy-plaintext");
    const audit = runOrganismSecurityAudit();
    expect(audit.purgedPlaintextKeys).toBe(1);
    expect(localStorage.getItem("imageprox_gemini_api_key")).toBeNull();
  });
});

describe("aiCommands", () => {
  it("parses chained trending slash commands into a universal prompt and local plan", () => {
    const parsed = parseSlashCommands(
      "/identitylock /studioquality charcoal blazer",
      1
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.matched.map((m) => m.command)).toEqual([
      "/identitylock",
      "/studioquality",
    ]);
    expect(parsed?.combinedUniversalPrompt).toContain("[STRICT IDENTITY LOCK]");
    expect(parsed?.combinedUniversalPrompt).toContain("[STUDIO QUALITY]");
    expect(parsed?.combinedUniversalPrompt).toContain("charcoal blazer");
    expect(parsed?.mergedPlan.runProcess).toBe(false);
    expect(parsed?.mergedPlan.smartCrop).toBeUndefined();

    const pasted = parseSlashCommands(
      "Use Gemini : [STRICT IDENTITY LOCK]: Preserve 100% identity.",
      1
    );
    expect(pasted?.matched.map((m) => m.command)).toEqual(["/identitylock"]);
    expect(pasted?.mergedPlan.enhance?.autoColor).toBe(true);
  });
});
