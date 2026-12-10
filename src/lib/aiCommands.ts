import type { StudioAgentPlan } from "@/lib/studioAgent";

export interface AiSlashCommand {
  command: string;
  aliases?: string[];
  title: string;
  shortDesc: string;
  universalPrompt: string;
  /** Local in-browser execution plan so ImageProx runs immediately even offline */
  localPlan: Omit<StudioAgentPlan, "reply">;
}

export interface ExternalAiPlatform {
  id: "gemini" | "chatgpt" | "claude" | "qwen" | "deepseek" | "meta" | "grok";
  name: string;
  buildUrl: (prompt: string) => string;
}

export const EXTERNAL_AI_PLATFORMS: ExternalAiPlatform[] = [
  {
    id: "gemini",
    name: "Gemini",
    buildUrl: () => "https://gemini.google.com/app",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    buildUrl: (p) =>
      p
        ? `https://chatgpt.com/?q=${encodeURIComponent(p)}`
        : "https://chatgpt.com/",
  },
  {
    id: "claude",
    name: "Claude",
    buildUrl: (p) =>
      p
        ? `https://claude.ai/new?q=${encodeURIComponent(p)}`
        : "https://claude.ai/new",
  },
  {
    id: "qwen",
    name: "Qwen",
    buildUrl: () => "https://chat.qwen.ai/",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    buildUrl: () => "https://chat.deepseek.com/",
  },
  {
    id: "meta",
    name: "Meta AI",
    buildUrl: () => "https://www.meta.ai/",
  },
  {
    id: "grok",
    name: "Grok",
    buildUrl: (p) =>
      p ? `https://grok.com/?q=${encodeURIComponent(p)}` : "https://grok.com/",
  },
];

