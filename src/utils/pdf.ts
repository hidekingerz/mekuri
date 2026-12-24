import type { PDFDocumentProxy } from "pdfjs-dist";
import * as pdfjsLib from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const CMAP_URL = "/pdfjs/cmaps/";
const STANDARD_FONT_DATA_URL = "/pdfjs/standard_fonts/";

export async function loadPdfFromBytes(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({
    data: bytes,
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
  });
  try {
    return await task.promise;
  } catch (err) {
    // 開けなかった読み込みを破棄しないと、pdf.js の worker が動いたまま残る
    void task.destroy();
    throw err;
  }
}

export async function renderPageToDataUrl(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  scale = 2.0,
): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Failed to get canvas 2d context");
  }

  await page.render({ canvasContext: context, canvas, viewport }).promise;
  return canvas.toDataURL("image/png");
}
