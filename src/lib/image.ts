import { FriendlyError } from "./net";

/** Decodes a photo (or data URL) and re-encodes it as a JPEG no bigger than `max` px on its long side. */
export async function shrinkImage(source: Blob | string, max: number, quality = 0.85): Promise<{ dataUrl: string; width: number; height: number }> {
  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    if (typeof source === "string") {
      const img = new Image();
      img.src = source;
      await img.decode();
      bitmap = img;
    } else {
      bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
    }
  } catch {
    throw new FriendlyError("That file doesn't open as a photo. Use a JPG or PNG (on iPhone: Settings > Camera > Formats > Most Compatible).");
  }
  const w = bitmap.width;
  const h = bitmap.height;
  if (Math.max(w, h) < 500) throw new FriendlyError("That photo is too small to read. Take it closer, so the page fills the frame.");
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if ("close" in bitmap) bitmap.close();
  return { dataUrl: canvas.toDataURL("image/jpeg", quality), width: canvas.width, height: canvas.height };
}
