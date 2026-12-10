/**
 * Opt-in, Web-Worker-backed Transformers.js Vision AI client.
 * Zero bytes of AI weights are downloaded until the user explicitly triggers
 * local AI captioning or 2x neural super-resolution.
 */

let workerInstance: Worker | null = null;

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL("../workers/visionAi.worker.ts", import.meta.url),
      { type: "module" }
    );
  }
  return workerInstance;
}

export function runVisionAiTask<T = { text?: string; blob?: Blob }>(
  task: "caption" | "upscale",
  imageUrl: string,
  onProgress?: (progress: number, status: string) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = getWorker();
    const id = crypto.randomUUID();

    const handleMessage = (event: MessageEvent) => {
      const data = event.data as {
        id: string;
        type: "progress" | "result" | "error";
        progress?: number;
        status?: string;
        text?: string;
        blob?: Blob;
        error?: string;
      };
      if (data.id !== id) return;

      if (data.type === "progress") {
        onProgress?.(data.progress ?? 0, data.status ?? "loading");
      } else if (data.type === "result") {
        worker.removeEventListener("message", handleMessage);
        resolve(data as unknown as T);
      } else if (data.type === "error") {
        worker.removeEventListener("message", handleMessage);
        reject(new Error(data.error || "Vision AI failed"));
      }
    };

    worker.addEventListener("message", handleMessage);
    worker.postMessage({ id, task, imageUrl });
  });
}
