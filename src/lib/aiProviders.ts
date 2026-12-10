import type { StudioAgentPlan } from "@/lib/studioAgent";
import {
  vaultDeleteSecret,
  vaultGetSecret,
  vaultHasSecret,
  vaultSetSecret,
} from "@/lib/secureVault";

export type ByokProviderId =
  | "gemini"
  | "openai"
  | "claude"
  | "qwen"
  | "deepseek"
  | "grok"
  | "custom";

export interface ByokProviderInfo {
  id: ByokProviderId;
  name: string;
  shortName: string;
  keyUrl: string;
  placeholder: string;
  supportsVision: boolean;
  supportsImageEdit: boolean;
  defaultModel: string;
  endpoint: string;
  tierLabel: string;
  isFreeTier: boolean;
  steps: [string, string, string];
}

export const BYOK_PROVIDERS: ByokProviderInfo[] = [
  {
    id: "gemini",
    name: "Google Gemini + Nano Banana",
    shortName: "Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    placeholder: "AIza...",
    supportsVision: true,
    supportsImageEdit: true,
    defaultModel: "gemini-4-hydrogen",
    endpoint:
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent",
    tierLabel: "Free tier available",
    isFreeTier: true,
    steps: [
      "Open Google AI Studio and sign in with Google.",
      "Click 'Create API key' (free tier included).",
      "Copy the key (AIza...) and click Encrypt below.",
    ],
  },
  {
    id: "openai",
    name: "OpenAI ChatGPT",
    shortName: "ChatGPT",
    keyUrl: "https://platform.openai.com/api-keys",
    placeholder: "sk-...",
    supportsVision: true,
    supportsImageEdit: true,
    defaultModel: "gpt-4o-mini",
    endpoint: "https://api.openai.com/v1/chat/completions",
    tierLabel: "Paid API credits",
    isFreeTier: false,
    steps: [
      "Open OpenAI Platform API Keys (billing required).",
      "Click '+ Create new secret key'.",
      "Copy the key (sk-...) and click Encrypt below.",
    ],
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
    endpoint: "https://api.anthropic.com/v1/messages",
    tierLabel: "Paid API credits",
    isFreeTier: false,
    steps: [
      "Open Anthropic Console → API Keys.",
      "Click 'Create Key' (requires API credits).",
      "Copy the key (sk-ant-...) and click Encrypt below.",
    ],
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
    endpoint:
      "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
    tierLabel: "Free starter quota",
    isFreeTier: true,
    steps: [
      "Open Alibaba Cloud Model Studio (DashScope).",
      "Create a new API-KEY (free starter tokens).",
      "Copy the key (sk-...) and click Encrypt below.",
    ],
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
    endpoint: "https://api.deepseek.com/chat/completions",
    tierLabel: "Low-cost pay-as-you-go",
    isFreeTier: false,
    steps: [
      "Open DeepSeek Platform → API keys.",
      "Click 'Create new API key' (top up $1+).",
      "Copy the key (sk-...) and click Encrypt below.",
    ],
  },
  {
    id: "grok",
    name: "xAI Grok",
    shortName: "Grok",
    keyUrl: "https://console.x.ai/",
    placeholder: "xai-...",
    supportsVision: true,
    supportsImageEdit: false,
    defaultModel: "grok-2-vision-1212",
    endpoint: "https://api.x.ai/v1/chat/completions",
    tierLabel: "Paid / starter credits",
    isFreeTier: false,
    steps: [
      "Open xAI Console and sign in.",
      "Go to API Keys and click 'Create API key'.",
      "Copy the key (xai-...) and click Encrypt below.",
    ],
  },
  {
    id: "custom",
    name: "Custom AI Endpoint",
    shortName: "Custom AI",
    keyUrl: "",
    placeholder: "sk-... (API Key)",
    supportsVision: true,
    supportsImageEdit: false,
    defaultModel: "",
    endpoint: "",
    tierLabel: "OpenAI-compatible / Custom",
    isFreeTier: true,
    steps: [
      "Enter your OpenAI-compatible chat/completions endpoint URL first.",
      "Enter or browse the model ID supported by your endpoint.",
      "Paste your API key and click Encrypt below.",
    ],
  },
];

