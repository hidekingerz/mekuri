// @vitest-environment happy-dom
import type { PDFDocumentProxy } from "pdfjs-dist";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closePdf,
  endsLikePdf,
  hasReadFailure,
  loadPdfFromBytes,
  loadPdfFromRanges,
  PDF_TAIL_BYTES,
  renderPageToDataUrl,
} from "./pdf";

// pdf.js の代わり。範囲を渡す口（PDFDataRangeTransport）は、渡された範囲を控えるだけにする。
// 本物と同じく、読み込みの破棄（destroy）は worker の応答を待つので、テストが終わらせるまで終わらない
const pdfjs = vi.hoisted(() => {
  class PDFDataRangeTransport {
    received: [number, Uint8Array][] = [];
    constructor(
      readonly length: number,
      readonly initialData: Uint8Array | null,
    ) {}
    onDataRange(begin: number, chunk: Uint8Array) {
      this.received.push([begin, chunk]);
    }
    requestDataRange(_begin: number, _end: number) {}
  }
  const log: string[] = [];
  class PDFWorker {
    destroy() {
      log.push("worker.destroy");
    }
  }
  return {
    PDFDataRangeTransport,
    PDFWorker,
    log,
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: vi.fn(),
  };
});
vi.mock("pdfjs-dist", () => pdfjs);

type Transport = InstanceType<typeof pdfjs.PDFDataRangeTransport>;

const FONTS = {
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/standard_fonts/",
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * getDocument が返す読み込み。open で文書を返し、それまでは開いている途中。
 * 破棄は、finishDestroy を呼ぶまで終わらない（呼んだことは log に残る）
 */
function pendingTask() {
  const opening = deferred<unknown>();
  const destroying = deferred<void>();
  const task = {
    promise: opening.promise,
    destroy: vi.fn(() => {
      pdfjs.log.push("task.destroy");
      return destroying.promise.then(() => {
        pdfjs.log.push("task.destroyed");
      });
    }),
  };
  pdfjs.getDocument.mockReturnValue(task);
  return {
    task,
    open: opening.resolve,
    failToOpen: opening.reject,
    finishDestroy: destroying.resolve,
  };
}
const transportOf = () => pdfjs.getDocument.mock.calls[0][0].range as Transport;

/** 範囲で読む文書を開く。pages に、ページごとの getPage の結果を渡す */
async function openRanges(
  getPage: (pageNumber: number) => Promise<unknown> = async () => {
    throw new Error("no page");
  },
  readRange = vi.fn(async (begin: number, end: number) => new Uint8Array(end - begin)),
) {
  const pending = pendingTask();
  const loading = loadPdfFromRanges(5000, readRange);
  const doc = { numPages: 3, getPage: vi.fn(getPage) } as unknown as PDFDocumentProxy;
  pending.open(doc);
  await loading;
  return { ...pending, doc, transport: transportOf() };
}

beforeEach(() => {
  pdfjs.getDocument.mockReset();
  pdfjs.log.length = 0;
});

describe("loadPdfFromBytes", () => {
  it("opens the document from the whole file with the font settings", async () => {
    const doc = { numPages: 2 };
    pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve(doc) });
    const bytes = new Uint8Array([37, 80, 68, 70]);
    expect(await loadPdfFromBytes(bytes)).toBe(doc);
    expect(pdfjs.getDocument.mock.calls).toEqual([[{ data: bytes, ...FONTS }]]);
  });
});

