"use client";

/**
 * Resize and JPEG-compress a receipt photo in the browser so phone camera shots stay
 * well under serverless body limits while preserving crisp printed text.
 */
export async function resizeReceiptImage(file: File, maxDimension = 1600, quality = 0.82): Promise<{ base64: string; mimeType: "image/jpeg" }> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas image processing is unavailable in this browser.");
    ctx.drawImage(bitmap, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const comma = dataUrl.indexOf(",");
    if (comma < 0) throw new Error("Could not encode receipt image.");
    return { base64: dataUrl.slice(comma + 1), mimeType: "image/jpeg" };
  } finally {
    bitmap.close();
  }
}
