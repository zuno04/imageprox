import type { ConvertedImage } from "@/types";
import { dataUrlToFile } from "@/lib/share";
import { generateZip } from "@/lib/jzip";

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: "read" | "readwrite";
  }) => Promise<FileSystemDirectoryHandle>;
};

export function supportsDirectoryExport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function"
  );
}

/**
 * Writes converted images directly into a user-selected local folder using the
 * File System Access API, or falls back to ZIP download when unavailable.
 */
export async function exportImagesToDirectoryOrZip(
  images: ConvertedImage[]
): Promise<"directory" | "zip" | "cancelled"> {
  if (images.length === 0) return "cancelled";

  if (!supportsDirectoryExport()) {
    await generateZip(images);
    return "zip";
  }

  try {
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker!;
    const dirHandle = await picker({ mode: "readwrite" });

    for (const image of images) {
      const file = dataUrlToFile(image.image_data, image.image_name);
      const fileHandle = await dirHandle.getFileHandle(image.image_name, {
        create: true,
      });
      const writable = await fileHandle.createWritable();
      await writable.write(file);
      await writable.close();
    }

    return "directory";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return "cancelled";
    }
    // Fallback to ZIP if directory write is blocked or fails
    await generateZip(images);
    return "zip";
  }
}
