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

/** Prepare either a receipt photo (resized JPEG) or a PDF eBon for `/api/receipts/parse`. */
export async function prepareReceiptAttachment(
  file: File,
): Promise<{ base64: string; mimeType: "image/jpeg" | "application/pdf" }> {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    return resizeReceiptImage(file);
  }
  if (file.size > 3_700_000) {
    throw new Error("PDF receipt is too large (max 3.5 MB).");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read that PDF receipt."));
    reader.readAsDataURL(file);
  });
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("Could not encode PDF receipt.");
  return { base64: dataUrl.slice(comma + 1), mimeType: "application/pdf" };
}
