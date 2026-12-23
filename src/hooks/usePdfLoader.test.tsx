// @vitest-environment happy-dom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openPdfFile } from "../api/pdfFile";
import { closePdf, hasReadFailure, renderPageToDataUrl } from "../utils/pdf";
import { usePdfLoader } from "./usePdfLoader";

vi.mock("../api/pdfFile", () => ({ openPdfFile: vi.fn() }));
vi.mock("../utils/pdf", () => ({
  closePdf: vi.fn(),
  hasReadFailure: vi.fn(),
  renderPageToDataUrl: vi.fn(),
}));

type Render = { path: string | null; pageCount: number; loading: boolean; error: string | null };
let renders: Render[] = [];
let getPage: (pageIndex: number) => Promise<string> = async () => "";
const last = () => renders[renders.length - 1];
/** n 回目に開いた文書 */
const opened = (n: number) => vi.mocked(openPdfFile).mock.results[n - 1].value;
const closed = () => vi.mocked(closePdf).mock.calls.map(([doc]) => doc);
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
    async (path: string) => ({ numPages: path === "/a.pdf" ? 5 : 3 }) as never,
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

  it("closes the document when the viewer moves to another file, and when it goes away", async () => {
    const view = render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    expect(closed()).toEqual([]);
    view.rerender(<Probe path="/b.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(3));
    expect(closed()).toEqual([await opened(1)]);
    view.unmount();
    expect(closed()).toEqual([await opened(1), await opened(2)]);
  });

  it("does not render from the previous document while the next file is being opened", async () => {
    vi.mocked(openPdfFile).mockImplementationOnce(async () => ({ numPages: 5 }) as never);
    const view = render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    vi.mocked(openPdfFile).mockImplementationOnce(() => new Promise(() => {}) as never);
    view.rerender(<Probe path="/slow.pdf" />);
    await expect(getPage(0)).rejects.toThrow("PDF document not loaded");
    expect(renderPageToDataUrl).not.toHaveBeenCalled();
  });

  it("closes a document that arrives after the file was changed", async () => {
    let finish: (doc: unknown) => void = () => {};
    const late = { numPages: 9 };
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
    await waitFor(() => expect(closed()).toEqual([late]));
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
    const before = renders.length;
    await act(async () => {
      failLate("Failed to read file: Permission denied (os error 13)");
    });
    // 遅れて届いた失敗で、いまのファイルの表示は変わらない（描き直しも起きない）
    expect(renders.length).toBe(before);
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
    vi.mocked(openPdfFile).mockResolvedValueOnce({ numPages: 7 } as never);
    let pages: string[] = [];
    await act(async () => {
      pages = await Promise.all([getPage(0), getPage(1)]);
    });
    expect(pages).toEqual(["7:1", "7:2"]);
    expect(openPdfFile).toHaveBeenCalledTimes(2);
    expect(openPdfFile).toHaveBeenLastCalledWith("/a.pdf");
    // 開き直した文書を使い続ける
    expect(await getPage(2)).toBe("7:3");
    expect(openPdfFile).toHaveBeenCalledTimes(2);
    // 開き直した文書は、使い続けるので閉じない
    expect(closed()).not.toContain(await opened(2));
  });

  it("shows the number of pages of the file opened again", async () => {
    await openThenLoseTheFile();
    vi.mocked(openPdfFile).mockResolvedValueOnce({ numPages: 7 } as never);
    await act(async () => {
      await getPage(0);
    });
    expect(last()).toEqual({ path: "/a.pdf", pageCount: 7, loading: false, error: null });
  });

  it("fails with the reason while the file still cannot be read, and tries again next time", async () => {
    await openThenLoseTheFile();
    vi.mocked(openPdfFile).mockRejectedValueOnce("Failed to read file: gone");
    await expect(getPage(0)).rejects.toBe("Failed to read file: gone");
    vi.mocked(openPdfFile).mockResolvedValueOnce({ numPages: 7 } as never);
    let page = "";
    await act(async () => {
      page = await getPage(0);
    });
    expect(page).toBe("7:1");
  });

  it("opens the file shown now again, not the file opened first", async () => {
    const view = render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    view.rerender(<Probe path="/b.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(3));
    const lost = await opened(2);
    vi.mocked(hasReadFailure).mockImplementation((doc) => doc === lost);
    vi.mocked(openPdfFile).mockResolvedValueOnce({ numPages: 7 } as never);
    await act(async () => {
      await getPage(0);
    });
    expect(openPdfFile).toHaveBeenLastCalledWith("/b.pdf");
  });

  it("does not use the previous file, still being opened again, for the pages of the next file", async () => {
    const view = await openThenLoseTheFile();
    const lostA = await opened(1);
    let finishA: (doc: unknown) => void = () => {};
    vi.mocked(openPdfFile).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishA = resolve as (doc: unknown) => void;
        }) as never,
    );
    const pendingA = getPage(0);
    pendingA.catch(() => {});
    view.rerender(<Probe path="/b.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(3));
    const lostB = await opened(3);
    vi.mocked(hasReadFailure).mockImplementation((doc) => doc === lostA || doc === lostB);
    vi.mocked(openPdfFile).mockResolvedValueOnce({ numPages: 8 } as never);
    const pendingB = getPage(0);
    finishA({ numPages: 9 });
    let page = "";
    await act(async () => {
      page = await pendingB;
    });
    expect(page).toBe("8:1");
    expect(last()?.pageCount).toBe(8);
  });

  it("drops a document opened again after the viewer moved to another file", async () => {
    const view = await openThenLoseTheFile();
    let finish: (doc: unknown) => void = () => {};
    const late = { numPages: 9 };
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
    expect(closed()).toContain(late);
    expect(last()?.pageCount).toBe(3);
    // 移った先の文書はそのまま使える
    expect(await getPage(0)).toBe("3:1");
  });
});
