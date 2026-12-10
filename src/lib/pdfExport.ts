import type { ConvertedImage } from "@/types";

function getImageDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: img.naturalWidth || 1000,
        height: img.naturalHeight || 1000,
      });
    img.onerror = () => resolve({ width: 1000, height: 1000 });
    img.src = dataUrl;
  });
}

function pdfImageFormat(dataUrl: string): "PNG" | "JPEG" | "WEBP" {
  if (dataUrl.startsWith("data:image/png")) return "PNG";
  if (dataUrl.startsWith("data:image/webp")) return "WEBP";
  return "JPEG";
}

/**
 * Combines scanned documents or converted images into a clean, multi-page A4 PDF
 * with auto-orientation per page and professional page footers.
 */
export async function exportImagesToPdf(
  images: ConvertedImage[],
  fileName = "imageprox-documents.pdf"
): Promise<void> {
  if (!images.length) return;

  const { jsPDF } = await import("jspdf");
  const dimsList = await Promise.all(
    images.map((img) => getImageDimensions(img.image_data))
  );

  const firstOrient =
    dimsList[0].width > dimsList[0].height ? "landscape" : "portrait";
  const doc = new jsPDF({
    orientation: firstOrient,
    unit: "mm",
    format: "a4",
  });

  const margin = 12;
  const footerSpace = 8;

  for (let i = 0; i < images.length; i++) {
    const { width, height } = dimsList[i];
    const orientation = width > height ? "landscape" : "portrait";

    if (i > 0) {
      doc.addPage("a4", orientation);
    }

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2 - footerSpace;

    const scale = Math.min(availW / width, availH / height);
    const drawW = width * scale;
    const drawH = height * scale;
    const x = (pageW - drawW) / 2;
    const y = margin + (availH - drawH) / 2;

    doc.addImage(
      images[i].image_data,
      pdfImageFormat(images[i].image_data),
      x,
      y,
      drawW,
      drawH,
      undefined,
      "FAST"
    );

    // Subtle professional footer
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    doc.text(
      `${images[i].image_name}  ·  Page ${i + 1} of ${images.length}  ·  ImageProx`,
      pageW / 2,
      pageH - 5,
      { align: "center" }
    );
  }

  doc.save(fileName);
}
