/**
 * Generates a rich, high-detail procedural studio sample photo locally on canvas
 * so first-time users can test ImageProx in 1 click without hunting for a file.
 */
export async function createSampleStudioPhoto(): Promise<File> {
  const width = 1600;
  const height = 1000;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  // Sunset studio sky gradient
  const sky = ctx.createLinearGradient(0, 0, width, height);
  sky.addColorStop(0, "#1e1b4b");
  sky.addColorStop(0.45, "#6d28d9");
  sky.addColorStop(0.75, "#ec4899");
  sky.addColorStop(1, "#f59e0b");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Sun glow
  const sun = ctx.createRadialGradient(
    width * 0.65,
    height * 0.42,
    10,
    width * 0.65,
    height * 0.42,
    420
  );
  sun.addColorStop(0, "rgba(254, 240, 138, 0.95)");
  sun.addColorStop(0.3, "rgba(251, 146, 60, 0.45)");
  sun.addColorStop(1, "rgba(251, 146, 60, 0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, width, height);

  // Layered mountain silhouettes
  const layers = [
    { y: 0.58, amp: 90, color: "rgba(49, 46, 129, 0.7)" },
    { y: 0.7, amp: 70, color: "rgba(30, 27, 75, 0.85)" },
    { y: 0.82, amp: 45, color: "#0f172a" },
  ];

  layers.forEach((layer, idx) => {
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width; x += 24) {
      const noise =
        Math.sin(x * 0.005 + idx * 2) * layer.amp +
        Math.cos(x * 0.013 + idx) * (layer.amp * 0.4);
      ctx.lineTo(x, height * layer.y + noise);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = layer.color;
    ctx.fill();
  });

  // Subtle film grain for realistic compression testing
  const imageData = ctx.getImageData(0, 0, width, height);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 16) {
    const grain = ((i % 7) - 3) * 2;
    d[i] = Math.min(255, Math.max(0, d[i] + grain));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + grain));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + grain));
  }
  ctx.putImageData(imageData, 0, 0);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png")
  );
  if (!blob) throw new Error("Failed to create sample photo");

  return new File([blob], "studio-horizon-sample.png", {
    type: "image/png",
    lastModified: Date.now(),
  });
}
