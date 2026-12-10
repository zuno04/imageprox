import { detectSubjectFocalPoint } from "@/lib/smartCrop";
import { restoreImageFile, type RestoreOptions } from "@/lib/restore";
import { processDocumentScan } from "@/lib/docScanner";
import { isOnDeviceAiSupported } from "@/lib/aiNaming";
import { translateText } from "@/lib/translator";
import { parseSlashCommands } from "@/lib/aiCommands";
import {
  editImageWithGoogleGemini,
  isGoogleGeminiConnected,
  planWithGoogleGemini,
} from "@/lib/googleGeminiOAuth";
import {
  editImageWithGeminiByok,
  editImageWithOpenAiByok,
  getActiveByokProviderId,
  planWithActiveByokProvider,
} from "@/lib/aiProviders";
import type { ProcessingOptions } from "@/types";

export type CropAspectPreset = "square" | "portrait" | "landscape" | "story";

export interface StudioAgentPlan {
  /** Human-readable summary of what the agent is doing or asking */
  reply: string;
  /** True when the user should upload or capture an image first */
  needsFiles?: boolean;
  /** True when the request is ambiguous and needs a quick 1-tap choice */
  needsClarification?: boolean;
  /** Clickable follow-up choices shown as chips in the chat */
  quickReplies?: string[];
  /** Step 1: Pixel-level edits to apply to input files */
  nanoBananaPrompt?: string;
  smartCrop?: CropAspectPreset;
  enhance?: RestoreOptions;
  scanDoc?: boolean;
  /** True when generative AI (Open AI window) would enhance the result */
  suggestConnectGemini?: boolean;
  /** Expanded universal prompt for external AI platforms */
  universalPrompt?: string;
  /** Step 2: Compression / format settings to apply */
  optionsPatch?: Partial<ProcessingOptions>;
  /** Step 3: Automatically run compression/conversion pipeline */
  runProcess?: boolean;
  /** Step 4: Optional export action */
  exportAction?: "zip" | "pdf" | "pptx" | "download" | "none";
}

const ASPECT_MAP: Record<CropAspectPreset, number> = {
  square: 1,
  portrait: 4 / 5,
  landscape: 16 / 9,
  story: 9 / 16,
};

