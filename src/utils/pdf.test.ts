// @vitest-environment happy-dom
import type { PDFDocumentProxy } from "pdfjs-dist";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasReadFailure, loadPdfFromBytes, loadPdfFromRanges, renderPageToDataUrl } from "./pdf";

// pdf.js の代わり。範囲を渡す口（PDFDataRangeTransport）は、渡された範囲を控えるだけにする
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
    abort() {}
  }
  return {
    PDFDataRangeTransport,
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: vi.fn(),
  };
});
vi.mock("pdfjs-dist", () => pdfjs);

type Transport = InstanceType<typeof pdfjs.PDFDataRangeTransport>;
type Task = { promise: Promise<unknown>; destroy: ReturnType<typeof vi.fn> };

const FONTS = {
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/standard_fonts/",
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** getDocument が返す読み込み。open で文書を返し、それまでは開いている途中 */
function pendingTask() {
  let open: (doc: unknown) => void = () => {};
  const task: Task = {
    promise: new Promise((resolve) => {
      open = resolve;
    }),
    destroy: vi.fn(async () => {}),
  };
  pdfjs.getDocument.mockReturnValue(task);
  return { task, open };
}
const transportOf = () => pdfjs.getDocument.mock.calls[0][0].range as Transport;

beforeEach(() => {
  pdfjs.getDocument.mockReset();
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
  it("opens the document by its length, without fetching the parts that are not shown", async () => {
    const { open } = pendingTask();
    const loading = loadPdfFromRanges(5000, vi.fn());
    const options = pdfjs.getDocument.mock.calls[0][0];
    expect(options).toMatchObject({ disableAutoFetch: true, disableStream: true, ...FONTS });
    expect(options).not.toHaveProperty("data");
    expect(transportOf().length).toBe(5000);
    expect(transportOf().initialData).toBeNull();
    const doc = { numPages: 3 };
    open(doc);
    expect(await loading).toBe(doc);
    expect(hasReadFailure(doc as unknown as PDFDocumentProxy)).toBe(false);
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

  it("fails with the reason and destroys the loading when a range cannot be read while opening", async () => {
    const { task } = pendingTask();
    const loading = loadPdfFromRanges(
      5000,
      vi.fn(async () => {
        throw "Failed to read file: gone";
      }),
    );
    transportOf().requestDataRange(0, 100);
    await expect(loading).rejects.toBe("Failed to read file: gone");
    expect(task.destroy).toHaveBeenCalledTimes(1);
    expect(transportOf().received).toEqual([]);
  });

  it("treats a range shorter than asked as a failure instead of handing it over", async () => {
    const { task } = pendingTask();
    const loading = loadPdfFromRanges(
      5000,
      vi.fn(async () => new Uint8Array(3)),
    );
    transportOf().requestDataRange(1000, 1004);
    await expect(loading).rejects.toThrow("the file changed while it was open");
    expect(task.destroy).toHaveBeenCalledTimes(1);
    expect(transportOf().received).toEqual([]);
  });

  it("ignores a range and a failure that arrive after pdf.js aborted the transport", async () => {
    const { task } = pendingTask();
    let deliver: (chunk: Uint8Array) => void = () => {};
    let fail: (reason: unknown) => void = () => {};
    const readRange = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Uint8Array>((resolve) => {
            deliver = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Uint8Array>((_, reject) => {
            fail = reject;
          }),
      );
    void loadPdfFromRanges(5000, readRange);
    const transport = transportOf();
    transport.requestDataRange(0, 2);
    transport.requestDataRange(2, 4);
    transport.abort();
    deliver(new Uint8Array(2));
    fail("Failed to read file: gone");
    await tick();
    expect(transport.received).toEqual([]);
    expect(task.destroy).not.toHaveBeenCalled();
  });
});

describe("a document whose file cannot be read any more after it was opened", () => {
  async function openThenFail(reason: unknown) {
    const { task, open } = pendingTask();
    const readRange = vi.fn(async () => {
      throw reason;
    });
    const loading = loadPdfFromRanges(5000, readRange);
    const doc = {
      numPages: 3,
      getPage: vi.fn(async () => {
        throw new Error("Transport destroyed");
      }),
    } as unknown as PDFDocumentProxy;
    open(doc);
    await loading;
    transportOf().requestDataRange(2000, 2100);
    await tick();
    return { task, doc };
  }

  it("is destroyed and marked as unreadable", async () => {
    const { task, doc } = await openThenFail("Failed to read file: gone");
    expect(task.destroy).toHaveBeenCalledTimes(1);
    expect(hasReadFailure(doc)).toBe(true);
  });

  it("fails to render a page with the reason the file could not be read, not with the pdf.js error", async () => {
    const { doc } = await openThenFail("Failed to read file: gone");
    await expect(renderPageToDataUrl(doc, 1)).rejects.toBe("Failed to read file: gone");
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
