/**
 * Lightweight, zero-dependency binary EXIF/metadata inspector & stripper.
 * Parses JPEG APP1 (TIFF IFD0 / ExifIFD / GPSInfoIFD) and PNG chunks locally.
 */

export interface ImageMetadata {
  fileName: string;
  fileSize: number;
  mimeType: string;
  width?: number;
  height?: number;
  hasExif: boolean;
  hasGps: boolean;
  cameraMake?: string;
  cameraModel?: string;
  dateTime?: string;
  software?: string;
  orientation?: number;
  iso?: number;
  fNumber?: number;
  exposureTime?: string;
  focalLength?: number;
}

const IFD0_TAGS: Record<number, keyof ImageMetadata> = {
  0x010f: "cameraMake",
  0x0110: "cameraModel",
  0x0112: "orientation",
  0x0131: "software",
  0x0132: "dateTime",
};

const EXIF_TAGS = {
  EXPOSURE_TIME: 0x829a,
  F_NUMBER: 0x829d,
  ISO: 0x8827,
  DATE_TIME_ORIGINAL: 0x9003,
  FOCAL_LENGTH: 0x920a,
} as const;

function readAscii(view: DataView, offset: number, count: number): string {
  let out = "";
  const end = Math.min(offset + count, view.byteLength);
  for (let i = offset; i < end; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function readRational(
  view: DataView,
  offset: number,
  littleEndian: boolean
): number | undefined {
  if (offset + 8 > view.byteLength) return undefined;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  if (den === 0) return undefined;
  return num / den;
}

function parseIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  onEntry: (
    tag: number,
    type: number,
    count: number,
    valueOffset: number
  ) => void
) {
  const abs = tiffStart + ifdOffset;
  if (abs + 2 > view.byteLength) return;
  const entries = view.getUint16(abs, littleEndian);
  for (let i = 0; i < entries; i++) {
    const entryOffset = abs + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    const valueOffset = entryOffset + 8;
    onEntry(tag, type, count, valueOffset);
  }
}

function parseJpegExif(
  view: DataView,
  meta: ImageMetadata
): void {
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) return;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    if (marker === 0xffda || marker === 0xffd9) break; // SOS / EOI
    if ((marker & 0xff00) !== 0xff00) break;

    const length = view.getUint16(offset, false);
    if (length < 2 || offset + length > view.byteLength) break;

    // SOF0 / SOF2 for dimensions
    if (
      (marker >= 0xffc0 && marker <= 0xffc3) ||
      (marker >= 0xffc5 && marker <= 0xffc7)
    ) {
      if (offset + 7 <= view.byteLength) {
        meta.height = view.getUint16(offset + 3, false);
        meta.width = view.getUint16(offset + 5, false);
      }
    }

    // APP1 Exif
    if (marker === 0xffe1 && length >= 16) {
      const exifHeader = readAscii(view, offset + 2, 6);
      if (exifHeader === "Exif") {
        meta.hasExif = true;
        const tiffStart = offset + 8;
        const byteOrder = view.getUint16(tiffStart, false);
        const littleEndian = byteOrder === 0x4949; // 'II'
        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);

        let exifIfdOffset: number | null = null;

        parseIfd(
          view,
          tiffStart,
          firstIfdOffset,
          littleEndian,
          (tag, type, count, valueOffset) => {
            if (tag === 0x8769) {
              exifIfdOffset = view.getUint32(valueOffset, littleEndian);
              return;
            }
            if (tag === 0x8825) {
              meta.hasGps = true;
              return;
            }
            const field = IFD0_TAGS[tag];
            if (!field) return;

            if (type === 2) {
              const strOffset =
                count <= 4
                  ? valueOffset
                  : tiffStart + view.getUint32(valueOffset, littleEndian);
              const text = readAscii(view, strOffset, count);
              if (text) {
                (meta as unknown as Record<string, unknown>)[field] = text;
              }
            } else if (tag === 0x0112 && type === 3) {
              meta.orientation = view.getUint16(valueOffset, littleEndian);
            }
          }
        );

        if (exifIfdOffset !== null) {
          parseIfd(
            view,
            tiffStart,
            exifIfdOffset,
            littleEndian,
            (tag, type, count, valueOffset) => {
              if (tag === EXIF_TAGS.DATE_TIME_ORIGINAL && type === 2) {
                const strOffset =
                  count <= 4
                    ? valueOffset
                    : tiffStart + view.getUint32(valueOffset, littleEndian);
                meta.dateTime = readAscii(view, strOffset, count) || meta.dateTime;
              } else if (tag === EXIF_TAGS.ISO && type === 3) {
                meta.iso = view.getUint16(valueOffset, littleEndian);
              } else if (tag === EXIF_TAGS.F_NUMBER && type === 5) {
                const ptr = tiffStart + view.getUint32(valueOffset, littleEndian);
                const val = readRational(view, ptr, littleEndian);
                if (val !== undefined) meta.fNumber = Math.round(val * 10) / 10;
              } else if (tag === EXIF_TAGS.FOCAL_LENGTH && type === 5) {
                const ptr = tiffStart + view.getUint32(valueOffset, littleEndian);
                const val = readRational(view, ptr, littleEndian);
                if (val !== undefined) meta.focalLength = Math.round(val);
              } else if (tag === EXIF_TAGS.EXPOSURE_TIME && type === 5) {
                const ptr = tiffStart + view.getUint32(valueOffset, littleEndian);
                if (ptr + 8 <= view.byteLength) {
                  const num = view.getUint32(ptr, littleEndian);
                  const den = view.getUint32(ptr + 4, littleEndian);
                  if (num > 0 && den > 0) {
                    meta.exposureTime =
                      num < den
                        ? `1/${Math.round(den / num)}s`
                        : `${(num / den).toFixed(1)}s`;
                  }
                }
              }
            }
          );
        }
      }
    }

    offset += length;
  }
}