const ACTIVE_BYOK_PROVIDER_KEY = "imageprox_active_byok_provider";
const BYOK_MODEL_PREFIX = "imageprox_byok_model_";
const CUSTOM_ENDPOINT_KEY = "imageprox_byok_custom_endpoint";

export function getCustomByokEndpoint(): string {
  try {
    return localStorage.getItem(CUSTOM_ENDPOINT_KEY)?.trim() || "";
  } catch {
    return "";
  }
}

export function setCustomByokEndpoint(url: string): void {
  try {
    const clean = url.trim();
    if (clean) localStorage.setItem(CUSTOM_ENDPOINT_KEY, clean);
    else localStorage.removeItem(CUSTOM_ENDPOINT_KEY);
  } catch {
    // ignore
  }
}

function normalizeCustomChatEndpoint(endpoint: string): string {
  const clean = endpoint.trim().replace(/\/+$/, "");
  if (!clean) return "";
  try {
    const u = new URL(clean);
    if (u.pathname === "/" || u.pathname === "") {
      u.pathname = "/v1/chat/completions";
      return u.toString();
    }
    if (!/\/(chat\/completions|responses)$/i.test(u.pathname)) {
      u.pathname = `${u.pathname.replace(/\/+$/, "")}/chat/completions`;
      return u.toString();
    }
    return u.toString();
  } catch {
    return clean;
  }
}

function resolveByokEndpoint(id: ByokProviderId): string {
  if (id === "custom") return normalizeCustomChatEndpoint(getCustomByokEndpoint());
  return getByokProviderInfo(id).endpoint;
}

function deriveModelsUrl(endpoint: string): string {
  const clean = endpoint.trim().replace(/\/+$/, "");
  if (!clean) return "";
  try {
    const u = new URL(clean);
    if (/\/chat\/completions$/i.test(u.pathname)) {
      u.pathname = u.pathname.replace(/\/chat\/completions$/i, "/models");
      return u.toString();
    }
    if (/\/responses$/i.test(u.pathname)) {
      u.pathname = u.pathname.replace(/\/responses$/i, "/models");
      return u.toString();
    }
    if (u.pathname === "/" || u.pathname === "") {
      u.pathname = "/v1/models";
      return u.toString();
    }
    u.pathname = `${u.pathname.replace(/\/+$/, "")}/models`;
    return u.toString();
  } catch {
    return "";
  }
}

const corsBlockedHosts = new Set<string>(["integrate.api.nvidia.com"]);

async function callViaCorsProxy(url: string, init?: RequestInit): Promise<Response> {
  const headersRecord: Record<string, string> = {};
  if (init?.headers) {
    new Headers(init.headers).forEach((v, k) => {
      headersRecord[k] = v;
    });
  }
  return fetch("/api/ai-proxy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      method: init?.method || "GET",
      headers: headersRecord,
      body: typeof init?.body === "string" ? init.body : undefined,
    }),
  });
}

async function fetchWithCorsFallback(
  url: string,
  init?: RequestInit
): Promise<Response> {
  let hostname = "";
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    // ignore
  }

  if (
    typeof window !== "undefined" &&
    url.startsWith("https://") &&
    hostname &&
    corsBlockedHosts.has(hostname)
  ) {
    const proxyRes = await callViaCorsProxy(url, init);
    if (proxyRes.status !== 404) return proxyRes;
  }

  try {
    return await fetch(url, init);
  } catch (err) {
    if (
      typeof window !== "undefined" &&
      url.startsWith("https://") &&
      err instanceof TypeError
    ) {
      if (hostname) corsBlockedHosts.add(hostname);
      const proxyRes = await callViaCorsProxy(url, init);
      if (proxyRes.status !== 404) {
        return proxyRes;
      }
    }
    throw err;
  }
}

export interface AvailableModelInfo {
  id: string;
  displayName: string;
  description?: string;
  isFree?: boolean;
  supportsImageEdit?: boolean;
}

