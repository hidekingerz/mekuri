import type { PDFDocumentProxy } from "pdfjs-dist";
import * as pdfjsLib from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const CMAP_URL = "/pdfjs/cmaps/";
const STANDARD_FONT_DATA_URL = "/pdfjs/standard_fonts/";

const FONT_OPTIONS = {
  cMapUrl: CMAP_URL,
  cMapPacked: true,
  standardFontDataUrl: STANDARD_FONT_DATA_URL,
};

/** ファイル全体のバイト列から開く */
export async function loadPdfFromBytes(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  return pdfjsLib.getDocument({ data: bytes, ...FONT_OPTIONS }).promise;
}

/** ファイルの begin バイト目から end バイト目の手前までを読む */
export type RangeReader = (begin: number, end: number) => Promise<Uint8Array>;

/** pdf.js が求めた範囲を readRange で読んで渡す。読めなかったら onFailure に知らせる */
class RangeTransport extends pdfjsLib.PDFDataRangeTransport {
  private aborted = false;

  constructor(
    length: number,
    private readonly readRange: RangeReader,
    private readonly onFailure: (err: unknown) => void,
  ) {
    super(length, null);
  }

  override requestDataRange(begin: number, end: number): void {
    this.readRange(begin, end).then(
      (chunk) => {
        if (this.aborted) return;
        // 足りない範囲を渡すと、pdf.js は残りを待ち続ける（開いたあとでファイルが短くなったとき）
        if (chunk.length !== end - begin) {
          this.onFailure(new Error("Failed to read file: the file changed while it was open"));
        } else {
          this.onDataRange(begin, chunk);
        }
      },
      (err) => {
        if (!this.aborted) this.onFailure(err);
      },
    );
  }

  override abort(): void {
    this.aborted = true;
  }
}

/** 範囲を読めなくなって破棄した文書と、その理由 */
const readFailures = new WeakMap<PDFDocumentProxy, { reason: unknown }>();

/** 範囲を読めなくなって破棄した文書か（描画はもうできない。使うなら開き直す） */
export function hasReadFailure(pdf: PDFDocumentProxy): boolean {
  return readFailures.has(pdf);
}

/**
 * 大きさ length のファイルを、pdf.js が表示に要る範囲だけ readRange で読みながら開く。ファイル全体を
 * メモリに載せないので、使うメモリは読んだ範囲のぶんで済む。pdf.js は 64KiB の区画ごとに、まだ無い
 * 区画だけを求める（続いた区画は 1 回にまとめる）。開くときに最後のページまでページの一覧をたどる
 * ので、ページの定義がファイルの中に散らばった PDF では、ページ数ぶんの読み出しが要る。
 * 途中で読めなくなったら（ファイルが消えた・短くなった）、文書を破棄する。開いている途中なら、
 * その失敗を返す。開いたあとなら、待っているページの描画が、読めなかった理由で失敗する。
 */
export async function loadPdfFromRanges(
  length: number,
  readRange: RangeReader,
): Promise<PDFDocumentProxy> {
  let opened: PDFDocumentProxy | null = null;
  let fail: (err: unknown) => void = () => {};
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
  });
  const transport = new RangeTransport(length, readRange, (reason) => {
    if (opened) readFailures.set(opened, { reason });
    fail(reason);
    void task.destroy();
  });
  const task = pdfjsLib.getDocument({
    range: transport,
    // 表示に要る範囲だけを読む（残りを裏で読み進めない）
    disableAutoFetch: true,
    disableStream: true,
    ...FONT_OPTIONS,
  });
  opened = await Promise.race([task.promise, failed]);
  return opened;
}

export async function renderPageToDataUrl(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  scale = 2.0,
): Promise<string> {
  try {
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
  } catch (err) {
    // 範囲を読めなくなって破棄した文書は、pdf.js の「破棄された」ではなく、読めなかった理由を返す
    const failure = readFailures.get(pdf);
    throw failure ? failure.reason : err;
  }
}