export const AI_SLASH_COMMANDS: AiSlashCommand[] = [
  {
    command: "/studioquality",
    aliases: ["/studio"],
    title: "Studio Quality Portrait",
    shortDesc: "85mm f/1.4 softbox lighting, natural skin texture & crisp depth",
    universalPrompt:
      "[STUDIO QUALITY]: Transform into a professional editorial studio photograph, shot on 85mm f/1.4 lens with shallow depth of field, soft 3-point key + subtle rim lighting, true-to-life skin texture and micro-detail, zero plastic smoothing.",
    localPlan: {
      smartCrop: "portrait",
      enhance: { autoColor: true, deblur: true, denoise: false },
      optionsPatch: {
        outputFormat: "image/webp",
        maxWidthOrHeight: 1600,
        maxSizeMB: 0.8,
        keepExif: false,
      },
      runProcess: true,
    },
  },
  {
    command: "/identitylock",
    aliases: ["/idlock", "/lock"],
    title: "Strict Identity Lock",
    shortDesc: "Lock exact face structure, eyes, skin tone & expression (zero drift)",
    universalPrompt:
      "[STRICT IDENTITY LOCK]: Use the uploaded photo as the permanent facial anchor. Preserve 100% identity—exact bone structure, eye spacing, nose bridge, jawline, skin tone, and expression. Strictly NO beautification, reshaping, or identity drift.",
    localPlan: {
      smartCrop: "square",
      enhance: { autoColor: true, deblur: false, denoise: false },
      optionsPatch: {
        outputFormat: "image/webp",
        maxWidthOrHeight: 1024,
        maxSizeMB: 0.5,
        keepExif: false,
      },
      runProcess: true,
    },
  },
  {
    command: "/upscale",
    aliases: ["/hd", "/4k"],
    title: "4K Detail Upscale",
    shortDesc: "Sharpen fine details, remove compression blocks, keep framing identical",
    universalPrompt:
      "[UPSCALE & SHARPEN]: Upscale clarity and recover crisp micro-textures, edges, and fabric/hair detail. Remove JPEG compression artifacts and blur while keeping the original subjects, colors, and framing strictly unchanged.",
    localPlan: {
      enhance: { denoise: true, autoColor: true, deblur: true },
      optionsPatch: {
        outputFormat: "image/png",
        maxWidthOrHeight: 2560,
        maxSizeMB: 2,
      },
      runProcess: true,
    },
  },
  {
    command: "/cleanup",
    aliases: ["/clean"],
    title: "Object & Blemish Cleanup",
    shortDesc: "Remove dust, scratches, blemishes & background clutter seamlessly",
    universalPrompt:
      "[CLEANUP]: Remove dust, scratches, sensor noise, blemishes, and distracting background clutter. Keep the main subject, lighting, and pose completely identical, seamlessly reconstructing textures behind removed areas.",
    localPlan: {
      enhance: { denoise: true, autoColor: false, deblur: true },
      optionsPatch: {
        outputFormat: "image/webp",
        maxSizeMB: 0.8,
      },
      runProcess: true,
    },
  },
  {
    command: "/relight",
    aliases: ["/light"],
    title: "Cinematic Relight",
    shortDesc: "Balanced key light, warm rim glow & natural shadow recovery",
    universalPrompt:
      "[RELIGHT]: Apply balanced directional studio or golden-hour key lighting with a subtle warm rim light and clean shadow recovery. Keep the subject's face, clothing, and environment identical—update only illumination and contrast.",
    localPlan: {
      enhance: { autoColor: true, deblur: true, denoise: false },
      optionsPatch: {
        outputFormat: "image/jpeg",
        maxSizeMB: 0.8,
      },
      runProcess: true,
    },
  },
  {
    command: "/restore",
    aliases: ["/repair"],
    title: "Damaged Photo Restore",
    shortDesc: "Rescue faded, blurry, noisy, or old damaged photos",
    universalPrompt:
      "[PHOTO RESTORATION]: Restore this damaged/aged/poorly filmed photo. Repair noise, motion blur, fading, and compression artifacts while preserving authentic facial features, historical detail, and natural colors.",
    localPlan: {
      enhance: { denoise: true, autoColor: true, deblur: true },
      optionsPatch: {
        outputFormat: "image/jpeg",
        maxSizeMB: 1.0,
      },
      runProcess: true,
    },
  },
  {
    command: "/deglare",
    aliases: ["/scan"],
    title: "Document Deglare & Scan",
    shortDesc: "Auto-crop document/ID edges, kill flash glare & boost text ink",
    universalPrompt:
      "[DOCUMENT DEGLARE]: Flatten perspective, remove flash glare, reflections, and uneven table shadows on this document or ID card. Boost text legibility and crispness while keeping every character and number 100% accurate.",
    localPlan: {
      scanDoc: true,
      optionsPatch: {
        outputFormat: "image/png",
        keepExif: false,
      },
      runProcess: true,
    },
  },
  {
    command: "/removebg",
    aliases: ["/bg"],
    title: "Clean Background",
    shortDesc: "Isolate main subject on a clean studio or transparent backdrop",
    universalPrompt:
      "[BACKGROUND REMOVAL]: Isolate the primary subject cleanly with crisp hair/edge detail and place on a clean neutral studio backdrop (or transparent background). Keep the subject's identity, pose, and lighting unchanged.",
    localPlan: {
      smartCrop: "square",
      optionsPatch: {
        outputFormat: "image/png",
        keepExif: false,
      },
      runProcess: true,
    },
  },
  {
    command: "/idphoto",
    aliases: ["/passport", "/pfp"],
    title: "Pro Profile / ID Headshot",
    shortDesc: "1:1 face-centered framing, clean lighting & web-ready WebP",
    universalPrompt:
      "[PRO HEADSHOT / ID PHOTO]: Center and frame as a clean 1:1 professional profile headshot with [STRICT IDENTITY LOCK], even studio lighting, and a tidy neutral background.",
    localPlan: {
      smartCrop: "square",
      enhance: { autoColor: true, deblur: true, denoise: false },
      optionsPatch: {
        outputFormat: "image/webp",
        maxWidthOrHeight: 1024,
        maxSizeMB: 0.5,
        keepExif: false,
      },
      runProcess: true,
    },
  },
  {
    command: "/cinematic",
    aliases: ["/cine"],
    title: "Cinematic 16:9 Grade",
    shortDesc: "Widescreen 16:9 framing with rich film contrast & depth",
    universalPrompt:
      "[CINEMATIC 16:9]: Frame in widescreen 16:9 with subtle anamorphic film color grading, balanced highlights, deep rich shadows, and crisp subject focus while keeping original identity and scene intact.",
    localPlan: {
      smartCrop: "landscape",
      enhance: { autoColor: true, deblur: true, denoise: false },
      optionsPatch: {
        outputFormat: "image/jpeg",
        maxWidthOrHeight: 1920,
        maxSizeMB: 1.0,
      },
      runProcess: true,
    },
  },
];

