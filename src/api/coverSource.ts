import { toCoverJpeg } from "../utils/coverImage";
import { loadPdfFromBase64, renderPageToDataUrl } from "../utils/pdf";
import {
  analyzeArchiveContents,
  extractNestedArchive,
  getArchiveImage,
  listArchiveImages,
} from "./archive";
import { saveCover } from "./covers";
import { readFileBase64 } from "./directory";

/** 本の先頭ページの data URL を返す。画像が無ければ Error。 */
export async function firstPageDataUrl(path: string): Promise<string> {
  if (path.toLowerCase().endsWith(".pdf")) {
    const pdf = await loadPdfFromBase64(await readFileBase64(path));
    try {
      return await renderPageToDataUrl(pdf, 1, 0.5);
    } finally {
      await pdf.destroy();
    }
  }
  const contents = await analyzeArchiveContents(path);
  if (contents.type === "Images") {
    return getArchiveImage(path, contents.names[0]);
  }
  if (contents.type === "NestedArchives") {
    const nestedPath = await extractNestedArchive(path, contents.names[0]);
    const images = await listArchiveImages(nestedPath);
    if (images.length > 0) return getArchiveImage(nestedPath, images[0]);
  }
  throw new Error(`No images found in ${path}`);
}

export async function createCover(id: string, path: string): Promise<void> {
  const jpeg = await toCoverJpeg(await firstPageDataUrl(path));
  await saveCover(id, jpeg);
}
