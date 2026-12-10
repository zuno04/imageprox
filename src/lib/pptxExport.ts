import type { ConvertedImage } from "@/types";

function getImageDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: img.naturalWidth || 1600,
        height: img.naturalHeight || 900,
      });
    img.onerror = () => resolve({ width: 1600, height: 900 });
    img.src = dataUrl;
  });
}

/**
 * Generates a PowerPoint-compatible (.pptx) 16:9 widescreen presentation deck
 * with a clean cover slide and one slide per image.
 */
export async function exportImagesToPptx(
  images: ConvertedImage[],
  fileName = "imageprox-presentation.pptx"
): Promise<void> {
  if (!images.length) return;

  const PptxGenJS = (await import("pptxgenjs")).default;
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9";
  pptx.author = "ImageProx Studio";
  pptx.title = "ImageProx Presentation";

  // Cover slide
  const cover = pptx.addSlide();
  cover.background = { color: "1A1A2E" };
  cover.addText("ImageProx Presentation", {
    x: 0.8,
    y: 1.9,
    w: 8.4,
    h: 1.0,
    fontSize: 36,
    bold: true,
    color: "FFFFFF",
  });
  cover.addText(
    `${images.length} slide${images.length > 1 ? "s" : ""} · ${new Date().toLocaleDateString()} · Generated locally in browser`,
    {
      x: 0.8,
      y: 3.0,
      w: 8.4,
      h: 0.5,
      fontSize: 14,
      color: "A5B4FC",
    }
  );

  // One slide per image (10 x 5.625 inches in LAYOUT_16x9)
  const slideW = 10;
  const slideH = 5.625;
  const padX = 0.6;
  const topY = 0.75;
  const maxW = slideW - padX * 2;
  const maxH = slideH - topY - 0.5;

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const { width, height } = await getImageDimensions(img.image_data);
    const scale = Math.min(maxW / width, maxH / height);
    const drawW = width * scale;
    const drawH = height * scale;
    const x = (slideW - drawW) / 2;
    const y = topY + (maxH - drawH) / 2;

    const slide = pptx.addSlide();
    slide.background = { color: "F8FAFC" };

    const cleanTitle = img.image_name
      .replace(/^Reduced_/, "")
      .replace(/\.[^/.]+$/, "")
      .replace(/[_-]+/g, " ");

    slide.addText(cleanTitle, {
      x: padX,
      y: 0.22,
      w: maxW,
      h: 0.4,
      fontSize: 16,
      bold: true,
      color: "1E293B",
    });

    slide.addImage({
      data: img.image_data,
      x,
      y,
      w: drawW,
      h: drawH,
    });

    slide.addText(`${i + 1} / ${images.length}`, {
      x: slideW - 1.4,
      y: slideH - 0.38,
      w: 0.9,
      h: 0.25,
      fontSize: 10,
      color: "64748B",
      align: "right",
    });
  }

  await pptx.writeFile({ fileName });
}