const CURATED_MODELS: Record<ByokProviderId, AvailableModelInfo[]> = {
  gemini: [
    {
      id: "gemini-4-hydrogen",
      displayName: "Gemini 4 Hydrogen",
      description: "Free-tier default NLU & vision model",
      isFree: true,
    },
    {
      id: "gemini-3.5-flash-lite",
      displayName: "Gemini 3.5 Flash-Lite",
      description: "Ultra-fast lightweight free-tier model",
      isFree: true,
    },
    {
      id: "gemini-3.8-flash",
      displayName: "Gemini 3.8 Flash",
      description: "Balanced reasoning & multimodal (free tier)",
      isFree: true,
    },
    {
      id: "gemini-2.5-flash-image",
      displayName: "Nano Banana (2.5 Flash Image)",
      description: "Image restoration & editing",
      isFree: true,
    },
  ],
  openai: [
    { id: "gpt-4o-mini", displayName: "GPT-4o mini", description: "Fast & low-cost" },
    { id: "gpt-4.1-mini", displayName: "GPT-4.1 mini", description: "Updated mini reasoning" },
    { id: "gpt-4o", displayName: "GPT-4o", description: "Full multimodal flagship" },
  ],
  claude: [
    { id: "claude-3-5-haiku-latest", displayName: "Claude 3.5 Haiku", description: "Fast & economical" },
    { id: "claude-3-5-sonnet-latest", displayName: "Claude 3.5 Sonnet", description: "Balanced vision & NLU" },
    { id: "claude-3-7-sonnet-latest", displayName: "Claude 3.7 Sonnet", description: "Advanced reasoning" },
  ],
  qwen: [
    { id: "qwen-plus", displayName: "Qwen Plus", description: "Free starter quota available", isFree: true },
    { id: "qwen-turbo", displayName: "Qwen Turbo", description: "Fast & lightweight", isFree: true },
    { id: "qwen-vl-max", displayName: "Qwen VL Max", description: "Vision-language model" },
  ],
  deepseek: [
    { id: "deepseek-chat", displayName: "DeepSeek Chat", description: "Fast general NLU" },
    { id: "deepseek-reasoner", displayName: "DeepSeek Reasoner", description: "Deep reasoning" },
  ],
  grok: [
    { id: "grok-3-mini", displayName: "Grok 3 Mini", description: "Fast & economical" },
    { id: "grok-3", displayName: "Grok 3", description: "Full flagship model" },
  ],
  custom: [],
};

export function getCuratedModels(id: ByokProviderId): AvailableModelInfo[] {
  return CURATED_MODELS[id] ?? [];
}

export function getSelectedByokModel(id: ByokProviderId): string {
  try {
    const saved = localStorage.getItem(`${BYOK_MODEL_PREFIX}${id}`)?.trim();
    if (saved) return saved;
  } catch {
    // ignore
  }
  return getByokProviderInfo(id).defaultModel;
}

export function setSelectedByokModel(id: ByokProviderId, modelId: string): void {
  try {
    const clean = modelId.trim();
    if (clean) localStorage.setItem(`${BYOK_MODEL_PREFIX}${id}`, clean);
    else localStorage.removeItem(`${BYOK_MODEL_PREFIX}${id}`);
  } catch {
    // ignore
  }
}

