import { beforeEach, describe, expect, it, vi } from "vitest";
import { toCoverJpeg } from "../utils/coverImage";
import { closePdf, renderPageToDataUrl } from "../utils/pdf";
import {
  analyzeArchiveContents,
  extractNestedArchive,
  getArchiveImage,
  listArchiveImages,
} from "./archive";
import { createThumb, firstPageDataUrl } from "./coverSource";
import { openPdfFile } from "./pdfFile";
import { readThumb, saveThumb } from "./thumbs";

vi.mock("./archive", () => ({
  analyzeArchiveContents: vi.fn(),
  getArchiveImage: vi.fn(),
  extractNestedArchive: vi.fn(),
  listArchiveImages: vi.fn(),
}));
vi.mock("./pdfFile", () => ({ openPdfFile: vi.fn() }));
vi.mock("./thumbs", () => ({
  readThumb: vi.fn(),
  saveThumb: vi.fn(),
  thumbKey: vi.fn(async () => "k"),
}));
vi.mock("./covers", () => ({ saveCover: vi.fn() }));
vi.mock("../utils/coverImage", () => ({ toCoverJpeg: vi.fn() }));
vi.mock("../utils/pdf", () => ({ closePdf: vi.fn(), renderPageToDataUrl: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("firstPageDataUrl", () => {
  it("uses the first image of an image archive", async () => {
    vi.mocked(analyzeArchiveContents).mockResolvedValue({
      type: "Images",
      names: ["1.jpg", "2.jpg"],
    });
    vi.mocked(getArchiveImage).mockResolvedValue("data:image/jpeg;base64,AAA");
    expect(await firstPageDataUrl("/b/a.zip")).toBe("data:image/jpeg;base64,AAA");
    expect(getArchiveImage).toHaveBeenCalledWith("/b/a.zip", "1.jpg");
  });

  it("uses the first image of the first nested archive", async () => {
    vi.mocked(analyzeArchiveContents).mockResolvedValue({
      type: "NestedArchives",
      names: ["v1.zip", "v2.zip"],
    });
    vi.mocked(extractNestedArchive).mockResolvedValue("/tmp/v1.zip");
    vi.mocked(listArchiveImages).mockResolvedValue(["p1.png", "p2.png"]);
    vi.mocked(getArchiveImage).mockResolvedValue("data:image/png;base64,BBB");
    expect(await firstPageDataUrl("/b/a.zip")).toBe("data:image/png;base64,BBB");
    expect(extractNestedArchive).toHaveBeenCalledWith("/b/a.zip", "v1.zip");
    expect(getArchiveImage).toHaveBeenCalledWith("/tmp/v1.zip", "p1.png");
  });

  it("renders page 1 of a pdf", async () => {
    const pdf = { numPages: 3 };
    vi.mocked(openPdfFile).mockResolvedValue(pdf as never);
    vi.mocked(renderPageToDataUrl).mockResolvedValue("data:image/png;base64,CCC");
    expect(await firstPageDataUrl("/b/a.PDF")).toBe("data:image/png;base64,CCC");
    expect(openPdfFile).toHaveBeenCalledWith("/b/a.PDF");
    expect(renderPageToDataUrl).toHaveBeenCalledWith(pdf, 1, 0.5);
    expect(vi.mocked(closePdf).mock.calls).toEqual([[pdf]]);
  });

  it("closes the pdf only after page 1 has been rendered, and waits for it to be closed", async () => {
    const order: string[] = [];
    let finishClose: () => void = () => {};
    vi.mocked(openPdfFile).mockResolvedValue({ numPages: 3 } as never);
    vi.mocked(renderPageToDataUrl).mockImplementation(async () => {
      order.push("render");
      return "data:image/png;base64,CCC";
    });
    vi.mocked(closePdf).mockImplementation(() => {
      order.push("close");
      return new Promise<void>((resolve) => {
        finishClose = resolve;
      });
    });
    let done = false;
    const result = firstPageDataUrl("/b/a.pdf").then((url) => {
      done = true;
      return url;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(["render", "close"]);
    expect(done).toBe(false);
    finishClose();
    expect(await result).toBe("data:image/png;base64,CCC");
  });

  it("closes the pdf when page 1 cannot be rendered", async () => {
    const pdf = { numPages: 3 };
    vi.mocked(openPdfFile).mockResolvedValue(pdf as never);
    vi.mocked(renderPageToDataUrl).mockRejectedValue(new Error("broken page"));
    await expect(firstPageDataUrl("/b/a.pdf")).rejects.toThrow("broken page");
    expect(vi.mocked(closePdf).mock.calls).toEqual([[pdf]]);
  });

  it("rejects an archive without images", async () => {
    vi.mocked(analyzeArchiveContents).mockResolvedValue({ type: "Empty" });
    await expect(firstPageDataUrl("/b/a.zip")).rejects.toThrow();
    vi.mocked(analyzeArchiveContents).mockResolvedValue({
      type: "NestedArchives",
      names: ["v1.zip"],
    });
    vi.mocked(extractNestedArchive).mockResolvedValue("/tmp/v1.zip");
    vi.mocked(listArchiveImages).mockResolvedValue([]);
    await expect(firstPageDataUrl("/b/a.zip")).rejects.toThrow();
  });
});

describe("createThumb", () => {
  const book = { path: "/b/a.zip", size: 1, modified_ms: 2 };

  it("returns the saved thumb without rendering", async () => {
    vi.mocked(readThumb).mockResolvedValue("data:image/jpeg;base64,SAVED");
    expect(await createThumb(book)).toBe("data:image/jpeg;base64,SAVED");
    expect(analyzeArchiveContents).not.toHaveBeenCalled();
    expect(saveThumb).not.toHaveBeenCalled();
  });

  it("renders, saves and returns a data URL when nothing is saved", async () => {
    vi.mocked(readThumb).mockResolvedValue(null);
    vi.mocked(analyzeArchiveContents).mockResolvedValue({ type: "Images", names: ["1.jpg"] });
    vi.mocked(getArchiveImage).mockResolvedValue("data:image/png;base64,AAA");
    vi.mocked(toCoverJpeg).mockResolvedValue("JPEG");
    expect(await createThumb(book)).toBe("data:image/jpeg;base64,JPEG");
    expect(saveThumb).toHaveBeenCalledWith("k", "JPEG");
  });

  it("rejects when no page can be rendered", async () => {
    vi.mocked(readThumb).mockResolvedValue(null);
    vi.mocked(analyzeArchiveContents).mockResolvedValue({ type: "Images", names: [] });
    vi.mocked(getArchiveImage).mockRejectedValue(new Error("none"));
    await expect(createThumb(book)).rejects.toThrow();
    expect(saveThumb).not.toHaveBeenCalled();
  });
});