export interface ParsedSlashCommands {
  matched: AiSlashCommand[];
  extraText: string;
  combinedUniversalPrompt: string;
  mergedPlan: StudioAgentPlan;
}

/**
 * Parses one or more trending slash commands (e.g. "/identitylock /studioquality")
 * plus optional extra user instructions into a unified universal AI prompt
 * and a merged local execution plan.
 */
export function parseSlashCommands(
  input: string,
  imageCount: number
): ParsedSlashCommands | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return null;

  const tokens = trimmed.split(/\s+/);
  const matched: AiSlashCommand[] = [];
  const restTokens: string[] = [];

  for (const tok of tokens) {
    if (tok.startsWith("/")) {
      const lower = tok.toLowerCase();
      const found = AI_SLASH_COMMANDS.find(
        (c) =>
          c.command === lower ||
          c.aliases?.some((a) => a.toLowerCase() === lower)
      );
      if (found) {
        if (!matched.includes(found)) matched.push(found);
        continue;
      }
    }
    restTokens.push(tok);
  }

  if (matched.length === 0) return null;

  const extraText = restTokens.join(" ").trim();
  const promptBlocks = matched.map((m) => m.universalPrompt);
  if (extraText) {
    promptBlocks.push(`[USER DETAILS]: ${extraText}`);
  }
  const combinedUniversalPrompt = promptBlocks.join("\n\n");

  const mergedEnhance = matched.reduce<{
    autoColor?: boolean;
    deblur?: boolean;
    denoise?: boolean;
  }>((acc, m) => {
    if (!m.localPlan.enhance) return acc;
    return {
      autoColor: acc.autoColor || m.localPlan.enhance.autoColor,
      deblur: acc.deblur || m.localPlan.enhance.deblur,
      denoise: acc.denoise || m.localPlan.enhance.denoise,
    };
  }, {});

  const mergedOptions = matched.reduce(
    (acc, m) => ({ ...acc, ...(m.localPlan.optionsPatch || {}) }),
    {}
  );

  const smartCrop = matched.find((m) => m.localPlan.smartCrop)?.localPlan
    .smartCrop;
  const scanDoc = matched.some((m) => m.localPlan.scanDoc);
  const names = matched.map((m) => m.command).join(" + ");

  if (imageCount === 0) {
    return {
      matched,
      extraText,
      combinedUniversalPrompt,
      mergedPlan: {
        reply: `Prepared ${names} universal prompt! Upload or capture a photo to execute it locally or open it in your AI account.`,
        needsFiles: true,
      },
    };
  }

  return {
    matched,
    extraText,
    combinedUniversalPrompt,
    mergedPlan: {
      reply: `Executed ${names} locally on your image(s). Use the buttons below to copy the universal prompt or continue in Gemini, ChatGPT, Claude, Qwen, DeepSeek, Meta AI, or Grok.`,
      smartCrop,
      enhance: Object.keys(mergedEnhance).length > 0 ? mergedEnhance : undefined,
      scanDoc,
      optionsPatch:
        Object.keys(mergedOptions).length > 0 ? mergedOptions : undefined,
      runProcess: true,
      suggestConnectGemini: true,
    },
  };
}
