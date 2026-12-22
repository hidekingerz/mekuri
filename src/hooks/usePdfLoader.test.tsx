// @vitest-environment happy-dom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openPdfFile } from "../api/pdfFile";
import { hasReadFailure, renderPageToDataUrl } from "../utils/pdf";
import { usePdfLoader } from "./usePdfLoader";

vi.mock("../api/pdfFile", () => ({ openPdfFile: vi.fn() }));
vi.mock("../utils/pdf", () => ({ hasReadFailure: vi.fn(), renderPageToDataUrl: vi.fn() }));

type Render = { path: string | null; pageCount: number; loading: boolean; error: string | null };
let renders: Render[] = [];
let getPage: (pageIndex: number) => Promise<string> = async () => "";
const last = () => renders[renders.length - 1];
function Probe({ path }: { path: string | null }) {
  const result = usePdfLoader(path);
  getPage = result.getPageDataUrl;
  renders.push({
    path,
    pageCount: result.pageCount,
    loading: result.loading,
    error: result.error,
  });
  return null;
}

beforeEach(() => {
  renders = [];
  // a.pdf は 5 ページ、それ以外は 3 ページの文書を返す
  vi.mocked(openPdfFile).mockImplementation(
    async (path: string) => ({ numPages: path === "/a.pdf" ? 5 : 3, destroy: vi.fn() }) as never,
  );
  vi.mocked(hasReadFailure).mockReturnValue(false);
  // どの文書で描いたかが分かるよう、文書のページ数とページ番号を返す
  vi.mocked(renderPageToDataUrl).mockImplementation(
    async (doc, pageNumber) => `${doc.numPages}:${pageNumber}`,
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("usePdfLoader", () => {
  it("treats a PDF opened again after an archive as loading, not as the destroyed document", async () => {
    const view = render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    // アーカイブを開いているあいだは、PDF のパスが無い
    view.rerender(<Probe path={null} />);
    const back = renders.length;
    view.rerender(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    expect(renders[back]).toEqual({ path: "/a.pdf", pageCount: 0, loading: true, error: null });
    expect(openPdfFile).toHaveBeenCalledTimes(2);
  });

  it("treats another PDF as loading on its first render", async () => {
    const view = render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    const next = renders.length;
    view.rerender(<Probe path="/b.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(3));
    expect(renders[next]).toEqual({ path: "/b.pdf", pageCount: 0, loading: true, error: null });
  });

  it("destroys a document that arrives after the file was changed", async () => {
    let finish: (doc: unknown) => void = () => {};
    const late = { numPages: 9, destroy: vi.fn() };
    vi.mocked(openPdfFile).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve as (doc: unknown) => void;
        }) as never,
    );
    const view = render(<Probe path="/slow.pdf" />);
    await waitFor(() => expect(openPdfFile).toHaveBeenCalledTimes(1));
    view.rerender(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    finish(late);
    await waitFor(() => expect(late.destroy).toHaveBeenCalledTimes(1));
    expect(last()?.pageCount).toBe(5);
  });

  it("reports a file that cannot be opened and stops loading", async () => {
    vi.mocked(openPdfFile).mockRejectedValueOnce(
      "Failed to read file: No such file or directory (os error 2)",
    );
    render(<Probe path="/gone.pdf" />);
    await waitFor(() => expect(last()?.loading).toBe(false));
    expect(last()).toEqual({
      path: "/gone.pdf",
      pageCount: 0,
      loading: false,
      error: "Failed to read file: No such file or directory (os error 2)",
    });
  });

  it("ignores a failure that arrives after the file was changed", async () => {
    let failLate: (err: unknown) => void = () => {};
    vi.mocked(openPdfFile).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          failLate = reject;
        }) as never,
    );
    const view = render(<Probe path="/slow.pdf" />);
    await waitFor(() => expect(openPdfFile).toHaveBeenCalledTimes(1));
    view.rerender(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    failLate("Failed to read file: Permission denied (os error 13)");
    await Promise.resolve();
    expect(last()).toEqual({ path: "/a.pdf", pageCount: 5, loading: false, error: null });
  });
});

describe("pages of a document whose file could not be read any more", () => {
  /** いまの文書（a.pdf、5 ページ）を、読めなくなって破棄した文書にする */
  async function openThenLoseTheFile() {
    const view = render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    const lost = await vi.mocked(openPdfFile).mock.results[0].value;
    vi.mocked(hasReadFailure).mockImplementation((doc) => doc === lost);
    return view;
  }

  it("renders pages from the document as long as it can be read", async () => {
    render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    expect(await getPage(2)).toBe("5:3");
    expect(openPdfFile).toHaveBeenCalledTimes(1);
  });

  it("opens the file again once for the two pages of a spread and renders them from it", async () => {
    await openThenLoseTheFile();
    vi.mocked(openPdfFile).mockResolvedValueOnce({ numPages: 7, destroy: vi.fn() } as never);
    expect(await Promise.all([getPage(0), getPage(1)])).toEqual(["7:1", "7:2"]);
    expect(openPdfFile).toHaveBeenCalledTimes(2);
    expect(openPdfFile).toHaveBeenLastCalledWith("/a.pdf");
    // 開き直した文書を使い続ける
    expect(await getPage(2)).toBe("7:3");
    expect(openPdfFile).toHaveBeenCalledTimes(2);
  });

  it("fails with the reason while the file still cannot be read, and tries again next time", async () => {
    await openThenLoseTheFile();
    vi.mocked(openPdfFile).mockRejectedValueOnce("Failed to read file: gone");
    await expect(getPage(0)).rejects.toBe("Failed to read file: gone");
    vi.mocked(openPdfFile).mockResolvedValueOnce({ numPages: 7, destroy: vi.fn() } as never);
    expect(await getPage(0)).toBe("7:1");
  });

  it("drops a document opened again after the viewer moved to another file", async () => {
    const view = await openThenLoseTheFile();
    let finish: (doc: unknown) => void = () => {};
    const late = { numPages: 9, destroy: vi.fn() };
    vi.mocked(openPdfFile).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve as (doc: unknown) => void;
        }) as never,
    );
    const pending = getPage(0);
    pending.catch(() => {});
    view.rerender(<Probe path="/b.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(3));
    finish(late);
    await expect(pending).rejects.toThrow("PDF document not loaded");
    expect(late.destroy).toHaveBeenCalled();
    // 移った先の文書はそのまま使える
    expect(await getPage(0)).toBe("3:1");
  });
});