export async function fetchAvailableModels(
  id: ByokProviderId,
  candidateKey?: string
): Promise<{ models: AvailableModelInfo[]; live: boolean; error?: string }> {
  const fallback = getCuratedModels(id);
  const key = normalizeApiKey(
    candidateKey?.trim() || (await vaultGetSecret(`byok_${id}`))
  );
  if (key.length < 8) {
    return { models: fallback, live: false };
  }

  try {
    if (id === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
          key
        )}&pageSize=100`
      );
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return {
          models: fallback,
          live: false,
          error: errJson.error?.message || `HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          description?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      const liveModels: AvailableModelInfo[] = (data.models ?? [])
        .filter((m) =>
          (m.supportedGenerationMethods ?? []).includes("generateContent")
        )
        .map((m) => {
          const cleanId = (m.name || "").replace(/^models\//, "");
          const lower = cleanId.toLowerCase();
          const isFree =
            /hydrogen|flash|lite|nano|gemma/.test(lower) &&
            !/pro-preview|ultra/.test(lower);
          const supportsImageEdit = /image|nano-banana/.test(lower);
          return {
            id: cleanId,
            displayName: m.displayName || cleanId,
            description: m.description,
            isFree,
            supportsImageEdit,
          };
        })
        .filter((m) => Boolean(m.id))
        .sort((a, b) => {
          if (Boolean(a.isFree) !== Boolean(b.isFree)) return a.isFree ? -1 : 1;
          return a.id.localeCompare(b.id);
        });

      return liveModels.length > 0
        ? { models: liveModels, live: true }
        : { models: fallback, live: false };
    }

    if (id === "claude") {
      return { models: fallback, live: false };
    }

    const modelsUrl =
      id === "custom"
        ? deriveModelsUrl(getCustomByokEndpoint())
        : id === "openai"
        ? "https://api.openai.com/v1/models"
        : id === "deepseek"
        ? "https://api.deepseek.com/models"
        : id === "grok"
        ? "https://api.x.ai/v1/models"
        : "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models";

    if (!modelsUrl) {
      return { models: fallback, live: false };
    }

    const res = await fetchWithCorsFallback(modelsUrl, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) {
      return { models: fallback, live: false, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string }>;
    };
    const liveModels: AvailableModelInfo[] = (json.data ?? [])
      .map((m) => m.id?.trim() || "")
      .filter(
        (mid) =>
          Boolean(mid) &&
          !/embedding|whisper|tts|dall-e|moderation/i.test(mid)
      )
      .map((mid) => ({
        id: mid,
        displayName: mid,
        isFree: /mini|turbo|flash|free/i.test(mid),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    return liveModels.length > 0
      ? { models: liveModels, live: true }
      : { models: fallback, live: false };
  } catch (err) {
    return {
      models: fallback,
      live: false,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

export function getByokProviderInfo(id: ByokProviderId): ByokProviderInfo {
  return BYOK_PROVIDERS.find((p) => p.id === id) ?? BYOK_PROVIDERS[0];
}

export function getActiveByokProviderId(): ByokProviderId | null {
  try {
    const raw = localStorage.getItem(ACTIVE_BYOK_PROVIDER_KEY) as ByokProviderId | null;
    if (raw && BYOK_PROVIDERS.some((p) => p.id === raw) && vaultHasSecret(`byok_${raw}`)) {
      return raw;
    }
    for (const p of BYOK_PROVIDERS) {
      if (vaultHasSecret(`byok_${p.id}`)) return p.id;
    }
  } catch {
    // ignore
  }
  return null;
}

export function setActiveByokProviderId(id: ByokProviderId | null): void {
  try {
    if (id) localStorage.setItem(ACTIVE_BYOK_PROVIDER_KEY, id);
    else localStorage.removeItem(ACTIVE_BYOK_PROVIDER_KEY);
  } catch {
    // ignore
  }
}

export function hasByokKey(id: ByokProviderId): boolean {
  return vaultHasSecret(`byok_${id}`);
}

function normalizeApiKey(raw: string): string {
  return raw
    .trim()
    .replace(/^bearer\s+/i, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

export async function saveEncryptedByokKey(
  id: ByokProviderId,
  apiKey: string
): Promise<boolean> {
  const ok = await vaultSetSecret(`byok_${id}`, normalizeApiKey(apiKey));
  if (ok) setActiveByokProviderId(id);
  return ok;
}

export function removeEncryptedByokKey(id: ByokProviderId): void {
  vaultDeleteSecret(`byok_${id}`);
  try {
    localStorage.removeItem(`${BYOK_MODEL_PREFIX}${id}`);
  } catch {
    // ignore
  }
  if (getActiveByokProviderId() === null) {
    setActiveByokProviderId(null);
  }
}

export interface ByokTestResult {
  ok: boolean;
  message: string;
}

export async function testByokConnection(
  id: ByokProviderId,
  candidateKey?: string
): Promise<ByokTestResult> {
  const key = normalizeApiKey(
    candidateKey?.trim() || (await vaultGetSecret(`byok_${id}`))
  );
  if (key.length < 8) {
    return { ok: false, message: "No API key provided or saved." };
  }

  const info = getByokProviderInfo(id);
  const selectedModel = getSelectedByokModel(id);
  const endpoint = resolveByokEndpoint(id);
  if (id === "custom" && !/^https?:\/\/.+/i.test(endpoint)) {
    return {
      ok: false,
      message: "Enter a valid http(s) endpoint URL before testing.",
    };
  }
  if (
    id === "custom" &&
    /integrate\.api\.nvidia\.com/i.test(endpoint) &&
    !key.startsWith("nvapi-") &&
    !key.includes(".")
  ) {
    return {
      ok: false,
      message:
        "Saved/entered key does not start with 'nvapi-'. Click Clear, then paste an 'nvapi-...' key from build.nvidia.com (Get API Key).",
    };
  }
  if (!selectedModel) {
    return {
      ok: false,
      message: "Browse and select a model ID before testing.",
    };
  }
  try {
    if (id === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          selectedModel
        )}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Reply with OK" }] }],
          }),
        }
      );
      if (res.ok) {
        return {
          ok: true,
          message: `Connected to ${selectedModel} (NLU + Nano Banana ready).`,
        };
      }
      const errJson = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return {
        ok: false,
        message:
          errJson.error?.message || `Gemini returned HTTP ${res.status}`,
      };
    }

    if (id === "claude") {
      const res = await fetch(info.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: selectedModel,
          max_tokens: 16,
          messages: [{ role: "user", content: "Reply with OK" }],
        }),
      });
      if (res.ok) {
        return { ok: true, message: `Connected to ${selectedModel}.` };
      }
      return { ok: false, message: `Claude returned HTTP ${res.status}` };
    }

    const res = await fetchWithCorsFallback(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: selectedModel,
        max_tokens: 256,
        messages: [{ role: "user", content: "Reply with OK" }],
      }),
    });
    if (res.ok) {
      return { ok: true, message: `Connected to ${selectedModel}.` };
    }
    const errJson = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      message?: string;
      detail?: string;
    };
    const detail = errJson.error?.message || errJson.message || errJson.detail;
    const nvidiaHint =
      detail && /Missing dot delimiter/i.test(detail)
        ? " — Use an nvapi-... key from build.nvidia.com (not an NGC legacy key), without 'Bearer '."
        : "";
    return {
      ok: false,
      message: detail
        ? `${info.shortName} HTTP ${res.status}: ${detail}${nvidiaHint}`
        : res.status === 504
          ? `${info.shortName} HTTP 504: Model timed out on Vercel. Try a faster/smaller model (e.g. 8B, Mini, or Flash).`
          : `${info.shortName} returned HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error ? err.message : "Network/CORS error testing key.",
    };
  }
}

export async function verifyByokKeyDetailed(
  id: ByokProviderId,
  apiKey: string
): Promise<{ ok: boolean; reason?: string }> {
  const key = normalizeApiKey(apiKey);
  if (key.length < 8) {
    return { ok: false, reason: "API key is too short." };
  }

  try {
    if (id === "custom") {
      const chatEndpoint = resolveByokEndpoint("custom");
      if (!/^https?:\/\/.+/i.test(chatEndpoint)) {
        return { ok: false, reason: "Invalid endpoint URL." };
      }
      if (
        /integrate\.api\.nvidia\.com/i.test(chatEndpoint) &&
        !key.startsWith("nvapi-") &&
        !key.includes(".")
      ) {
        return {
          ok: false,
          reason:
            "NVIDIA NIM requires an 'nvapi-...' key from build.nvidia.com (View Code -> Get API Key), not an NGC legacy key.",
        };
      }
      const modelsUrl = deriveModelsUrl(chatEndpoint);
      if (modelsUrl) {
        const modelsRes = await fetchWithCorsFallback(modelsUrl, {
          headers: { Authorization: `Bearer ${key}` },
        }).catch(() => null);
        if (modelsRes?.ok) return { ok: true };
        if (modelsRes && (modelsRes.status === 401 || modelsRes.status === 403)) {
          return {
            ok: false,
            reason: `Unauthorized (HTTP ${modelsRes.status}). Check your API key.`,
          };
        }
      }
      const selected = getSelectedByokModel("custom");
      if (!selected) {
        return {
          ok: false,
          reason:
            "Could not list /models from endpoint. Enter a Model ID or check CORS/API key.",
        };
      }
      const chatRes = await fetchWithCorsFallback(chatEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: selected,
          max_tokens: 8,
          messages: [{ role: "user", content: "Reply with OK" }],
        }),
      });
      if (chatRes.ok) return { ok: true };
      if (chatRes.status === 401 || chatRes.status === 403) {
        return {
          ok: false,
          reason: `Unauthorized (HTTP ${chatRes.status}). Check your API key.`,
        };
      }
      if (chatRes.status === 400 || chatRes.status === 404 || chatRes.status === 422) {
        // Auth succeeded & endpoint reachable, only model ID needs selection
        return { ok: true };
      }
      return { ok: false, reason: `Endpoint returned HTTP ${chatRes.status}.` };
    }

    const ok = await verifyByokKey(id, key);
    return ok ? { ok: true } : { ok: false, reason: "Key verification failed." };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    return {
      ok: false,
      reason: /failed to fetch|network|cors/i.test(msg)
        ? "Browser CORS blocked or endpoint unreachable (some APIs like integrate.api.nvidia.com block direct browser requests without a CORS proxy)."
        : msg,
    };
  }
}

export async function verifyByokKey(
  id: ByokProviderId,
  apiKey: string
): Promise<boolean> {
  const key = normalizeApiKey(apiKey);
  if (key.length < 8) return false;

  try {
    if (id === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
          key
        )}&pageSize=1`
      );
      return res.ok;
    }
    if (id === "openai") {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    }
    if (id === "deepseek") {
      const res = await fetch("https://api.deepseek.com/models", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    }
    if (id === "grok") {
      const res = await fetch("https://api.x.ai/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    }
    if (id === "qwen") {
      const res = await fetch(
        "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models",
        { headers: { Authorization: `Bearer ${key}` } }
      );
      return res.ok;
    }
    if (id === "claude") {
      const res = await fetch("https://api.anthropic.com/v1/models", {
        headers: {
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
      });
      return res.ok;
    }
    if (id === "custom") {
      const res = await verifyByokKeyDetailed("custom", key);
      return res.ok;
    }
  } catch {
    return false;
  }
  return false;
}

async function fileToDataUrl(file: File, maxDim = 768): Promise<string> {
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

function parsePlanJson(raw: string, label: string): StudioAgentPlan | null {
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
    reply: parsed.reply || `Executed with ${label}.`,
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

export async function planWithActiveByokProvider(
  prompt: string,
  context: { imageCount: number; convertedCount: number; firstFile?: File }
): Promise<StudioAgentPlan | null> {
  const providerId = getActiveByokProviderId();
  if (!providerId) return null;

  const key = await vaultGetSecret(`byok_${providerId}`);
  if (!key) return null;

  const info = getByokProviderInfo(providerId);
  const selectedModel = getSelectedByokModel(providerId);
  if (!selectedModel) return null;
  const plannerPrompt = `You are ProxBot AI inside ImageProx (client-side image optimizer & AI studio).
Images loaded: ${context.imageCount}. Processed results: ${context.convertedCount}.
User request: "${prompt}"

Rules:
- ALWAYS execute immediately (set needsClarification: false) whenever the user gives any concrete instruction, style, crop, restoration, or identity-lock prompt.
- If the user wants to restore, repair, fix damaged/scratched/torn/blurry/dark photos, lock identity, studio quality, relight, clean up, or remove background/glare: set "nanoBananaPrompt" to a rich, detailed image-editing/restoration instruction (preserving exact facial identity), set "enhance": {"autoColor":true,"deblur":true,"denoise":true}, and set "runProcess": false (unless the user explicitly asks to compress, reduce size, resize, or convert format).
- Return ONLY valid JSON matching:
{"reply":"string","nanoBananaPrompt":"string|null","smartCrop":"square"|"portrait"|"landscape"|"story"|null,"enhance":{"autoColor":boolean,"deblur":boolean,"denoise":boolean}|null,"scanDoc":boolean,"optionsPatch":{"outputFormat":"image/webp"|"image/jpeg"|"image/png"|"image/avif"|null,"maxSizeMB":number|null,"maxWidthOrHeight":number|null,"keepExif":boolean|null},"runProcess":boolean,"exportAction":"pdf"|"pptx"|"download"|"none","needsClarification":boolean,"quickReplies":string[]}`;

  try {
    if (providerId === "gemini") {
      const geminiModels = Array.from(
        new Set([
          selectedModel,
          "gemini-4-hydrogen",
          "gemini-3.5-flash-lite",
          "gemini-3.8-flash",
        ])
      );
      const baseParts: Array<Record<string, unknown>> = [{ text: plannerPrompt }];
      if (context.firstFile) {
        try {
          const dataUrl = await fileToDataUrl(context.firstFile, 768);
          const [meta, b64 = ""] = dataUrl.split(",");
          const mime = /data:([^;]+);/.exec(meta)?.[1] || "image/jpeg";
          baseParts.push({ inlineData: { mimeType: mime, data: b64 } });
        } catch {
          // Proceed with text-only if preview encoding fails
        }
      }

      for (const model of geminiModels) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
            key
          )}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: baseParts }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.2,
              },
            }),
          }
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        const parsed = text ? parsePlanJson(text, info.shortName) : null;
        if (parsed) return parsed;
      }
      return null;
    }

    if (providerId === "claude") {
      const content: Array<Record<string, unknown>> = [];
      if (context.firstFile) {
        const dataUrl = await fileToDataUrl(context.firstFile, 768);
        const [meta, b64 = ""] = dataUrl.split(",");
        const mime = /data:([^;]+);/.exec(meta)?.[1] || "image/jpeg";
        content.push({
          type: "image",
          source: { type: "base64", media_type: mime, data: b64 },
        });
      }
      content.push({ type: "text", text: plannerPrompt });

      const res = await fetch(info.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: selectedModel,
          max_tokens: 700,
          messages: [{ role: "user", content }],
        }),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const text = json.content?.find((c) => c.type === "text")?.text;
      return text ? parsePlanJson(text, info.shortName) : null;
    }

    const msgContent: Array<Record<string, unknown>> | string =
      info.supportsVision && context.firstFile
        ? [
            { type: "text", text: plannerPrompt },
            {
              type: "image_url",
              image_url: { url: await fileToDataUrl(context.firstFile, 768) },
            },
          ]
        : plannerPrompt;

    const endpoint = resolveByokEndpoint(providerId);
    if (!endpoint) return null;
    const sendChat = (content: Array<Record<string, unknown>> | string) =>
      fetchWithCorsFallback(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: selectedModel,
          temperature: 0.2,
          max_tokens: 1024,
          messages: [{ role: "user", content }],
        }),
      });

    let res = await sendChat(msgContent);
    if (!res.ok && Array.isArray(msgContent) && (res.status === 400 || res.status === 422)) {
      // Model may be text-only; retry without image_url
      res = await sendChat(plannerPrompt);
    }
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null; reasoning?: string | null } }>;
    };
    const text =
      json.choices?.[0]?.message?.content ||
      json.choices?.[0]?.message?.reasoning;
    return text ? parsePlanJson(text, info.shortName) : null;
  } catch {
    return null;
  }
}

