// @vitest-environment happy-dom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileBytes } from "../api/directory";
import { loadPdfFromBytes } from "../utils/pdf";
import { usePdfLoader } from "./usePdfLoader";

vi.mock("../api/directory", () => ({ readFileBytes: vi.fn() }));
vi.mock("../utils/pdf", () => ({ loadPdfFromBytes: vi.fn(), renderPageToDataUrl: vi.fn() }));

type Render = { path: string | null; pageCount: number; loading: boolean };
let renders: Render[] = [];
const last = () => renders[renders.length - 1];
function Probe({ path }: { path: string | null }) {
  const result = usePdfLoader(path);
  renders.push({ path, pageCount: result.pageCount, loading: result.loading });
  return null;
}

beforeEach(() => {
  renders = [];
  // パスをそのまま中身にして、a.pdf は 5 ページ、それ以外は 3 ページの文書を返す
  vi.mocked(readFileBytes).mockImplementation(async (path: string) =>
    new TextEncoder().encode(path),
  );
  vi.mocked(loadPdfFromBytes).mockImplementation(
    async (data: Uint8Array) =>
      ({
        numPages: new TextDecoder().decode(data) === "/a.pdf" ? 5 : 3,
        destroy: vi.fn(),
      }) as never,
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
    expect(renders[back]).toEqual({ path: "/a.pdf", pageCount: 0, loading: true });
    expect(readFileBytes).toHaveBeenCalledTimes(2);
  });

  it("treats another PDF as loading on its first render", async () => {
    const view = render(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    const next = renders.length;
    view.rerender(<Probe path="/b.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(3));
    expect(renders[next]).toEqual({ path: "/b.pdf", pageCount: 0, loading: true });
  });

  it("destroys a document that arrives after the file was changed", async () => {
    let finish: (doc: unknown) => void = () => {};
    const late = { numPages: 9, destroy: vi.fn() };
    vi.mocked(loadPdfFromBytes).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve as (doc: unknown) => void;
        }) as never,
    );
    const view = render(<Probe path="/slow.pdf" />);
    await waitFor(() => expect(loadPdfFromBytes).toHaveBeenCalledTimes(1));
    view.rerender(<Probe path="/a.pdf" />);
    await waitFor(() => expect(last()?.pageCount).toBe(5));
    finish(late);
    await waitFor(() => expect(late.destroy).toHaveBeenCalledTimes(1));
    expect(last()?.pageCount).toBe(5);
  });
});
