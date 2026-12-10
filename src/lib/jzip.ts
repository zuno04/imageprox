import JSZip from "jszip";
import { saveAs } from "file-saver";

// Define the expected structure for the image objects
// This should match the ConvertedImage interface used elsewhere
export interface ImageToZip {
  image_name: string;
  image_data: string; // Base64 string (e.g., "data:image/png;base64,iVBORw0KGgo...")
}

export const generateZip = async (
  images: ImageToZip[],
  zipFileName = "converted_images.zip"
): Promise<void> => {
  if (!images || images.length === 0) {
    console.warn("No images provided to generate ZIP.");
    return;
  }

  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  const uniqueName = (rawName: string): string => {
    const count = usedNames.get(rawName) ?? 0;
    usedNames.set(rawName, count + 1);
    if (count === 0) return rawName;
    const dot = rawName.lastIndexOf(".");
    if (dot === -1) return `${rawName} (${count})`;
    return `${rawName.slice(0, dot)} (${count})${rawName.slice(dot)}`;
  };

  for (const image of images) {
    if (!image.image_name || typeof image.image_data !== "string") {
      console.warn("Skipping invalid image object:", image);
      continue;
    }

    // Remove any Base64 data URL prefix (including subtypes with + or -)
    const base64Data = image.image_data.replace(/^data:[^;]+;base64,/, "");

    try {
      const binaryData = atob(base64Data);
      const arrayBuffer = new ArrayBuffer(binaryData.length);
      const uint8Array = new Uint8Array(arrayBuffer);
      for (let i = 0; i < binaryData.length; i++) {
        uint8Array[i] = binaryData.charCodeAt(i);
      }

      zip.file(uniqueName(image.image_name), uint8Array, { binary: true });
    } catch (error) {
      console.error(
        `Error processing image ${image.image_name} for ZIP:`,
        error
      );
    }
  }

  const blob = await zip.generateAsync({ type: "blob" });
  saveAs(blob, zipFileName);
};
