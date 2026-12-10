import type { StudioAgentPlan } from "@/lib/studioAgent";

export type AiProviderId =
  | "gemini"
  | "openai"
  | "claude"
  | "qwen"
  | "deepseek"
  | "openrouter";

export interface AiProviderInfo {
  id: AiProviderId;
  name: string;
  shortName: string;
  keyUrl: string;
  placeholder: string;
  supportsVision: boolean;
  supportsImageEdit: boolean;
  defaultModel: string;
  note: string;
}

export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: "gemini",
    name: "Google Gemini + Nano Banana",
    shortName: "Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    placeholder: "AIza...",
    supportsVision: true,
    supportsImageEdit: true,
    defaultModel: "gemini-2.5-flash",
    note: "Free tier + Nano Banana image repair",
  },
  {
    id: "openai",
    name: "OpenAI ChatGPT + GPT Image",
    shortName: "ChatGPT",
    keyUrl: "https://platform.openai.com/api-keys",
    placeholder: "sk-...",
    supportsVision: true,
    supportsImageEdit: true,
    defaultModel: "gpt-4o-mini",
    note: "GPT-4o vision + GPT Image editing",
  },
  {
    id: "claude",
    name: "Anthropic Claude",
    shortName: "Claude",
    keyUrl: "https://console.anthropic.com/settings/keys",
    placeholder: "sk-ant-...",
    supportsVision: true,
    supportsImageEdit: false,
    defaultModel: "claude-3-5-haiku-latest",
    note: "Vision planning + local DSP editing",
  },
  {
    id: "qwen",
    name: "Alibaba Qwen",
    shortName: "Qwen",
    keyUrl: "https://dashscope.console.aliyun.com/apiKey",
    placeholder: "sk-...",
    supportsVision: true,
    supportsImageEdit: false,
    defaultModel: "qwen-vl-plus",
    note: "Multilingual Qwen-VL + local DSP",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    shortName: "DeepSeek",
    keyUrl: "https://platform.deepseek.com/api_keys",
    placeholder: "sk-...",
    supportsVision: false,
    supportsImageEdit: false,
    defaultModel: "deepseek-chat",
    note: "Fast reasoning + local DSP",
  },
  {
    id: "openrouter",
    name: "OpenRouter (All Models)",
    shortName: "OpenRouter",
    keyUrl: "https://openrouter.ai/keys",
    placeholder: "sk-or-...",
    supportsVision: true,
    supportsImageEdit: false,
    defaultModel: "google/gemini-2.5-flash",
    note: "1 key for Claude, GPT, Qwen, DeepSeek",
  },
];

const PROVIDER_STORAGE = "imageprox_ai_provider";
const KEYS_STORAGE = "imageprox_ai_keys";
const LEGACY_GEMINI_KEY = "imageprox_gemini_api_key";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_IMAGE_MODEL = "gemini-2.5-flash-image";

export function getProviderInfo(id: AiProviderId): AiProviderInfo {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0];
}

export function getActiveProviderId(): AiProviderId {
  try {
    const raw = localStorage.getItem(PROVIDER_STORAGE) as AiProviderId | null;
    if (raw && AI_PROVIDERS.some((p) => p.id === raw)) return raw;
  } catch {
    // ignore
  }
  return "gemini";
}

export function setActiveProviderId(id: AiProviderId): void {
  try {
    localStorage.setItem(PROVIDER_STORAGE, id);
  } catch {
    // ignore
  }
}

function loadKeysMap(): Partial<Record<AiProviderId, string>> {
  const map: Partial<Record<AiProviderId, string>> = {};
  try {
    const raw = localStorage.getItem(KEYS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<AiProviderId, string>>;
      Object.assign(map, parsed);
    }
    const legacy = localStorage.getItem(LEGACY_GEMINI_KEY)?.trim();
    if (legacy && !map.gemini) {
      map.gemini = legacy;
    }
  } catch {
    // ignore
  }
  return map;
}

export function getProviderApiKey(provider: AiProviderId): string {
  return loadKeysMap()[provider]?.trim() || "";
}

export function setProviderApiKey(provider: AiProviderId, key: string): void {
  try {
    const map = loadKeysMap();
    const trimmed = key.trim();
    if (trimmed) {
      map[provider] = trimmed;
    } else {
      delete map[provider];
    }
    localStorage.setItem(KEYS_STORAGE, JSON.stringify(map));
    if (provider === "gemini") {
      if (trimmed) localStorage.setItem(LEGACY_GEMINI_KEY, trimmed);
      else localStorage.removeItem(LEGACY_GEMINI_KEY);
    }
  } catch {
    // ignore
  }
}

export function clearProviderApiKey(provider: AiProviderId): void {
  setProviderApiKey(provider, "");
}

export function getActiveProviderAuth(): {
  provider: AiProviderId;
  apiKey: string;
} | null {
  const active = getActiveProviderId();
  const key = getProviderApiKey(active);
  if (key.length > 8) return { provider: active, apiKey: key };

  for (const p of AI_PROVIDERS) {
    const fallbackKey = getProviderApiKey(p.id);
    if (fallbackKey.length > 8) return { provider: p.id, apiKey: fallbackKey };
  }
  return null;
}