describe("loadPdfFromRanges", () => {
  it("opens the document by its length on a worker of its own, without fetching the parts that are not shown", async () => {
    const { open } = pendingTask();
    const loading = loadPdfFromRanges(5000, vi.fn());
    const options = pdfjs.getDocument.mock.calls[0][0];
    expect(options).toMatchObject({ disableAutoFetch: true, disableStream: true, ...FONTS });
    expect(options).not.toHaveProperty("data");
    expect(options.worker).toBeInstanceOf(pdfjs.PDFWorker);
    expect(transportOf().length).toBe(5000);
    expect(transportOf().initialData).toBeNull();
    const doc = { numPages: 3 };
    open(doc);
    expect(await loading).toBe(doc);
    expect(hasReadFailure(doc as unknown as PDFDocumentProxy)).toBe(false);
    expect(pdfjs.log).toEqual([]);
  });

  it("reads the range pdf.js asks for and hands it over at the same position", async () => {
    pendingTask();
    const chunk = new Uint8Array([1, 2, 3, 4]);
    const readRange = vi.fn(async () => chunk);
    void loadPdfFromRanges(5000, readRange);
    transportOf().requestDataRange(1000, 1004);
    await tick();
    expect(readRange.mock.calls).toEqual([[1000, 1004]]);
    expect(transportOf().received).toEqual([[1000, chunk]]);
  });

  it("fails with the reason and stops the worker, without waiting for pdf.js, when a range cannot be read while opening", async () => {
    pendingTask();
    const loading = loadPdfFromRanges(
      5000,
      vi.fn(async () => {
        throw "Failed to read file: gone";
      }),
    );
    transportOf().requestDataRange(0, 100);
    await expect(loading).rejects.toBe("Failed to read file: gone");
    // pdf.js の破棄は終わっていない（範囲を待つ処理が決着しない）。worker は止めてある
    expect(pdfjs.log).toEqual(["task.destroy", "worker.destroy"]);
    expect(transportOf().received).toEqual([]);
  });

  it("treats a range shorter than asked as a failure instead of handing it over", async () => {
    pendingTask();
    const loading = loadPdfFromRanges(
      5000,
      vi.fn(async () => new Uint8Array(3)),
    );
    transportOf().requestDataRange(1000, 1004);
    await expect(loading).rejects.toThrow("the file changed while it was open");
    expect(pdfjs.log).toEqual(["task.destroy", "worker.destroy"]);
    expect(transportOf().received).toEqual([]);
  });

  it("stops the worker when pdf.js cannot open the file as a PDF", async () => {
    const { failToOpen } = pendingTask();
    const loading = loadPdfFromRanges(5000, vi.fn());
    failToOpen(new Error("Invalid PDF structure."));
    await expect(loading).rejects.toThrow("Invalid PDF structure.");
    expect(pdfjs.log).toEqual(["task.destroy", "worker.destroy"]);
  });

  it("stops only once when a second range fails after the first", async () => {
    pendingTask();
    const loading = loadPdfFromRanges(
      5000,
      vi.fn(async () => {
        throw "Failed to read file: gone";
      }),
    );
    transportOf().requestDataRange(0, 100);
    transportOf().requestDataRange(200, 300);
    await expect(loading).rejects.toBe("Failed to read file: gone");
    await tick();
    expect(pdfjs.log).toEqual(["task.destroy", "worker.destroy"]);
  });
});

describe("a document whose file cannot be read any more after it was opened", () => {
  const gone = async () => {
    throw "Failed to read file: gone";
  };

  it("is marked as unreadable, and its worker is stopped without waiting for pdf.js", async () => {
    const { doc, transport } = await openRanges(undefined, vi.fn(gone));
    transport.requestDataRange(2000, 2100);
    await tick();
    expect(hasReadFailure(doc)).toBe(true);
    expect(pdfjs.log).toEqual(["task.destroy", "worker.destroy"]);
  });

  it("fails a page that is waiting for pdf.js with the reason the file could not be read", async () => {
    // 読めなくなると、pdf.js のページの取得は決着しないことがある
    const { doc, transport } = await openRanges(() => new Promise(() => {}), vi.fn(gone));
    const waiting = renderPageToDataUrl(doc, 2);
    transport.requestDataRange(2000, 2100);
    await expect(waiting).rejects.toBe("Failed to read file: gone");
  });

  it("fails a page with the reason, not with the pdf.js error, and without asking pdf.js", async () => {
    const { doc, transport } = await openRanges(undefined, vi.fn(gone));
    transport.requestDataRange(2000, 2100);
    await tick();
    await expect(renderPageToDataUrl(doc, 1)).rejects.toBe("Failed to read file: gone");
    expect(doc.getPage).not.toHaveBeenCalled();
  });

  it("has nothing left to destroy when it is closed", async () => {
    const { doc, transport } = await openRanges(undefined, vi.fn(gone));
    transport.requestDataRange(2000, 2100);
    await tick();
    await closePdf(doc);
    expect(pdfjs.log).toEqual(["task.destroy", "worker.destroy"]);
  });
});