function parsePngMetadata(view: DataView, meta: ImageMetadata): void {
  if (view.byteLength < 24) return;
  // PNG signature: 89 50 4E 47
  if (view.getUint32(0, false) !== 0x89504e47) return;
  meta.width = view.getUint32(16, false);
  meta.height = view.getUint32(20, false);

  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset, false);
    const type = readAscii(view, offset + 4, 4);
    if (type === "eXIf" || type === "tEXt" || type === "iTXt" || type === "zTXt") {
      meta.hasExif = true;
    }
    if (type === "IEND") break;
    offset += 12 + length;
  }
}

export async function inspectImageMetadata(file: File): Promise<ImageMetadata> {
  const meta: ImageMetadata = {
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type || "unknown",
    hasExif: false,
    hasGps: false,
  };

  try {
    // Read up to first 256 KB which contains APP1/IHDR metadata
    const slice = file.slice(0, 256 * 1024);
    const buffer = await slice.arrayBuffer();
    const view = new DataView(buffer);

    if (
      file.type === "image/jpeg" ||
      /\.(jpe?g)$/i.test(file.name)
    ) {
      parseJpegExif(view, meta);
    } else if (file.type === "image/png" || /\.png$/i.test(file.name)) {
      parsePngMetadata(view, meta);
    }
  } catch {
    // Metadata inspection is best-effort
  }

  // Fallback to Image element for dimensions if not parsed from binary
  if (!meta.width || !meta.height) {
    await new Promise<void>((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        meta.width = img.naturalWidth;
        meta.height = img.naturalHeight;
        URL.revokeObjectURL(url);
        resolve();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve();
      };
      img.src = url;
    });
  }

  return meta;
}

/**
 * Strips all EXIF/GPS/APP metadata by re-encoding through an offscreen canvas.
 */
export async function stripImageMetadata(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable");
    ctx.drawImage(img, 0, 0);

    const mime =
      file.type === "image/png" || file.type === "image/webp"
        ? file.type
        : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, 0.95)
    );
    if (!blob) throw new Error("Failed to re-encode image");

    return new File([blob], file.name, {
      type: mime,
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
