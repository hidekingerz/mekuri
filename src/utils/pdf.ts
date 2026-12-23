import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFWorker } from "pdfjs-dist";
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

/**
 * 範囲で読む文書の、破棄に要る状態。
 * pdf.js（5.4）は、足りない範囲を待っている処理があるときに破棄すると、その処理が決着せず、
 * worker が終わらない。そこで、描画が進んでいるあいだは破棄を待つ。範囲を読めなくなったときは、
 * 待っている処理が終わらないので、worker を直接止める。
 */
class RangeSession {
  /** 読めなくなった理由。読めなくなった文書は、描画できない（使うなら開き直す） */
  failure: { reason: unknown } | null = null;
  /** 破棄を頼まれた。これ以降、新しい描画を受けない */
  closeRequested = false;
  /** 破棄を始めた。これ以降、読んだ範囲を pdf.js に渡さない */
  stopped = false;
  /** 範囲を読めなくなったら、その理由で失敗する */
  readonly failed: Promise<never>;
  task: PDFDocumentLoadingTask | null = null;
  private rejectFailed: (reason: unknown) => void = () => {};
  private rendering = 0;
  private idleWaiters: (() => void)[] = [];
  private closed: Promise<void> | null = null;

  constructor(private readonly worker: PDFWorker) {
    this.failed = new Promise<never>((_, reject) => {
      this.rejectFailed = reject;
    });
  }

  /** 範囲を読めなかった。待っている描画を失敗させ、worker を止める */
  fail(reason: unknown): void {
    if (this.stopped) return;
    this.failure = { reason };
    this.rejectFailed(reason);
    this.kill();
  }

  /** 破棄の応答を待たずに worker を止める */
  kill(): void {
    this.stopped = true;
    void this.task?.destroy();
    this.worker.destroy();
    this.wakeIdleWaiters();
  }

  /** 描画のあいだ、破棄を待たせる */
  async whileRendering<T>(render: () => Promise<T>): Promise<T> {
    this.rendering++;
    try {
      // 読めなくなると、pdf.js のページの取得は決着しないことがある。読めなかった理由で失敗させる
      return await Promise.race([render(), this.failed]);
    } finally {
      this.rendering--;
      if (this.rendering === 0) this.wakeIdleWaiters();
    }
  }

  close(): Promise<void> {
    this.closeRequested = true;
    this.closed ??= this.closeWhenIdle();
    return this.closed;
  }

  private async closeWhenIdle(): Promise<void> {
    while (this.rendering > 0 && !this.stopped) {
      await new Promise<void>((resolve) => {
        this.idleWaiters.push(resolve);
      });
    }
    if (this.stopped) return;
    this.stopped = true;
    await this.task?.destroy();
    this.worker.destroy();
  }

  private wakeIdleWaiters(): void {
    for (const wake of this.idleWaiters.splice(0)) wake();
  }
}

/** pdf.js が求めた範囲を readRange で読んで渡す。読めなかったら session に知らせる */
class RangeTransport extends pdfjsLib.PDFDataRangeTransport {
  constructor(
    length: number,
    private readonly readRange: RangeReader,
    private readonly session: RangeSession,
  ) {
    super(length, null);
  }

  override requestDataRange(begin: number, end: number): void {
    this.readRange(begin, end).then(
      (chunk) => {
        if (this.session.stopped) return;
        // 足りない範囲を渡すと、pdf.js は残りを待ち続ける（開いたあとでファイルが短くなったとき）
        if (chunk.length !== end - begin) {
          this.session.fail(new Error("Failed to read file: the file changed while it was open"));
        } else {
          this.onDataRange(begin, chunk);
        }
      },
      (err) => this.session.fail(err),
    );
  }
}

/** 範囲で読んでいる文書と、その状態 */
const sessions = new WeakMap<PDFDocumentProxy, RangeSession>();

/** 範囲を読めなくなった文書か（描画はもうできない。使うなら開き直す） */
export function hasReadFailure(pdf: PDFDocumentProxy): boolean {
  return Boolean(sessions.get(pdf)?.failure);
}

/**
 * 大きさ length のファイルを、pdf.js が表示に要る範囲だけ readRange で読みながら開く。ファイル全体を
 * メモリに載せないので、使うメモリは読んだ範囲のぶんで済む。pdf.js は 64KiB の区画ごとに、まだ無い
 * 区画だけを求める（続いた区画は 1 回にまとめる）。開くときに最後のページまでページの一覧をたどる
 * ので、ページの定義がファイルの中に散らばった PDF では、ページ数ぶんの読み出しが要る。
 * 途中で読めなくなったら（ファイルが消えた・変わった）、開いている途中ならその失敗を返す。
 * 開いたあとなら、待っているページの描画と、それ以降の描画が、読めなかった理由で失敗する。
 * 使い終わったら closePdf で破棄する。
 */
export async function loadPdfFromRanges(
  length: number,
  readRange: RangeReader,
): Promise<PDFDocumentProxy> {
  const worker = new pdfjsLib.PDFWorker();
  const session = new RangeSession(worker);
  const task = pdfjsLib.getDocument({
    range: new RangeTransport(length, readRange, session),
    worker,
    // 表示に要る範囲だけを読む（残りを裏で読み進めない）
    disableAutoFetch: true,
    disableStream: true,
    ...FONT_OPTIONS,
  });
  session.task = task;
  let pdf: PDFDocumentProxy;
  try {
    pdf = await Promise.race([task.promise, session.failed]);
  } catch (err) {
    // PDF として開けなかった（壊れている、パスワードつき）ときも、worker を残さない
    if (!session.stopped) session.kill();
    throw err;
  }
  sessions.set(pdf, session);
  return pdf;
}

/** 開いた文書を破棄する。範囲で読んでいる文書は、進んでいる描画が終わってから破棄する */
export async function closePdf(pdf: PDFDocumentProxy): Promise<void> {
  const session = sessions.get(pdf);
  if (session) {
    await session.close();
  } else {
    await pdf.destroy();
  }
}

/** PDF の終わりの目印。pdf.js は、ファイルの終わりからこれを探して、中身の場所を知る */
const STARTXREF = [...new TextEncoder().encode("startxref")];

/** ファイルの終わりから読む大きさ（バイト）。pdf.js が最初に目印を探す範囲に合わせる */
export const PDF_TAIL_BYTES = 1024;

/**
 * ファイルの終わりの部分（tail）に、PDF の終わりの目印があるか。
 * 無い PDF（途中で切れている、PDF でない）を範囲で読むと、pdf.js が目印を探してファイルの先頭まで
 * 少しずつさかのぼり、開けないと分かるまでの時間が大きさの 2 乗で伸びる。
 */
export function endsLikePdf(tail: Uint8Array): boolean {
  for (let at = tail.length - STARTXREF.length; at >= 0; at--) {
    if (STARTXREF.every((byte, i) => tail[at + i] === byte)) return true;
  }
  return false;
}

export async function renderPageToDataUrl(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  scale = 2.0,
): Promise<string> {
  const session = sessions.get(pdf);
  if (!session) return renderPage(pdf, pageNumber, scale);
  if (session.failure) throw session.failure.reason;
  if (session.closeRequested) throw new Error("PDF document not loaded");
  return session.whileRendering(() => renderPage(pdf, pageNumber, scale));
}

async function renderPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  scale: number,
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