describe("closePdf", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AAA");
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** render を呼ぶまで描き終わらないページ */
  function slowPage() {
    const rendering = deferred<void>();
    const page = {
      getViewport: () => ({ width: 10, height: 10 }),
      render: () => ({ promise: rendering.promise }),
    };
    return { page, finish: rendering.resolve, fail: rendering.reject };
  }

  it("destroys a document opened from the whole file", async () => {
    const destroy = vi.fn(async () => {});
    await closePdf({ destroy } as unknown as PDFDocumentProxy);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(pdfjs.log).toEqual([]);
  });

  it("destroys an idle document read by ranges, and stops its worker after pdf.js has finished", async () => {
    const { doc, finishDestroy } = await openRanges();
    const closing = closePdf(doc);
    await tick();
    expect(pdfjs.log).toEqual(["task.destroy"]);
    finishDestroy();
    await closing;
    expect(pdfjs.log).toEqual(["task.destroy", "task.destroyed", "worker.destroy"]);
  });

  it("waits for the pages being rendered before it destroys the document", async () => {
    const first = slowPage();
    const second = slowPage();
    const pages = [first.page, second.page];
    const { doc, finishDestroy } = await openRanges(async (n) => pages[n - 1]);
    const one = renderPageToDataUrl(doc, 1);
    const two = renderPageToDataUrl(doc, 2);
    const closing = closePdf(doc);
    await tick();
    expect(pdfjs.log).toEqual([]);
    first.finish();
    expect(await one).toBe("data:image/png;base64,AAA");
    await tick();
    // もう 1 ページが残っている
    expect(pdfjs.log).toEqual([]);
    second.finish();
    await two;
    await tick();
    expect(pdfjs.log).toEqual(["task.destroy"]);
    finishDestroy();
    await closing;
    expect(pdfjs.log).toEqual(["task.destroy", "task.destroyed", "worker.destroy"]);
  });

  it("destroys the document after a page being rendered has failed", async () => {
    const slow = slowPage();
    const { doc, finishDestroy } = await openRanges(async () => slow.page);
    const rendering = renderPageToDataUrl(doc, 1);
    const closing = closePdf(doc);
    slow.fail(new Error("broken page"));
    await expect(rendering).rejects.toThrow("broken page");
    finishDestroy();
    await closing;
    expect(pdfjs.log).toEqual(["task.destroy", "task.destroyed", "worker.destroy"]);
  });

  it("keeps handing ranges to pdf.js until the pages being rendered are done, and not after", async () => {
    const slow = slowPage();
    const { doc, transport, finishDestroy } = await openRanges(async () => slow.page);
    const rendering = renderPageToDataUrl(doc, 1);
    const closing = closePdf(doc);
    transport.requestDataRange(0, 4);
    await tick();
    expect(transport.received).toHaveLength(1);
    slow.finish();
    await rendering;
    await tick();
    transport.requestDataRange(8, 12);
    await tick();
    expect(transport.received).toHaveLength(1);
    finishDestroy();
    await closing;
  });

  it("refuses to render a page once the document is being closed", async () => {
    const slow = slowPage();
    const { doc, finishDestroy } = await openRanges(async () => slow.page);
    const rendering = renderPageToDataUrl(doc, 1);
    const closing = closePdf(doc);
    await expect(renderPageToDataUrl(doc, 2)).rejects.toThrow("PDF document not loaded");
    expect(doc.getPage).toHaveBeenCalledTimes(1);
    slow.finish();
    await rendering;
    finishDestroy();
    await closing;
  });

  it("destroys the document only once when it is closed twice", async () => {
    const { doc, finishDestroy } = await openRanges();
    const closings = [closePdf(doc), closePdf(doc)];
    finishDestroy();
    await Promise.all(closings);
    expect(pdfjs.log).toEqual(["task.destroy", "task.destroyed", "worker.destroy"]);
  });

  it("stops waiting when the file cannot be read any more while a page is being rendered", async () => {
    const slow = slowPage();
    const readRange = vi.fn(async () => {
      throw "Failed to read file: gone";
    });
    const { doc, transport } = await openRanges(async () => slow.page, readRange);
    const rendering = renderPageToDataUrl(doc, 1);
    rendering.catch(() => {});
    const closing = closePdf(doc);
    transport.requestDataRange(0, 4);
    await closing;
    await expect(rendering).rejects.toBe("Failed to read file: gone");
    expect(pdfjs.log).toEqual(["task.destroy", "worker.destroy"]);
  });

  it("ignores a range and a failure that arrive after the document was closed", async () => {
    const late = deferred<Uint8Array>();
    const lost = deferred<Uint8Array>();
    const readRange = vi
      .fn()
      .mockImplementationOnce(() => late.promise)
      .mockImplementationOnce(() => lost.promise);
    const { doc, transport, finishDestroy } = await openRanges(undefined, readRange);
    transport.requestDataRange(0, 2);
    transport.requestDataRange(2, 4);
    const closing = closePdf(doc);
    finishDestroy();
    await closing;
    late.resolve(new Uint8Array(2));
    lost.reject("Failed to read file: gone");
    await tick();
    expect(transport.received).toEqual([]);
    expect(hasReadFailure(doc)).toBe(false);
    expect(pdfjs.log).toEqual(["task.destroy", "task.destroyed", "worker.destroy"]);
  });
});