export async function editImageWithGeminiByok(
  file: File,
  instruction: string
): Promise<File> {
  const key = await vaultGetSecret("byok_gemini");
  if (!key) throw new Error("Gemini key not configured");

  const dataUrl = await fileToDataUrl(file, 1536);
  const [meta, b64 = ""] = dataUrl.split(",");
  const mime = /data:([^;]+);/.exec(meta)?.[1] || "image/jpeg";

  const selectedModel = getSelectedByokModel("gemini");
  const discovered = await fetchAvailableModels("gemini", key);
  const liveImageModels = discovered.models
    .filter((m) => m.supportsImageEdit || /image|nano-banana/i.test(m.id))
    .map((m) => m.id);

  const candidateDefaults =
    liveImageModels.length > 0
      ? liveImageModels
      : ["gemini-3.1-flash-image-preview", "gemini-2.5-flash-image"];

  const modelsToTry = Array.from(
    new Set([
      ...(/image|nano-banana/i.test(selectedModel) ? [selectedModel] : []),
      ...candidateDefaults,
    ])
  );

  const errors: string[] = [];
  for (const model of modelsToTry) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        key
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
                { inlineData: { mimeType: mime, data: b64 } },
              ],
            },
          ],
          generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
        }),
      }
    );

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      const msg =
        errBody.error?.message || `${model} returned HTTP ${res.status}`;
      if (res.status === 429 || /quota|limit:\s*0|billing/i.test(msg)) {
        errors.unshift(
          `${model}: ${msg} (Note: Google AI Studio free-tier keys often have 0 quota for image generation; enable billing or copy the Universal Prompt to gemini.google.com.)`
        );
      } else {
        errors.push(`${model}: ${msg}`);
      }
      continue;
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            inlineData?: { data?: string; mimeType?: string };
          }>;
        };
      }>;
    };
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const imagePart = parts.find((p) => p.inlineData?.data);
    if (!imagePart?.inlineData?.data) {
      const textMsg = parts.find((p) => p.text)?.text;
      errors.push(
        textMsg
          ? `${model}: ${textMsg}`
          : `${model} did not return an edited image`
      );
      continue;
    }

    const outMime = imagePart.inlineData.mimeType || "image/png";
    const binary = atob(imagePart.inlineData.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const base = file.name.replace(/\.[^/.]+$/, "");
    const ext = outMime.includes("jpeg")
      ? "jpg"
      : outMime.includes("webp")
        ? "webp"
        : "png";
    return new File([bytes], `${base}-nanobanana.${ext}`, {
      type: outMime,
      lastModified: Date.now(),
    });
  }

  throw new Error(errors[0] || "Gemini image editing failed");
}

