/// <reference lib="webworker" />

type WorkerRequest =
  | { id: string; task: "caption"; imageUrl: string }
  | { id: string; task: "upscale"; imageUrl: string };

interface PipelineProgress {
  status?: string;
  progress?: number;
  file?: string;
}

const pipelines = new Map<string, unknown>();

async function getPipeline(taskName: "image-to-text" | "image-to-image", modelId: string, requestId: string) {
  const key = `${taskName}:${modelId}`;
  if (pipelines.has(key)) return pipelines.get(key);

  const { pipeline, env } = await import("@huggingface/transformers");
  env.allowLocalModels = false;
  const hasWebGpu = typeof navigator !== "undefined" && "gpu" in navigator;

  const instance = await pipeline(taskName, modelId, {
    device: hasWebGpu ? "webgpu" : "wasm",
    progress_callback: (info: PipelineProgress) => {
      self.postMessage({
        id: requestId,
        type: "progress",
        progress: Math.round(info.progress ?? 0),
        status: info.status ?? "loading",
      });
    },
  });

  pipelines.set(key, instance);
  return instance;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, task, imageUrl } = event.data;

  try {
    if (task === "caption") {
      const captioner = (await getPipeline(
        "image-to-text",
        "Xenova/vit-gpt2-image-captioning",
        id
      )) as (url: string) => Promise<Array<{ generated_text?: string }>>;

      const output = await captioner(imageUrl);
      const text = output?.[0]?.generated_text?.trim() || "";
      self.postMessage({ id, type: "result", text });
    } else if (task === "upscale") {
      const upscaler = (await getPipeline(
        "image-to-image",
        "Xenova/swin2SR-classical-sr-x2-64",
        id
      )) as (url: string) => Promise<{ toBlob?: () => Promise<Blob> }>;

      const raw = await upscaler(imageUrl);
      if (raw && typeof raw.toBlob === "function") {
        const blob = await raw.toBlob();
        self.postMessage({ id, type: "result", blob });
      } else {
        throw new Error("Upscaler returned unexpected output");
      }
    }
  } catch (err) {
    self.postMessage({
      id,
      type: "error",
      error: err instanceof Error ? err.message : "Vision AI task failed",
    });
  }
};
