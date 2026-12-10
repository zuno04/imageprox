import type { StudioAgentPlan } from "@/lib/studioAgent";

export type ConnectedModelId =
  | "gemini"
  | "chatgpt"
  | "claude"
  | "qwen"
  | "deepseek"
  | "grok"
  | "meta";

export interface ConnectedModelOption {
  id: ConnectedModelId;
  label: string;
  model: string;
  supportsVision: boolean;
}

export const CONNECTED_AI_MODELS: ConnectedModelOption[] = [
  {
    id: "gemini",
    label: "Gemini",
    model: "google/gemini-2.5-flash",
    supportsVision: true,
  },
  {
    id: "chatgpt",
    label: "ChatGPT",
    model: "openai/gpt-4o-mini",
    supportsVision: true,
  },
  {
    id: "claude",
    label: "Claude",
    model: "anthropic/claude-3.5-haiku",
    supportsVision: true,
  },
  {
    id: "qwen",
    label: "Qwen",
    model: "qwen/qwen-2.5-vl-72b-instruct",
    supportsVision: true,
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    model: "deepseek/deepseek-chat",
    supportsVision: false,
  },
  {
    id: "grok",
    label: "Grok",
    model: "x-ai/grok-2-vision-1212",
    supportsVision: true,
  },
  {
    id: "meta",
    label: "Meta",
    model: "meta-llama/llama-3.2-11b-vision-instruct",
    supportsVision: true,
  },
];

const OAUTH_TOKEN_KEY = "imageprox_ai_oauth_token";
const OAUTH_VERIFIER_KEY = "imageprox_ai_oauth_verifier";
const SELECTED_MODEL_KEY = "imageprox_ai_selected_model";
const NANO_BANANA_OR_MODEL = "google/gemini-2.5-flash-image-preview";

export function getConnectedAiToken(): string {
  try {
    return localStorage.getItem(OAUTH_TOKEN_KEY)?.trim() || "";
  } catch {
    return "";
  }
}

export function isAiAccountConnected(): boolean {
  return getConnectedAiToken().length > 10;
}

export function disconnectAiAccount(): void {
  try {
    localStorage.removeItem(OAUTH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function getSelectedAiModelId(): ConnectedModelId {
  try {
    const val = localStorage.getItem(SELECTED_MODEL_KEY) as ConnectedModelId | null;
    if (val && CONNECTED_AI_MODELS.some((m) => m.id === val)) return val;
  } catch {
    // ignore
  }
  return "gemini";
}

export function setSelectedAiModelId(id: ConnectedModelId): void {
  try {
    localStorage.setItem(SELECTED_MODEL_KEY, id);
  } catch {
    // ignore
  }
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Starts standard OAuth 2.0 PKCE login — no API key ever requested from the user.
 */
export async function startAiOAuthLogin(): Promise<void> {
  const randomBytes = new Uint8Array(48);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);

  const hashBuffer = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );
  const challenge = base64UrlEncode(new Uint8Array(hashBuffer));

  try {
    sessionStorage.setItem(OAUTH_VERIFIER_KEY, verifier);
  } catch {
    // ignore
  }

  const callbackUrl = `${window.location.origin}${window.location.pathname}`;
  const authUrl = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(
    callbackUrl
  )}&code_challenge=${encodeURIComponent(
    challenge
  )}&code_challenge_method=S256`;

  window.location.assign(authUrl);
}

/**
 * Completes OAuth PKCE exchange when redirected back with ?code=...
 */
export async function handleAiOAuthCallbackIfPresent(): Promise<boolean> {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const verifier = sessionStorage.getItem(OAUTH_VERIFIER_KEY);
    if (!code || !verifier) return false;

    sessionStorage.removeItem(OAUTH_VERIFIER_KEY);

    const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
    window.history.replaceState({}, document.title, cleanUrl);

    const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        code_verifier: verifier,
        code_challenge_method: "S256",
      }),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { key?: string };
    if (!json.key) return false;

    localStorage.setItem(OAUTH_TOKEN_KEY, json.key);
    return true;
  } catch {
    return false;
  }
}

async function fileToDataUrl(file: File, maxDim = 1024): Promise<string> {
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
    const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
    return canvas.toDataURL(mime, 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function planWithConnectedAi(
  prompt: string,
  context: { imageCount: number; convertedCount: number; firstFile?: File }
): Promise<StudioAgentPlan | null> {
  const token = getConnectedAiToken();
  if (!token) return null;

  const modelInfo =
    CONNECTED_AI_MODELS.find((m) => m.id === getSelectedAiModelId()) ??
    CONNECTED_AI_MODELS[0];

  const systemPrompt = `You are ProxBot AI inside ImageProx (a client-side image optimizer & studio).
Images loaded: ${context.imageCount}. Processed results: ${context.convertedCount}.
Convert the user request into ONLY a valid JSON object matching:
{
  "reply": "Short friendly explanation (1-2 sentences)",
  "nanoBananaPrompt": "If the user wants generative photo repair, glare/background removal, studio lighting, or upscaling, write a clear editing instruction; otherwise null",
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
}`;

  try {
    const userContent: Array<Record<string, unknown>> | string =
      modelInfo.supportsVision && context.firstFile
        ? [
            { type: "text", text: prompt },
            {
              type: "image_url",
              image_url: { url: await fileToDataUrl(context.firstFile, 768) },
            },
          ]
        : prompt;

    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "HTTP-Referer": window.location.origin,
        "X-Title": "ImageProx",
      },
      body: JSON.stringify({
        model: modelInfo.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      }),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = json.choices?.[0]?.message?.content;
    const match = raw?.match(/\{[\s\S]*\}/);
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
    if (parsed.optionsPatch?.outputFormat) patch.outputFormat = parsed.optionsPatch.outputFormat;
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
      reply: parsed.reply || `Executed with ${modelInfo.label}.`,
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
  } catch {
    return null;
  }
}

/**
 * Generates an edited/restored image via Nano Banana (Gemini Flash Image)
 * using the user's OAuth-connected session.
 */
export async function editImageWithConnectedAi(
  file: File,
  instruction: string
): Promise<File> {
  const token = getConnectedAiToken();
  if (!token) throw new Error("Not connected");

  const dataUrl = await fileToDataUrl(file, 1536);
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "HTTP-Referer": window.location.origin,
      "X-Title": "ImageProx",
    },
    body: JSON.stringify({
      model: NANO_BANANA_OR_MODEL,
      modalities: ["image", "text"],
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: instruction },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) throw new Error(`Image edit failed (${res.status})`);
  const json = (await res.json()) as {
    choices?: Array<{
      message?: {
        images?: Array<{ image_url?: { url?: string } }>;
      };
    }>;
  };

  const outDataUrl = json.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  if (!outDataUrl || !outDataUrl.startsWith("data:image/")) {
    throw new Error("No edited image returned");
  }

  const outRes = await fetch(outDataUrl);
  const blob = await outRes.blob();
  const base = file.name.replace(/\.[^/.]+$/, "");
  const ext = blob.type.includes("jpeg") ? "jpg" : blob.type.includes("webp") ? "webp" : "png";
  return new File([blob], `${base}-ai.${ext}`, {
    type: blob.type || "image/png",
    lastModified: Date.now(),
  });
}
