/**
 * 100% client-side, zero-API-key translator:
 * 1. Uses Chrome's built-in on-device Translator API when available.
 * 2. Falls back to free, headless CORS-enabled translation endpoint (no key).
 * 3. Fails gracefully offline by returning the original text.
 */

interface BrowserTranslatorInstance {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
}

interface BrowserTranslatorGlobal {
  availability?: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
  }) => Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  create?: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
  }) => Promise<BrowserTranslatorInstance>;
}

function normalizeLang(lang: string): string {
  const lower = (lang || "en").trim().toLowerCase();
  if (lower.startsWith("zh")) return "zh-CN";
  return lower.split("-")[0] || "en";
}

const translationCache = new Map<string, string>();

export async function translateText(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return text;

  const src = normalizeLang(sourceLang);
  const dst = normalizeLang(targetLang);
  if (src === dst) return text;

  const cacheKey = `${src}|${dst}|${trimmed}`;
  const cached = translationCache.get(cacheKey);
  if (cached) return cached;

  // 1. Try Chrome's built-in on-device Translator API (100% local)
  try {
    const T = (globalThis as { Translator?: BrowserTranslatorGlobal })
      .Translator;
    if (T?.create) {
      const avail = T.availability
        ? await T.availability({ sourceLanguage: src, targetLanguage: dst })
        : "available";
      if (avail === "available") {
        const instance = await T.create({
          sourceLanguage: src,
          targetLanguage: dst,
        });
        try {
          const out = await instance.translate(trimmed);
          if (out) {
            translationCache.set(cacheKey, out);
            return out;
          }
        } finally {
          instance.destroy?.();
        }
      }
    }
  } catch {
    // Fall through to headless endpoint
  }

  // 2. Headless, free, no-API-key CORS endpoint
  try {
    const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      src === "auto" ? "auto" : src
    )}&tl=${encodeURIComponent(dst)}&dt=t&q=${encodeURIComponent(trimmed)}`;
    const res = await fetch(endpoint);
    if (res.ok) {
      const data = (await res.json()) as unknown;
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = (data[0] as unknown[][])
          .map((seg) => (typeof seg?.[0] === "string" ? seg[0] : ""))
          .join("")
          .trim();
        if (translated) {
          translationCache.set(cacheKey, translated);
          return translated;
        }
      }
    }
  } catch {
    // Offline or blocked: return original text gracefully
  }

  return text;
}
