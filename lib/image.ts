"use client";

// Magazine pages are shown on screen at about 570 px wide, so anything much
// wider than ~1600 px is wasted weight for readers. Uploads and replacements
// are resized (and re-encoded as high-quality JPEG) in the browser before
// they ever reach Supabase. If the file is already small, it is kept as-is.
//
// Used by the Admin upload/Replace flow and by comment reference images.

export async function shrinkImage(
  file: File,
  maxWidth = 1600,
  quality = 0.85
): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / bmp.width);
    if (scale >= 1 && file.size < 450 * 1024) return file; // already light
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    if (typeof bmp.close === "function") bmp.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch {
    return file; // could not process - upload the original
  }
}
