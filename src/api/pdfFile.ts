import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfFromBytes, loadPdfFromRanges } from "../utils/pdf";
import { fileLength, readFileRange } from "./directory";

/**
 * この大きさ（バイト）以上の PDF は、全体を読まずに、表示に要る範囲だけをそのつど読む。
 * 小さいファイルは 1 回で全部読むほうが速い（範囲で読むと、開くときにページ数ぶんの読み出しが要ることがある）。
 * 大きいファイルは、全体を読むと、開くまでの時間とメモリがファイルの大きさに比例して増える。
 */
export const RANGE_LOADING_MIN_BYTES = 32 * 1024 * 1024;

/**
 * path の PDF を開く。範囲で読む大きさのファイルは、開いているあいだ、同じ場所に同じ中身で
 * あることが要る（アーカイブと同じ）。
 */
export async function openPdfFile(path: string): Promise<PDFDocumentProxy> {
  const length = await fileLength(path);
  if (length < RANGE_LOADING_MIN_BYTES) {
    return loadPdfFromBytes(await readFileRange(path, 0, length));
  }
  return loadPdfFromRanges(length, (begin, end) => readFileRange(path, begin, end - begin));
}
