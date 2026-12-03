const COVER_WIDTH = 240;
const COVER_QUALITY = 0.8;

/** data URL の画像を幅 240px（縦横比を保つ）の JPEG に縮め、base64 部分だけを返す。 */
export async function toCoverJpeg(dataUrl: string): Promise<string> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = COVER_WIDTH;
  canvas.height = Math.max(1, Math.round((img.naturalHeight * COVER_WIDTH) / img.naturalWidth));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Failed to get canvas 2d context");
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", COVER_QUALITY).replace(/^data:[^,]*,/, "");
}
