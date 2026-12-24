import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPdfFromBytes } from "./pdf";

const pdfjs = vi.hoisted(() => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(),
}));
vi.mock("pdfjs-dist", () => pdfjs);

// 本物と同じく、読み込みの破棄（destroy）は worker の応答を待つ。ここでは終わらせない
function loadingTask(promise: Promise<unknown>) {
  const task = { promise, destroy: vi.fn(() => new Promise<void>(() => {})) };
  pdfjs.getDocument.mockReturnValue(task);
  return task;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("loadPdfFromBytes", () => {
  it("gives pdf.js the bytes with the CMap and standard font locations", async () => {
    const doc = { numPages: 3 };
    const task = loadingTask(Promise.resolve(doc));
    const bytes = new Uint8Array([1, 2, 3]);

    await expect(loadPdfFromBytes(bytes)).resolves.toBe(doc);

    expect(pdfjs.getDocument).toHaveBeenCalledWith({
      data: bytes,
      cMapUrl: "/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
    });
    expect(task.destroy).not.toHaveBeenCalled();
  });

  it("destroys the loading task when the PDF does not open, and reports why without waiting for that", async () => {
    const reason = new Error("Invalid PDF structure.");
    const task = loadingTask(Promise.reject(reason));

    await expect(loadPdfFromBytes(new Uint8Array([1]))).rejects.toBe(reason);

    expect(task.destroy).toHaveBeenCalledTimes(1);
  });
});