export async function editImageWithOpenAiByok(
  file: File,
  instruction: string
): Promise<File> {
  const key = await vaultGetSecret("byok_openai");
  if (!key) throw new Error("OpenAI key not configured");

  const form = new FormData();
  form.append("model", "gpt-image-1");
  form.append("image", file);
  form.append("prompt", instruction);

  const res = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  if (!res.ok) throw new Error(`OpenAI image edit failed (${res.status})`);
  const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) throw new Error("No edited image returned");

  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const base = file.name.replace(/\.[^/.]+$/, "");
  return new File([bytes], `${base}-gpt.png`, {
    type: "image/png",
    lastModified: Date.now(),
  });
}

/**
 * Uses the user's connected GenAI to distill a completed prompt into a concise
 * reusable Living Organism skill label.
 */
export async function synthesizeSkillLabelWithAi(
  prompt: string
): Promise<string | null> {
  const providerId = getActiveByokProviderId();
  if (!providerId) return null;
  const key = await vaultGetSecret(`byok_${providerId}`);
  if (!key) return null;
  const info = getByokProviderInfo(providerId);
  const selectedModel = getSelectedByokModel(providerId);
  if (!selectedModel) return null;

  const ask = `Summarize this image editing command into a 2-4 word skill title (no quotes, no punctuation): "${prompt.slice(
    0,
    200
  )}"`;

  try {
    if (providerId === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          selectedModel
        )}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: ask }] }],
          }),
        }
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return (
        json.candidates?.[0]?.content?.parts?.[0]?.text?.trim().slice(0, 32) ||
        null
      );
    }
    if (providerId === "claude") {
      const res = await fetch(info.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: selectedModel,
          max_tokens: 24,
          messages: [{ role: "user", content: ask }],
        }),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      return (
        json.content?.find((c) => c.type === "text")?.text?.trim().slice(0, 32) ||
        null
      );
    }

    const endpoint = resolveByokEndpoint(providerId);
    if (!endpoint) return null;
    const res = await fetchWithCorsFallback(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: selectedModel,
        max_tokens: 128,
        messages: [{ role: "user", content: ask }],
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content?.trim().slice(0, 32) || null;
  } catch {
    return null;
  }
}
