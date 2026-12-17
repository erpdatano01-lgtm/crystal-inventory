/**
 * Client-Side Image Compression & WebP Converter
 * Resizes image so its longest edge is at most maxWidth (default 1200px)
 * Converts format to .webp with JPEG fallback, and never enlarges the original file.
 */

export interface CompressionResult {
  file: File;
  previewUrl: string;
  originalSize: number;
  compressedSize: number;
  reductionPercentage: number;
  width: number;
  height: number;
  usedOriginal?: boolean;
  formatLabel?: string;
}

const WEB_SAFE_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/png",
  "image/gif",
]);

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function encodeCanvasBest(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<{ blob: Blob; mimeType: "image/webp" | "image/jpeg" }> {
  const webpBlob = await canvasToBlob(canvas, "image/webp", quality);
  if (webpBlob && webpBlob.type === "image/webp") {
    return { blob: webpBlob, mimeType: "image/webp" };
  }

  // Some browsers (e.g. older Safari/WebKit) ignore image/webp and emit huge PNGs.
  const jpegBlob = await canvasToBlob(canvas, "image/jpeg", quality);
  if (jpegBlob) {
    return { blob: jpegBlob, mimeType: "image/jpeg" };
  }

  if (webpBlob) {
    return { blob: webpBlob, mimeType: "image/webp" };
  }

  throw new Error("การแปลงรูปภาพล้มเหลว");
}

export async function compressAndConvertToWebP(
  file: File,
  maxWidth = 1200,
  quality = 0.8
): Promise<CompressionResult> {
  if (typeof window === "undefined" || !window.HTMLCanvasElement) {
    throw new Error("เบราว์เซอร์ไม่รองรับ HTML5 Canvas สำหรับบีบอัดรูป");
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("ไม่สามารถอ่านข้อมูลรูปภาพได้"));
      image.src = objectUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;

    // Cap longest edge (handles both landscape and portrait photos)
    const longestEdge = Math.max(width, height);
    if (longestEdge > maxWidth) {
      const ratio = maxWidth / longestEdge;
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("ไม่สามารถสร้าง Canvas 2D context ได้");
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, width, height);

    let best = await encodeCanvasBest(canvas, quality);

    // If re-encoding made the file larger than original, try a slightly tighter quality once.
    if (best.blob.size >= file.size) {
      const tighterQuality = Math.max(0.66, Number((quality - 0.14).toFixed(2)));
      const tighter = await encodeCanvasBest(canvas, tighterQuality);
      if (tighter.blob.size < best.blob.size) {
        best = tighter;
      }
    }

    const originalMime = (file.type || "").toLowerCase();
    const canKeepOriginal = WEB_SAFE_IMAGE_TYPES.has(originalMime);

    // Never upload a larger file when the original is already a web-ready image
    if (best.blob.size >= file.size && canKeepOriginal) {
      return {
        file,
        previewUrl: URL.createObjectURL(file),
        originalSize: file.size,
        compressedSize: file.size,
        reductionPercentage: 0,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        usedOriginal: true,
        formatLabel: originalMime.replace("image/", "").toUpperCase() || "เดิม",
      };
    }

    const originalNameWithoutExt =
      file.name.substring(0, file.name.lastIndexOf(".")) || file.name;
    const ext = best.mimeType === "image/jpeg" ? "jpg" : "webp";
    const newFileName = `${originalNameWithoutExt}_${Date.now()}.${ext}`;

    const compressedFile = new File([best.blob], newFileName, {
      type: best.mimeType,
      lastModified: Date.now(),
    });

    const reduction = Math.max(
      0,
      Math.round(((file.size - best.blob.size) / file.size) * 100)
    );

    return {
      file: compressedFile,
      previewUrl: URL.createObjectURL(best.blob),
      originalSize: file.size,
      compressedSize: best.blob.size,
      reductionPercentage: reduction,
      width,
      height,
      usedOriginal: false,
      formatLabel: ext === "jpg" ? "JPEG" : "WebP",
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Helper to format bytes into readable KB/MB
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}