function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Failed to load ${file.name}`));
    };
    img.src = url;
  });
}

/**
 * Subject-aware smart crop centered on detected face or visual saliency.
 */
export async function smartCropFiles(
  files: File[],
  aspect: CropAspectPreset
): Promise<File[]> {
  const targetRatio = ASPECT_MAP[aspect];

  return Promise.all(
    files.map(async (file) => {
      const { img, url } = await loadImageFromFile(file);
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (!w || !h) return file;

        const focal = await detectSubjectFocalPoint(img);
        const currentRatio = w / h;

        let cropW = w;
        let cropH = h;
        if (currentRatio > targetRatio) {
          cropW = Math.round(h * targetRatio);
        } else {
          cropH = Math.round(w / targetRatio);
        }

        // For face-detected square/portrait crops, keep a bit of headroom above face center
        const verticalBias =
          focal.source === "face-detector" && (aspect === "square" || aspect === "portrait")
            ? Math.max(0.1, focal.y - 0.04)
            : focal.y;

        const cx = focal.x * w;
        const cy = verticalBias * h;
        const sx = Math.max(0, Math.min(w - cropW, Math.round(cx - cropW / 2)));
        const sy = Math.max(0, Math.min(h - cropH, Math.round(cy - cropH / 2)));

        const canvas = document.createElement("canvas");
        canvas.width = cropW;
        canvas.height = cropH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;

        ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, cropW, cropH);

        const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, mime, 0.94)
        );
        if (!blob) return file;

        const base = file.name.replace(/\.[^/.]+$/, "");
        const ext = mime === "image/png" ? "png" : "jpg";
        return new File([blob], `${base}-cropped.${ext}`, {
          type: mime,
          lastModified: Date.now(),
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    })
  );
}

/**
 * Enhances / restores lighting, contrast, sharpness, and noise across files.
 */
export async function enhanceFiles(
  files: File[],
  opts: RestoreOptions
): Promise<File[]> {
  return Promise.all(files.map((file) => restoreImageFile(file, opts)));
}

/**
 * Runs Google Gemini / Nano Banana image editing via the user's Google OAuth session.
 */
export async function runGoogleGeminiImageEdit(
  files: File[],
  instruction: string
): Promise<File[]> {
  return Promise.all(
    files.map((file) => editImageWithGoogleGemini(file, instruction))
  );
}

export async function runGeminiByokImageEdit(
  files: File[],
  instruction: string
): Promise<File[]> {
  return Promise.all(
    files.map((file) => editImageWithGeminiByok(file, instruction))
  );
}

export async function runOpenAiByokImageEdit(
  files: File[],
  instruction: string
): Promise<File[]> {
  return Promise.all(
    files.map((file) => editImageWithOpenAiByok(file, instruction))
  );
}

/**
 * Runs document auto-crop & magic contrast enhancement on files.
 */
export async function scanDocumentFiles(files: File[]): Promise<File[]> {
  return Promise.all(
    files.map(async (file) => {
      const { img, url } = await loadImageFromFile(file);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;
        ctx.drawImage(img, 0, 0);
        const blob = await processDocumentScan(canvas, {
          autoCrop: true,
          style: "magic",
        });
        const base = file.name.replace(/\.[^/.]+$/, "");
        return new File([blob], `${base}-scan.png`, {
          type: "image/png",
          lastModified: Date.now(),
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    })
  );
}

function deterministicPlan(
  prompt: string,
  imageCount: number,
  convertedCount: number
): StudioAgentPlan {
  const q = prompt.toLowerCase().trim();

  // Size parsing
  const kbMatch = q.match(/(\d+(?:\.\d+)?)\s*kb/);
  const mbMatch = q.match(/(\d+(?:\.\d+)?)\s*mb/);
  const sizePatch: Partial<ProcessingOptions> = {};
  if (kbMatch) {
    sizePatch.maxSizeMB = Math.max(0.05, Number((parseFloat(kbMatch[1]) / 1024).toFixed(2)));
  } else if (mbMatch) {
    sizePatch.maxSizeMB = Math.max(0.05, parseFloat(mbMatch[1]));
  }

  // Export-only requests when results already exist
  if (
    /\b(pdf)\b/.test(q) &&
    !/(scan|document|crop|numéris|scannen|escanear|扫描|文档)/i.test(q)
  ) {
    if (convertedCount === 0 && imageCount === 0) {
      return {
        reply: "Upload or scan at least one image first, and I will build your PDF.",
        needsFiles: true,
      };
    }
    return {
      reply: "Generating your organized PDF document now...",
      runProcess: convertedCount === 0,
      exportAction: "pdf",
    };
  }

  if (/\b(ppt|pptx|powerpoint|slides?|presentation)\b/.test(q)) {
    if (convertedCount === 0 && imageCount === 0) {
      return {
        reply: "Upload or capture images first, and I will generate a PowerPoint (.pptx) deck.",
        needsFiles: true,
      };
    }
    return {
      reply: "Building your PowerPoint (.pptx) presentation now...",
      runProcess: convertedCount === 0,
      exportAction: "pptx",
    };
  }

  if (/\b(download|zip|save all)\b/.test(q) && !/\b(compress|convert|crop|selfie|profile|restore)\b/.test(q)) {
    if (convertedCount === 0) {
      return {
        reply: "No processed results yet — let me optimize your images first!",
        runProcess: imageCount > 0,
        needsFiles: imageCount === 0,
      };
    }
    return {
      reply: "Downloading your processed images now.",
      exportAction: "download",
    };
  }

  // Need files for any image-editing / conversion task
  if (imageCount === 0) {
    return {
      reply:
        "Please add a photo or take a selfie first! Once an image is loaded, I will automatically crop, enhance, and optimize it for you.",
      needsFiles: true,
    };
  }

  // 1. Selfie / Profile picture / Avatar / Headshot (multi-language offline + online)
  if (
    /(selfie|profile|avatar|pfp|headshot|linkedin|whatsapp|portrait\s*dp|profil|profilbild|foto\s*de\s*perfil|photo\s*de\s*profil|头像|自拍)/i.test(
      q
    )
  ) {
    return {
      reply:
        "On it! Smart-cropping 1:1 around your face, balancing lighting & sharpness, stripping GPS/EXIF metadata, and optimizing to a crisp 1024px WebP profile picture.",
      smartCrop: "square",
      enhance: { autoColor: true, deblur: true, denoise: false },
      optionsPatch: {
        outputFormat: "image/webp",
        maxWidthOrHeight: 1024,
        maxSizeMB: sizePatch.maxSizeMB ?? 0.5,
        compressionMode: "lossy",
        keepExif: false,
      },
      runProcess: true,
    };
  }

  // 2. Document scan + optional PDF
  if (/(scan|document|receipt|contract|invoice|page|pdf|numéris|scannen|escanear|扫描|文档)/i.test(q)) {
    const wantsPdf = /\b(pdf)\b/.test(q);
    return {
      reply: wantsPdf
        ? "Auto-cropping document edges, enhancing readability, optimizing, and exporting to PDF..."
        : "Auto-cropping document edges, enhancing readability, and optimizing your scan...",
      scanDoc: true,
      optionsPatch: {
        outputFormat: "image/png",
        keepExif: false,
      },
      runProcess: true,
      exportAction: wantsPdf ? "pdf" : "none",
    };
  }

  // 3. Restore / Fix damaged, blurry, noisy, dark photo, or Identity Lock / Studio prompt
  // Kept strictly separate from size reduction unless user also asks to compress/reduce/convert
  if (
    /(restore|repair|fix|blur|blurry|noise|noisy|grain|dark|brighten|sharpen|enhance|clean|damaged|old|upscale|identity|facial|studio|relight|bokeh|restaur|améliorer|flou|réparer|net|schärf|verbesser|wiederherstell|mejorar|enfocar|修复|清晰|增强)/i.test(
      q
    )
  ) {
    const alsoCompress =
      /(compress|shrink|smaller|reduce|kb|mb|webp|avif|optimize)/i.test(q);
    return {
      reply: alsoCompress
        ? "Restoring & enhancing quality first, then reducing size as requested..."
        : "Restoring & enhancing full quality (without size reduction) — keeping your original source intact.",
      nanoBananaPrompt: prompt,
      enhance: { denoise: true, autoColor: true, deblur: true },
      optionsPatch: alsoCompress
        ? {
            ...sizePatch,
            outputFormat: sizePatch.maxSizeMB ? "image/webp" : "image/jpeg",
            compressionMode: "lossy",
          }
        : undefined,
      runProcess: alsoCompress,
    };
  }

  // 4. Social / Story / Square / Portrait / Landscape crops
  if (/\b(story|stories|reel|tiktok|9:16|vertical)\b/.test(q)) {
    return {
      reply: "Smart-cropping to 9:16 vertical story framing and optimizing...",
      smartCrop: "story",
      optionsPatch: {
        ...sizePatch,
        outputFormat: "image/jpeg",
        maxWidthOrHeight: 1920,
        maxSizeMB: sizePatch.maxSizeMB ?? 1,
      },
      runProcess: true,
    };
  }
  if (/\b(instagram|4:5|portrait)\b/.test(q)) {
    return {
      reply: "Smart-cropping to 4:5 portrait framing and optimizing...",
      smartCrop: "portrait",
      optionsPatch: {
        ...sizePatch,
        outputFormat: "image/jpeg",
        maxWidthOrHeight: 1600,
        maxSizeMB: sizePatch.maxSizeMB ?? 0.8,
      },
      runProcess: true,
    };
  }
  if (/\b(square|1:1|crop)\b/.test(q)) {
    return {
      reply: "Subject-aware cropping around the focal point and optimizing...",
      smartCrop: "square",
      optionsPatch: sizePatch,
      runProcess: true,
    };
  }

  // 5. Format & Size presets
  if (/\b(avif)\b/.test(q)) {
    return {
      reply: "Switching to ultra-compact AVIF and optimizing your images now...",
      optionsPatch: {
        ...sizePatch,
        outputFormat: "image/avif",
        compressionMode: "lossy",
      },
      runProcess: true,
    };
  }
  if (/\b(webp|web|fast|seo|website)\b/.test(q)) {
    return {
      reply: "Applying WebP web optimization (max 1920px, strip EXIF) and processing...",
      optionsPatch: {
        outputFormat: "image/webp",
        maxSizeMB: sizePatch.maxSizeMB ?? 0.5,
        maxWidthOrHeight: 1920,
        compressionMode: "lossy",
        keepExif: false,
      },
      runProcess: true,
    };
  }
  if (/\b(jpg|jpeg|email)\b/.test(q)) {
    return {
      reply: "Optimizing as compact JPEG for sharing/email...",
      optionsPatch: {
        outputFormat: "image/jpeg",
        maxSizeMB: sizePatch.maxSizeMB ?? 0.3,
        maxWidthOrHeight: 1280,
        compressionMode: "lossy",
      },
      runProcess: true,
    };
  }
  if (/\b(png|lossless|transparent)\b/.test(q)) {
    return {
      reply: "Converting to lossless PNG and processing...",
      optionsPatch: { ...sizePatch, outputFormat: "image/png" },
      runProcess: true,
    };
  }
  if (/\b(privacy|strip|exif|gps|metadata)\b/.test(q)) {
    return {
      reply: "Stripping EXIF/GPS metadata and re-optimizing safely...",
      optionsPatch: { ...sizePatch, keepExif: false },
      runProcess: true,
    };
  }
  if (Object.keys(sizePatch).length > 0 || /\b(compress|shrink|smaller|reduce|optimize|process|convert|run|go)\b/.test(q)) {
    return {
      reply: "Optimizing your images with the requested target now...",
      optionsPatch: sizePatch,
      runProcess: true,
    };
  }

  // 6. Ambiguous prompt ("make it better", "help", "what should I do?") -> ask 1-tap clarifying question
  return {
    reply:
      "What goal would you like me to execute automatically on your image(s)? Pick one below or describe it:",
    needsClarification: true,
    quickReplies: [
      "Make a well-cropped profile picture",
      "Restore & sharpen quality",
      "Optimize for Web (WebP <500KB)",
      "Scan document & export PDF",
    ],
  };
}

interface LanguageModelGlobal {
  availability?: () => Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  create?: (opts?: unknown) => Promise<{
    prompt: (text: string) => Promise<string>;
    destroy?: () => void;
  }>;
}

async function localizePlan(
  plan: StudioAgentPlan,
  language: string
): Promise<StudioAgentPlan> {
  const norm = language.trim().toLowerCase();
  if (!norm || norm === "en" || norm.startsWith("en-")) {
    return plan;
  }

  const [reply, quickReplies] = await Promise.all([
    translateText(plan.reply, "en", language),
    plan.quickReplies
      ? Promise.all(
          plan.quickReplies.map((chip) => translateText(chip, "en", language))
        )
      : Promise.resolve(undefined),
  ]);

  return {
    ...plan,
    reply,
    quickReplies,
  };
}

/**
 * Plans an autonomous studio workflow from natural language in any supported language.
 * Translates non-English prompts to English before NLU/on-device LLM planning,
 * then translates the response back into the user's selected language.
 */
export async function planStudioTask(
  prompt: string,
  context: {
    imageCount: number;
    convertedCount: number;
    language?: string;
    firstFile?: File;
  }
): Promise<StudioAgentPlan> {
  const userLang = context.language || "en";
  const geminiConnected = isGoogleGeminiConnected();
  const byokProvider = getActiveByokProviderId();

  // 0. Trending slash commands (/studioquality, /identitylock, /upscale, /cleanup, etc.)
  const slash = parseSlashCommands(prompt, context.imageCount);
  if (slash) {
    const localized = await localizePlan(slash.mergedPlan, userLang);
    return {
      ...localized,
      nanoBananaPrompt:
        geminiConnected ||
        byokProvider === "gemini" ||
        byokProvider === "openai"
          ? slash.combinedUniversalPrompt
          : undefined,
      universalPrompt: slash.combinedUniversalPrompt,
    };
  }

  const englishPrompt = await translateText(prompt, "auto", "en");

  // Tier 1a: Direct Google OAuth Gemini connection
  if (geminiConnected && context.imageCount > 0) {
    const geminiPlan = await planWithGoogleGemini(englishPrompt, context);
    if (geminiPlan) {
      return localizePlan(geminiPlan, userLang);
    }
  }

  // Tier 1b: Optional encrypted BYOK provider (ChatGPT, Claude, Qwen, DeepSeek, Grok)
  if (byokProvider && context.imageCount > 0) {
    const byokPlan = await planWithActiveByokProvider(englishPrompt, context);
    if (byokPlan) {
      return localizePlan(byokPlan, userLang);
    }
  }

  const fallback = deterministicPlan(
    englishPrompt,
    context.imageCount,
    context.convertedCount
  );

  // If user asked for generative editing (bg removal / glare / torn repair),
  // run local fallback AND offer 1-click handoff to their own AI window (no API key needed).
  if (
    context.imageCount > 0 &&
    /(background|glare|remove|inpaint|bokeh|studio|torn|scratch)/i.test(englishPrompt)
  ) {
    fallback.suggestConnectGemini = true;
  }

  // If deterministic NLU already matched a concrete execution or needsFiles, run fast without LLM latency.
  // Only invoke Chrome's on-device LanguageModel for ambiguous/complex natural prompts when files exist.
  if (
    !fallback.needsClarification ||
    !isOnDeviceAiSupported() ||
    context.imageCount === 0
  ) {
    return localizePlan(fallback, userLang);
  }

  try {
    const lm = (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel;
    const avail = lm?.availability ? await lm.availability() : "unavailable";
    if (avail !== "available" || !lm?.create) {
      return localizePlan(fallback, userLang);
    }

    const session = await lm.create({
      systemPrompt:
        'You are ImageProx Studio Agent. Convert the user request into a compact JSON plan with keys: reply (string), smartCrop ("square"|"portrait"|"landscape"|"story"|null), enhance ({autoColor:boolean,deblur:boolean,denoise:boolean}|null), scanDoc (boolean), outputFormat ("image/webp"|"image/jpeg"|"image/png"|"image/avif"|null), maxSizeMB (number|null), maxWidthOrHeight (number|null), keepExif (boolean|null), runProcess (boolean), exportAction ("pdf"|"pptx"|"none"), needsClarification (boolean), quickReplies (string[]). Reply ONLY with valid JSON.',
    });

    try {
      const raw = await session.prompt(
        `Images loaded: ${context.imageCount}. User request: "${englishPrompt}"`
      );
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) return localizePlan(fallback, userLang);
      const parsed = JSON.parse(match[0]) as {
        reply?: string;
        smartCrop?: CropAspectPreset | null;
        enhance?: RestoreOptions | null;
        scanDoc?: boolean;
        outputFormat?: ProcessingOptions["outputFormat"] | null;
        maxSizeMB?: number | null;
        maxWidthOrHeight?: number | null;
        keepExif?: boolean | null;
        runProcess?: boolean;
        exportAction?: "pdf" | "pptx" | "none";
        needsClarification?: boolean;
        quickReplies?: string[];
      };

      const optionsPatch: Partial<ProcessingOptions> = {};
      if (parsed.outputFormat) optionsPatch.outputFormat = parsed.outputFormat;
      if (typeof parsed.maxSizeMB === "number") optionsPatch.maxSizeMB = parsed.maxSizeMB;
      if (typeof parsed.maxWidthOrHeight === "number") {
        optionsPatch.maxWidthOrHeight = parsed.maxWidthOrHeight;
      }
      if (typeof parsed.keepExif === "boolean") optionsPatch.keepExif = parsed.keepExif;

      const llmPlan: StudioAgentPlan = {
        reply: parsed.reply || fallback.reply,
        smartCrop: parsed.smartCrop ?? undefined,
        enhance: parsed.enhance ?? undefined,
        scanDoc: parsed.scanDoc ?? false,
        optionsPatch: Object.keys(optionsPatch).length > 0 ? optionsPatch : undefined,
        runProcess: parsed.runProcess ?? !parsed.needsClarification,
        exportAction: parsed.exportAction ?? "none",
        needsClarification: parsed.needsClarification,
        quickReplies: parsed.quickReplies,
      };
      return localizePlan(llmPlan, userLang);
    } finally {
      session.destroy?.();
    }
  } catch {
    return localizePlan(fallback, userLang);
  }
}
