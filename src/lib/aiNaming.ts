/**
 * On-device AI alt-text and SEO filename generator.
 * Uses Chrome's built-in Prompt API (LanguageModel) when available and falls back
 * gracefully to deterministic, privacy-preserving local heuristics.
 */

export interface AiMetadataSuggestion {
  slug: string;
  altText: string;
  source: "on-device-ai" | "heuristic";
}

interface LanguageModelSession {
  prompt: (
    input:
      | string
      | Array<{
          role: "user" | "system";
          content: Array<{ type: "text" | "image"; value: string | Blob }>;
        }>
  ) => Promise<string>;
  destroy?: () => void;
}

interface LanguageModelGlobal {
  availability?: (opts?: unknown) => Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  create?: (opts?: unknown) => Promise<LanguageModelSession>;
}

export function isOnDeviceAiSupported(): boolean {
  return (
    typeof globalThis !== "undefined" &&
    "LanguageModel" in globalThis &&
    typeof (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel?.create ===
      "function"
  );
}

function heuristicSuggestion(fileName: string, width?: number, height?: number): AiMetadataSuggestion {
  const base = fileName.replace(/\.[^/.]+$/, "");
  const cleaned = base
    .replace(/[_-]+/g, " ")
    .replace(/\b(IMG|DSC|PXL|Screenshot|Reduced)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const words = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);

  const slug = words.length > 0 ? words.slice(0, 6).join("-") : "optimized-image";
  const dims = width && height ? ` (${width}x${height})` : "";
  const altText =
    cleaned.length > 2
      ? `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}${dims}`
      : `Optimized image${dims}`;

  return { slug, altText, source: "heuristic" };
}

export async function generateSmartNameAndAlt(
  fileOrBlob: Blob,
  fileName: string,
  width?: number,
  height?: number
): Promise<AiMetadataSuggestion> {
  if (isOnDeviceAiSupported()) {
    try {
      const lm = (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel!;
      const availability = lm.availability ? await lm.availability() : "available";
      if (availability === "available" && lm.create) {
        const session = await lm.create({
          expectedInputs: [{ type: "image" }],
        });
        try {
          const raw = await session.prompt([
            {
              role: "user",
              content: [
                {
                  type: "text",
                  value:
                    'Return JSON with two keys: "slug" (3-6 lowercase hyphenated words for an SEO filename, no extension) and "altText" (concise accessible alt description under 120 chars).',
                },
                { type: "image", value: fileOrBlob },
              ],
            },
          ]);
          const jsonMatch = raw.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]) as {
              slug?: string;
              altText?: string;
            };
            if (parsed.slug && parsed.altText) {
              return {
                slug: parsed.slug
                  .toLowerCase()
                  .replace(/[^a-z0-9-]+/g, "-")
                  .replace(/^-|-$/g, ""),
                altText: parsed.altText.trim(),
                source: "on-device-ai",
              };
            }
          }
        } finally {
          session.destroy?.();
        }
      }
    } catch {
      // Fall back to heuristic below
    }
  }

  return heuristicSuggestion(fileName, width, height);
}
