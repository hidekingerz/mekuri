import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPdfFromBytes, loadPdfFromRanges } from "../utils/pdf";
import { fileLength, readFileRange } from "./directory";
import { openPdfFile, RANGE_LOADING_MIN_BYTES } from "./pdfFile";

vi.mock("./directory", () => ({ fileLength: vi.fn(), readFileRange: vi.fn() }));
vi.mock("../utils/pdf", () => ({ loadPdfFromBytes: vi.fn(), loadPdfFromRanges: vi.fn() }));

/** ファイルの終わりの 1024 バイト。PDF なら、終わりの目印（startxref）がある */
const tailOf = (text: string) => new TextEncoder().encode(text.padStart(1024, " "));
const PDF_TAIL = tailOf("trailer\n<< /Size 8 >>\nstartxref\n1234\n%%EOF\n");
const CUT_TAIL = tailOf("stream of an image that was cut off");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("openPdfFile", () => {
  it("reads a file smaller than 32 MiB in one call and opens it from the bytes", async () => {
    const doc = { numPages: 3 };
    const bytes = new Uint8Array([37, 80, 68, 70]);
    vi.mocked(fileLength).mockResolvedValue(RANGE_LOADING_MIN_BYTES - 1);
    vi.mocked(readFileRange).mockResolvedValue(bytes);
    vi.mocked(loadPdfFromBytes).mockResolvedValue(doc as never);

    expect(await openPdfFile("/b/a.pdf")).toBe(doc);
    expect(vi.mocked(readFileRange).mock.calls).toEqual([
      ["/b/a.pdf", 0, RANGE_LOADING_MIN_BYTES - 1],
    ]);
    expect(loadPdfFromBytes).toHaveBeenCalledWith(bytes);
    expect(loadPdfFromRanges).not.toHaveBeenCalled();
  });

  it("opens an empty file from its (empty) bytes, so that it is refused as empty", async () => {
    vi.mocked(fileLength).mockResolvedValue(0);
    vi.mocked(readFileRange).mockResolvedValue(new Uint8Array(0));
    vi.mocked(loadPdfFromBytes).mockRejectedValue(new Error("The PDF file is empty"));
    await expect(openPdfFile("/b/a.pdf")).rejects.toThrow("The PDF file is empty");
    expect(loadPdfFromRanges).not.toHaveBeenCalled();
  });

  it("opens a file of 32 MiB or more by reading only its end, and reads each range from the same path", async () => {
    const doc = { numPages: 3 };
    vi.mocked(fileLength).mockResolvedValue(RANGE_LOADING_MIN_BYTES);
    vi.mocked(readFileRange).mockResolvedValueOnce(PDF_TAIL);
    vi.mocked(loadPdfFromRanges).mockResolvedValue(doc as never);

    expect(await openPdfFile("/b/a.pdf")).toBe(doc);
    // 読むのは終わりの 1024 バイトだけ。ファイルの大きさを添えて、変わっていたら失敗させる
    expect(vi.mocked(readFileRange).mock.calls).toEqual([
      ["/b/a.pdf", RANGE_LOADING_MIN_BYTES - 1024, 1024, RANGE_LOADING_MIN_BYTES],
    ]);
    expect(loadPdfFromBytes).not.toHaveBeenCalled();
    const [length, readRange] = vi.mocked(loadPdfFromRanges).mock.calls[0];
    expect(length).toBe(RANGE_LOADING_MIN_BYTES);
    // pdf.js は「begin から end の手前まで」を求める。Rust には、位置と長さで頼む
    const chunk = new Uint8Array([1, 2, 3]);
    vi.mocked(readFileRange).mockResolvedValueOnce(chunk);
    expect(await readRange(1000, 1003)).toBe(chunk);
    expect(readFileRange).toHaveBeenLastCalledWith("/b/a.pdf", 1000, 3, RANGE_LOADING_MIN_BYTES);
  });

  it("reads a file of 32 MiB or more in one call when its end does not look like a PDF", async () => {
    const doc = { numPages: 3 };
    const length = RANGE_LOADING_MIN_BYTES + 500;
    const bytes = new Uint8Array([37, 80, 68, 70]);
    vi.mocked(fileLength).mockResolvedValue(length);
    vi.mocked(readFileRange).mockResolvedValueOnce(CUT_TAIL).mockResolvedValueOnce(bytes);
    vi.mocked(loadPdfFromBytes).mockResolvedValue(doc as never);

    expect(await openPdfFile("/b/a.pdf")).toBe(doc);
    expect(vi.mocked(readFileRange).mock.calls).toEqual([
      ["/b/a.pdf", length - 1024, 1024, length],
      ["/b/a.pdf", 0, length],
    ]);
    expect(loadPdfFromBytes).toHaveBeenCalledWith(bytes);
    expect(loadPdfFromRanges).not.toHaveBeenCalled();
  });

  it("fails with the reason when the end of a large file cannot be read", async () => {
    vi.mocked(fileLength).mockResolvedValue(RANGE_LOADING_MIN_BYTES);
    vi.mocked(readFileRange).mockRejectedValue("Failed to read file: gone");
    await expect(openPdfFile("/b/a.pdf")).rejects.toBe("Failed to read file: gone");
    // 読めなかったのに、続けて全体を読みに行かない
    expect(readFileRange).toHaveBeenCalledTimes(1);
    expect(loadPdfFromBytes).not.toHaveBeenCalled();
    expect(loadPdfFromRanges).not.toHaveBeenCalled();
  });

  it("is 32 MiB", () => {
    expect(RANGE_LOADING_MIN_BYTES).toBe(33554432);
  });

  it("fails with the reason when the file cannot be opened, without reading it", async () => {
    vi.mocked(fileLength).mockRejectedValue("Failed to read file: Permission denied (os error 13)");
    await expect(openPdfFile("/b/a.pdf")).rejects.toBe(
      "Failed to read file: Permission denied (os error 13)",
    );
    expect(readFileRange).not.toHaveBeenCalled();
    expect(loadPdfFromBytes).not.toHaveBeenCalled();
    expect(loadPdfFromRanges).not.toHaveBeenCalled();
  });
});
