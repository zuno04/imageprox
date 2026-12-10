/**
 * WebMCP registration for browser AI agents (navigator.modelContext).
 * Feature-detected so browsers without WebMCP Origin Trial support ignore it cleanly.
 */

import imageCompression from "browser-image-compression";
import type { OutputFormat } from "@/types";

interface ModelContextTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

interface NavigatorWithModelContext extends Navigator {
  modelContext?: {
    registerTool?: (tool: ModelContextTool) => void;
    unregisterTool?: (name: string) => void;
  };
}

export interface WebMcpCallbacks {
  getStats: () => { uploadedCount: number; convertedCount: number };
  setOptions?: (opts: {
    maxSizeMB?: number;
    maxWidthOrHeight?: number;
    outputFormat?: OutputFormat;
  }) => void;
}

export function registerImageProxWebMcp(callbacks: WebMcpCallbacks): () => void {
  if (typeof navigator === "undefined") return () => {};
  const nav = navigator as NavigatorWithModelContext;
  if (!nav.modelContext?.registerTool) return () => {};

  const registeredNames: string[] = [];

  try {
    nav.modelContext.registerTool({
      name: "imageprox_get_status",
      description:
        "Returns the current count of uploaded and converted images in ImageProx.",
      inputSchema: {
        type: "object",
        properties: {},
      },
      execute: async () => callbacks.getStats(),
    });
    registeredNames.push("imageprox_get_status");

    nav.modelContext.registerTool({
      name: "imageprox_compress_data_url",
      description:
        "Compresses a base64 image data URL entirely client-side in the browser and returns the compressed data URL.",
      inputSchema: {
        type: "object",
        required: ["dataUrl"],
        properties: {
          dataUrl: { type: "string", description: "Input image data URL" },
          maxSizeMB: { type: "number", description: "Target max size in MB" },
          maxWidthOrHeight: {
            type: "number",
            description: "Max width or height in pixels",
          },
          outputFormat: {
            type: "string",
            enum: ["original", "image/png", "image/jpeg", "image/webp", "image/avif"],
          },
        },
      },
      execute: async (args) => {
        const dataUrl = String(args.dataUrl ?? "");
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const file = new File([blob], "image.png", {
          type: blob.type || "image/png",
        });
        const compressed = await imageCompression(file, {
          maxSizeMB: Number(args.maxSizeMB) || 1,
          maxWidthOrHeight: Number(args.maxWidthOrHeight) || 1920,
          useWebWorker: true,
          fileType:
            args.outputFormat && args.outputFormat !== "original"
              ? String(args.outputFormat)
              : undefined,
        });
        const outUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Failed to encode output"));
          reader.readAsDataURL(compressed);
        });
        return {
          dataUrl: outUrl,
          sizeBytes: compressed.size,
          mimeType: compressed.type,
        };
      },
    });
    registeredNames.push("imageprox_compress_data_url");
  } catch {
    // Ignore registration failures in partial implementations
  }

  return () => {
    for (const name of registeredNames) {
      try {
        nav.modelContext?.unregisterTool?.(name);
      } catch {
        // Ignore
      }
    }
  };
}