async function fileToDownscaledBase64(
  file: File,
  maxDim = 1024
): Promise<{ data: string; mimeType: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Image load failed"));
      img.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDim / Math.max(w, h, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const mimeType = file.type === "image/png" ? "image/png" : "image/jpeg";
    const dataUrl = canvas.toDataURL(mimeType, 0.9);
    return { data: dataUrl.split(",")[1] || "", mimeType };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function buildPlannerPrompt(
  prompt: string,
  imageCount: number,
  convertedCount: number
): string {
  return `You are ProxBot AI inside ImageProx (a client-side image optimizer & studio).
Images loaded: ${imageCount}. Processed results: ${convertedCount}.
User request (in English): "${prompt}"

Return ONLY a valid JSON object matching this schema:
{
  "reply": "Short friendly explanation of what you are executing (1-2 sentences)",
  "nanoBananaPrompt": "If the user wants generative image editing, restoration of damaged/torn/blurry/dark photos, glare/shadow removal, background removal/replacement, or studio relighting, write a clear editing prompt; otherwise null",
  "smartCrop": "square" | "portrait" | "landscape" | "story" | null,
  "enhance": { "autoColor": boolean, "deblur": boolean, "denoise": boolean } | null,
  "scanDoc": boolean,
  "optionsPatch": {
    "outputFormat": "image/webp" | "image/jpeg" | "image/png" | "image/avif" | null,
    "maxSizeMB": number | null,
    "maxWidthOrHeight": number | null,
    "keepExif": boolean | null
  },
  "runProcess": boolean,
  "exportAction": "pdf" | "pptx" | "download" | "none",
  "needsClarification": boolean,
  "quickReplies": string[]
}

Rules:
- If the user asks to make a selfie a profile picture: set smartCrop="square", enhance={autoColor:true,deblur:true,denoise:false}, nanoBananaPrompt="Enhance portrait lighting, natural skin clarity, and subtle studio bokeh while preserving exact facial identity", optionsPatch={outputFormat:"image/webp", maxWidthOrHeight:1024, maxSizeMB:0.5, keepExif:false}, runProcess=true.
- If the user asks to restore/fix a damaged, blurry, scratched, dark, or noisy photo: set enhance={autoColor:true,deblur:true,denoise:true}, nanoBananaPrompt with a detailed restoration instruction, and runProcess=true.
- Set needsClarification=false whenever you can reasonably execute immediately.`;
}

function parsePlanJson(raw: string): StudioAgentPlan | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  const parsed = JSON.parse(match[0]) as {
    reply?: string;
    nanoBananaPrompt?: string | null;
    smartCrop?: StudioAgentPlan["smartCrop"] | null;
    enhance?: StudioAgentPlan["enhance"] | null;
    scanDoc?: boolean;
    optionsPatch?: {
      outputFormat?: "image/webp" | "image/jpeg" | "image/png" | "image/avif" | null;
      maxSizeMB?: number | null;
      maxWidthOrHeight?: number | null;
      keepExif?: boolean | null;
    };
    runProcess?: boolean;
    exportAction?: StudioAgentPlan["exportAction"];
    needsClarification?: boolean;
    quickReplies?: string[];
  };

  const patch: StudioAgentPlan["optionsPatch"] = {};
  if (parsed.optionsPatch?.outputFormat) {
    patch.outputFormat = parsed.optionsPatch.outputFormat;
  }
  if (typeof parsed.optionsPatch?.maxSizeMB === "number") {
    patch.maxSizeMB = parsed.optionsPatch.maxSizeMB;
  }
  if (typeof parsed.optionsPatch?.maxWidthOrHeight === "number") {
    patch.maxWidthOrHeight = parsed.optionsPatch.maxWidthOrHeight;
  }
  if (typeof parsed.optionsPatch?.keepExif === "boolean") {
    patch.keepExif = parsed.optionsPatch.keepExif;
  }

  return {
    reply: parsed.reply || "Executing your request...",
    nanoBananaPrompt: parsed.nanoBananaPrompt || undefined,
    smartCrop: parsed.smartCrop ?? undefined,
    enhance: parsed.enhance ?? undefined,
    scanDoc: parsed.scanDoc ?? false,
    optionsPatch: Object.keys(patch).length > 0 ? patch : undefined,
    runProcess: parsed.runProcess ?? !parsed.needsClarification,
    exportAction: parsed.exportAction ?? "none",
    needsClarification: parsed.needsClarification ?? false,
    quickReplies: parsed.quickReplies,
  };
}

export async function verifyProviderKey(
  provider: AiProviderId,
  apiKey: string
): Promise<boolean> {
  const key = apiKey.trim();
  if (key.length < 8) return false;

  try {
    if (provider === "gemini") {
      const res = await fetch(
        `${GEMINI_API_BASE}/gemini-2.5-flash?key=${encodeURIComponent(key)}`
      );
      return res.ok;
    }
    if (provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    }
    if (provider === "deepseek") {
      const res = await fetch("https://api.deepseek.com/models", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    }
    if (provider === "openrouter") {
      const res = await fetch("https://openrouter.ai/api/v1/auth/key", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    }
    if (provider === "claude") {
      const res = await fetch("https://api.anthropic.com/v1/models", {
        headers: {
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
      });
      return res.ok;
    }
    if (provider === "qwen") {
      const res = await fetch(
        "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models",
        { headers: { Authorization: `Bearer ${key}` } }
      );
      return res.ok;
    }
  } catch {
    return false;
  }
  return false;
}

const OPENAI_COMPAT_ENDPOINTS: Record<
  "openai" | "qwen" | "deepseek" | "openrouter",
  string
> = {
  openai: "https://api.openai.com/v1/chat/completions",
  qwen: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
  deepseek: "https://api.deepseek.com/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
};

export async function planWithProvider(
  provider: AiProviderId,
  prompt: string,
  context: { imageCount: number; convertedCount: number; firstFile?: File },
  apiKey: string
): Promise<StudioAgentPlan | null> {
  const info = getProviderInfo(provider);
  const plannerText = buildPlannerPrompt(
    prompt,
    context.imageCount,
    context.convertedCount
  );

  try {
    if (provider === "gemini") {
      const parts: Array<Record<string, unknown>> = [{ text: plannerText }];
      if (context.firstFile) {
        const img = await fileToDownscaledBase64(context.firstFile, 768);
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }
      const res = await fetch(
        `${GEMINI_API_BASE}/${info.defaultModel}:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2,
            },
          }),
        }
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? parsePlanJson(text) : null;
    }

    if (provider === "claude") {
      const content: Array<Record<string, unknown>> = [];
      if (context.firstFile) {
        const img = await fileToDownscaledBase64(context.firstFile, 768);
        content.push({
          type: "image",
          source: {
            type: "base64",
            media_type: img.mimeType,
            data: img.data,
          },
        });
      }
      content.push({ type: "text", text: plannerText });

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: info.defaultModel,
          max_tokens: 700,
          messages: [{ role: "user", content }],
        }),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const text = json.content?.find((c) => c.type === "text")?.text;
      return text ? parsePlanJson(text) : null;
    }

    // OpenAI-compatible providers: OpenAI, Qwen, DeepSeek, OpenRouter
    const endpoint = OPENAI_COMPAT_ENDPOINTS[provider];
    const messageContent: Array<Record<string, unknown>> | string =
      info.supportsVision && context.firstFile
        ? [
            { type: "text", text: plannerText },
            await (async () => {
              const img = await fileToDownscaledBase64(context.firstFile!, 768);
              return {
                type: "image_url",
                image_url: { url: `data:${img.mimeType};base64,${img.data}` },
              };
            })(),
          ]
        : plannerText;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    };
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = window.location.origin;
      headers["X-Title"] = "ImageProx";
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: info.defaultModel,
        temperature: 0.2,
        messages: [{ role: "user", content: messageContent }],
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content;
    return text ? parsePlanJson(text) : null;
  } catch {
    return null;
  }
}

/**
 * Performs generative image editing/restoration when the selected provider
 * supports image output (Gemini Nano Banana or OpenAI GPT Image).
 */
export async function editImageWithProvider(
  provider: AiProviderId,
  file: File,
  instruction: string,
  apiKey: string
): Promise<File> {
  if (provider === "gemini") {
    const imgData = await fileToDownscaledBase64(file, 1536);
    const res = await fetch(
      `${GEMINI_API_BASE}/${GEMINI_IMAGE_MODEL}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: instruction },
                { inlineData: { mimeType: imgData.mimeType, data: imgData.data } },
              ],
            },
          ],
          generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini image edit failed (${res.status})`);
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
        };
      }>;
    };
    const imagePart = json.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data
    );
    if (!imagePart?.inlineData?.data) {
      throw new Error("Nano Banana did not return an edited image");
    }
    const outMime = imagePart.inlineData.mimeType || "image/png";
    const binary = atob(imagePart.inlineData.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const base = file.name.replace(/\.[^/.]+$/, "");
    const ext = outMime.includes("jpeg") ? "jpg" : outMime.includes("webp") ? "webp" : "png";
    return new File([bytes], `${base}-ai.${ext}`, {
      type: outMime,
      lastModified: Date.now(),
    });
  }

  if (provider === "openai") {
    const form = new FormData();
    form.append("model", "gpt-image-1");
    form.append("image", file);
    form.append("prompt", instruction);

    const res = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
    if (!res.ok) throw new Error(`OpenAI image edit failed (${res.status})`);
    const json = (await res.json()) as {
      data?: Array<{ b64_json?: string }>;
    };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) throw new Error("OpenAI did not return an edited image");
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const base = file.name.replace(/\.[^/.]+$/, "");
    return new File([bytes], `${base}-ai.png`, {
      type: "image/png",
      lastModified: Date.now(),
    });
  }

  throw new Error(`Provider ${provider} does not support generative image output`);
}
