import type { StudioAgentPlan } from "@/lib/studioAgent";

const TOKEN_KEY = "imageprox_google_gemini_token";
const EXPIRY_KEY = "imageprox_google_gemini_expiry";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
function getSelectedGeminiTextModel(): string {
  try {
    return (
      localStorage.getItem("imageprox_byok_model_gemini")?.trim() ||
      "gemini-4-hydrogen"
    );
  } catch {
    return "gemini-4-hydrogen";
  }
}
const NANO_BANANA_MODEL = "gemini-2.5-flash-image";

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}

interface GoogleAccountsWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          callback: (resp: GoogleTokenResponse) => void;
          error_callback?: (err: { type?: string }) => void;
        }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
      };
    };
  };
}

export function getGoogleClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || "";
}

export function getGoogleGeminiAccessToken(): string {
  try {
    const token = sessionStorage.getItem(TOKEN_KEY) || "";
    const expiry = Number(sessionStorage.getItem(EXPIRY_KEY) || "0");
    if (!token || Date.now() > expiry) {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(EXPIRY_KEY);
      return "";
    }
    return token;
  } catch {
    return "";
  }
}

export function isGoogleGeminiConnected(): boolean {
  return getGoogleGeminiAccessToken().length > 10;
}

export function disconnectGoogleGemini(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EXPIRY_KEY);
  } catch {
    // ignore
  }
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if ((window as GoogleAccountsWindow).google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error("Failed to load Google Identity Services"));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

/**
 * Opens Google's official OAuth permission prompt to link the user's Gemini access.
 * Requires VITE_GOOGLE_CLIENT_ID to be configured.
 */
export async function signInWithGoogleForGemini(): Promise<string> {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error("MISSING_CLIENT_ID");
  }

  await loadGoogleIdentityScript();
  const oauth2 = (window as GoogleAccountsWindow).google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error("Google OAuth unavailable");
  }

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope:
        "https://www.googleapis.com/auth/generative-language.retriever https://www.googleapis.com/auth/cloud-platform",
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || "Authorization cancelled"));
          return;
        }
        const ttlMs = ((resp.expires_in ?? 3500) - 60) * 1000;
        try {
          sessionStorage.setItem(TOKEN_KEY, resp.access_token);
          sessionStorage.setItem(EXPIRY_KEY, String(Date.now() + ttlMs));
        } catch {
          // ignore
        }
        resolve(resp.access_token);
      },
      error_callback: () => reject(new Error("Authorization cancelled")),
    });

    client.requestAccessToken({ prompt: "consent" });
  });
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

export async function planWithGoogleGemini(
  prompt: string,
  context: { imageCount: number; convertedCount: number; firstFile?: File }
): Promise<StudioAgentPlan | null> {
  const token = getGoogleGeminiAccessToken();
  if (!token) return null;

  try {
    const parts: Array<Record<string, unknown>> = [
      {
        text: `You are ProxBot AI inside ImageProx.
Images loaded: ${context.imageCount}. Processed results: ${context.convertedCount}.
User request: "${prompt}"

Return ONLY valid JSON:
{
  "reply": "Short friendly explanation (1-2 sentences)",
  "nanoBananaPrompt": "Editing/restoration prompt if generative editing is needed, else null",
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
}`,
      },
    ];

    if (context.firstFile) {
      const img = await fileToDownscaledBase64(context.firstFile, 768);
      parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
    }

    const res = await fetch(`${GEMINI_API_BASE}/${encodeURIComponent(getSelectedGeminiTextModel())}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });

    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;

    const parsed = JSON.parse(raw) as {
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
      reply: parsed.reply || "Executed with Gemini.",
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

export async function editImageWithGoogleGemini(
  file: File,
  instruction: string
): Promise<File> {
  const token = getGoogleGeminiAccessToken();
  if (!token) throw new Error("Gemini not connected");

  const imgData = await fileToDownscaledBase64(file, 1536);
  const res = await fetch(`${GEMINI_API_BASE}/${NANO_BANANA_MODEL}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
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
  });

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
    throw new Error("No edited image returned");
  }

  const outMime = imagePart.inlineData.mimeType || "image/png";
  const binary = atob(imagePart.inlineData.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const base = file.name.replace(/\.[^/.]+$/, "");
  const ext = outMime.includes("jpeg") ? "jpg" : outMime.includes("webp") ? "webp" : "png";
  return new File([bytes], `${base}-gemini.${ext}`, {
    type: outMime,
    lastModified: Date.now(),
  });
}
