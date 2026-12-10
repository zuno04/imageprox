export const config = {
  runtime: "edge",
};

interface ProxyPayload {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\]|.*\.local|.*\.internal)$/i;

function isSafeHttpsUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (PRIVATE_HOST_RE.test(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  }

  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  let payload: ProxyPayload;
  try {
    payload = (await req.json()) as ProxyPayload;
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const target = isSafeHttpsUrl(payload.url || "");
  if (!target) {
    return Response.json(
      { error: "Only public https:// endpoints are supported." },
      { status: 400 }
    );
  }

  const method = (payload.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return Response.json({ error: "Unsupported method" }, { status: 405 });
  }

  const forwardHeaders = new Headers();
  const rawHeaders = payload.headers ?? {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    const lower = k.toLowerCase();
    if (
      (lower === "authorization" ||
        lower === "content-type" ||
        lower === "accept") &&
      typeof v === "string"
    ) {
      forwardHeaders.set(k, v);
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 22000);

  try {
    const upstream = await fetch(target.toString(), {
      method,
      headers: forwardHeaders,
      body: method === "POST" ? payload.body : undefined,
      signal: controller.signal,
    });

    const text = await upstream.text();
    const contentType =
      upstream.headers.get("content-type") || "application/json";

    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return Response.json(
      {
        error: isAbort
          ? "Upstream AI endpoint timed out (>22s). Try a faster/smaller model."
          : err instanceof Error
            ? err.message
            : "Upstream AI endpoint unreachable",
      },
      { status: isAbort ? 504 : 502 }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