describe("endsLikePdf", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it("finds the mark at the end of a PDF", () => {
    expect(endsLikePdf(bytes("trailer\n<< /Size 8 >>\nstartxref\n1234\n%%EOF\n"))).toBe(true);
  });

  it("finds the mark at the very start and at the very end of the part", () => {
    expect(endsLikePdf(bytes("startxref\n12\n%%EOF"))).toBe(true);
    expect(endsLikePdf(bytes("%%EOF startxref"))).toBe(true);
    expect(endsLikePdf(bytes("startxref"))).toBe(true);
  });

  it("does not take a file that was cut off, or that is not a PDF, for a PDF", () => {
    expect(endsLikePdf(bytes("stream\n\x00\x01\x02 binary image data"))).toBe(false);
    expect(endsLikePdf(bytes("startxre"))).toBe(false);
    expect(endsLikePdf(bytes("tartxref"))).toBe(false);
    expect(endsLikePdf(bytes("startxreF"))).toBe(false);
    expect(endsLikePdf(bytes("start xref"))).toBe(false);
    expect(endsLikePdf(new Uint8Array(0))).toBe(false);
    expect(endsLikePdf(new Uint8Array(1024))).toBe(false);
  });

  it("looks at the last 1024 bytes of the file", () => {
    expect(PDF_TAIL_BYTES).toBe(1024);
  });
});

describe("renderPageToDataUrl", () => {
  const context = {} as CanvasRenderingContext2D;
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AAA");
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function docWithPage(renderResult: Promise<void> = Promise.resolve()) {
    const render = vi.fn(() => ({ promise: renderResult }));
    const getViewport = vi.fn(({ scale }: { scale: number }) => ({
      width: 300 * scale,
      height: 420 * scale,
    }));
    const getPage = vi.fn(async () => ({ getViewport, render }));
    return { doc: { getPage } as unknown as PDFDocumentProxy, getPage, getViewport, render };
  }

  it("renders the page at twice its size onto a canvas of the same size and returns a PNG", async () => {
    const { doc, getPage, getViewport, render } = docWithPage();
    expect(await renderPageToDataUrl(doc, 3)).toBe("data:image/png;base64,AAA");
    expect(getPage).toHaveBeenCalledWith(3);
    expect(getViewport).toHaveBeenCalledWith({ scale: 2 });
    const [{ canvas, canvasContext, viewport }] = render.mock.calls[0] as unknown as [
      { canvas: HTMLCanvasElement; canvasContext: unknown; viewport: unknown },
    ];
    expect([canvas.width, canvas.height]).toEqual([600, 840]);
    expect(canvasContext).toBe(context);
    expect(viewport).toEqual({ width: 600, height: 840 });
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith("image/png");
  });

  it("renders at the given scale", async () => {
    const { doc, getViewport } = docWithPage();
    await renderPageToDataUrl(doc, 1, 0.5);
    expect(getViewport).toHaveBeenCalledWith({ scale: 0.5 });
  });

  it("passes on the error of a page that cannot be rendered", async () => {
    const { doc } = docWithPage(Promise.reject(new Error("broken page")));
    await expect(renderPageToDataUrl(doc, 1)).rejects.toThrow("broken page");
    expect(hasReadFailure(doc)).toBe(false);
  });

  it("fails when the canvas has no 2d context", async () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    const { doc } = docWithPage();
    await expect(renderPageToDataUrl(doc, 1)).rejects.toThrow("Failed to get canvas 2d context");
  });
});
