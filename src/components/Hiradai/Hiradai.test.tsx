// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createThumb } from "../../api/coverSource";
import { collectBooks, existingDirs } from "../../api/directory";
import { getFavorites } from "../../api/favorites";
import { onFileChanged } from "../../api/fileEvents";
import {
  getHiradaiSettings,
  migrateHiradaiFolders,
  setHiradaiCondition,
  setHiradaiTarget,
} from "../../api/hiradai";
import { readAllLastOpened } from "../../api/lastOpened";
import { useHiradai } from "../../hooks/useHiradai";
import type { DirectoryEntry } from "../../types";
import type { HiradaiCondition } from "../../types/hiradai";
import { shelfCount } from "../../utils/hiradai";
import { Hiradai } from "./Hiradai";

vi.mock("../../api/directory", () => ({ collectBooks: vi.fn(), existingDirs: vi.fn() }));
vi.mock("../../api/favorites", () => ({ getFavorites: vi.fn() }));
vi.mock("../../api/fileEvents", () => ({ onFileChanged: vi.fn() }));
vi.mock("../../api/hiradai", () => ({
  getHiradaiSettings: vi.fn(),
  migrateHiradaiFolders: vi.fn(),
  setHiradaiTarget: vi.fn(),
  setHiradaiCondition: vi.fn(),
}));
vi.mock("../../api/lastOpened", () => ({ readAllLastOpened: vi.fn() }));
vi.mock("../../api/coverSource", () => ({ createThumb: vi.fn() }));

const WIDTH = 600;
const COUNT = shelfCount(WIDTH);
const THUMB = "data:image/jpeg;base64,AAAA";

const entry = (path: string): DirectoryEntry => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  is_dir: false,
  is_archive: true,
  is_pdf: false,
  has_subfolders: false,
  size: 100,
  modified_ms: 1,
});

const MANGA = ["e.zip", "a.zip", "d.zip", "b.zip", "c.zip"].map((n) => entry(`/m/manga/${n}`));

let fileChanged: () => void = () => {};

function setup({
  condition = { kind: "unopened" } as HiradaiCondition,
  books = MANGA,
  lastOpened = new Map<string, number>(),
  folders = ["/m/manga", "/m/mag"],
} = {}) {
  vi.mocked(getFavorites).mockResolvedValue(["/m/manga", "/m/mag"]);
  vi.mocked(migrateHiradaiFolders).mockResolvedValue();
  vi.mocked(getHiradaiSettings).mockResolvedValue({ target: null, folders, condition });
  vi.mocked(existingDirs).mockImplementation(async (paths) => paths);
  vi.mocked(collectBooks).mockResolvedValue(books);
  vi.mocked(readAllLastOpened).mockImplementation(async () => new Map(lastOpened));
}

const onOpen = vi.fn();

function Harness({ width = WIDTH, favorites = 0 }: { width?: number; favorites?: number }) {
  const state = useHiradai(favorites, width);
  const [showingAll, setShowingAll] = useState(false);
  return (
    <Hiradai
      state={state}
      onOpen={onOpen}
      showingAll={showingAll}
      onShowAll={() => setShowingAll(true)}
      onBack={() => setShowingAll(false)}
    />
  );
}

async function renderHiradai(width = WIDTH) {
  const user = userEvent.setup();
  render(<Harness width={width} />);
  await screen.findByRole("list", { name: "平台" });
  await waitFor(() =>
    expect(screen.getByRole("list", { name: "平台" }).getAttribute("aria-busy")).not.toBe("true"),
  );
  return user;
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const bookPaths = (label: string) =>
  within(screen.getByRole("list", { name: label }))
    .getAllByRole("button")
    .map((b) => b.getAttribute("data-path"));

// IntersectionObserver は happy-dom に無い。観察した要素をすぐ「見えた」と知らせる偽物にする
class VisibleObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe(el: Element) {
    this.callback(
      [{ target: el, isIntersecting: true } as unknown as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", VisibleObserver);
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.mocked(onFileChanged).mockImplementation(async (listener) => {
    fileChanged = listener;
    return () => {};
  });
  vi.mocked(createThumb).mockResolvedValue(THUMB);
  vi.mocked(setHiradaiTarget).mockResolvedValue();
  vi.mocked(setHiradaiCondition).mockResolvedValue();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Hiradai", () => {
  it("shows picks with obi text and opens a book on double click", async () => {
    setup();
    const user = await renderHiradai();
    expect(screen.getByRole("heading", { name: "平台" })).toBeTruthy();
    const list = screen.getByRole("list", { name: "平台" });
    const books = within(list).getAllByRole("button");
    expect(books).toHaveLength(COUNT);
    for (const book of books) {
      expect(book.querySelector(".hiradai__obi")?.textContent).toBe("開いた記録なし");
    }
    const path = books[1].getAttribute("data-path") as string;
    await user.dblClick(books[1]);
    expect(onOpen).toHaveBeenCalledWith([path]);
  });

  it("shows thumbnails of visible books and creates two at a time", async () => {
    setup();
    const pending: (() => void)[] = [];
    vi.mocked(createThumb).mockImplementation(
      () => new Promise((resolve) => pending.push(() => resolve(THUMB))),
    );
    await renderHiradai();
    await waitFor(() => expect(createThumb).toHaveBeenCalledTimes(2));
    const first = vi.mocked(createThumb).mock.calls[0][0];
    expect(first).toEqual({ path: first.path, size: 100, modified_ms: 1 });
    await act(async () => pending.shift()?.());
    await waitFor(() => expect(createThumb).toHaveBeenCalledTimes(3));
    const shown = document.querySelector(`[data-path="${first.path}"]`) as HTMLElement;
    await waitFor(() => expect(shown.querySelector("img")?.getAttribute("src")).toBe(THUMB));
    expect(within(shown).getByText(first.path.slice(9, -4))).toBeTruthy();
  });

  it("does not observe other books again when a thumbnail is made", async () => {
    // 観察した要素を、show を呼ぶまで「見えた」と知らせない偽物
    const calls = { observe: 0, unobserve: 0 };
    let instance: ManualObserver | null = null;
    class ManualObserver {
      constructor(private callback: IntersectionObserverCallback) {
        instance = this;
      }
      observe() {
        calls.observe++;
      }
      unobserve() {
        calls.unobserve++;
      }
      disconnect() {}
      show(el: Element) {
        this.callback(
          [{ target: el, isIntersecting: true } as unknown as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
    }
    vi.stubGlobal("IntersectionObserver", ManualObserver);
    setup();
    const thumb = deferred<string>();
    vi.mocked(createThumb).mockReturnValue(thumb.promise);
    await renderHiradai();
    const books = within(screen.getByRole("list", { name: "平台" })).getAllByRole("button");
    expect(books).toHaveLength(COUNT);
    act(() => (instance as ManualObserver | null)?.show(books[0]));
    expect(createThumb).toHaveBeenCalledTimes(1);
    const before = { ...calls };
    await act(async () => thumb.resolve(THUMB));
    await waitFor(() => expect(books[0].querySelector("img")?.getAttribute("src")).toBe(THUMB));
    expect(calls).toEqual(before);
  });

  it("names each book by its title and describes it by the obi", async () => {
    setup();
    await renderHiradai();
    const list = within(screen.getByRole("list", { name: "平台" }));
    const paths = bookPaths("平台");
    expect(paths).toHaveLength(COUNT);
    for (const path of paths) {
      const title = path?.slice(path.lastIndexOf("/") + 1).replace(/\.zip$/, "") ?? "";
      const book = list.getByRole("button", { name: title, description: "開いた記録なし" });
      expect(book.getAttribute("data-path")).toBe(path);
    }
  });

  it("shows the vertical title when a thumbnail cannot be made", async () => {
    setup();
    vi.mocked(createThumb).mockRejectedValue(new Error("no images"));
    await renderHiradai();
    await waitFor(() => expect(createThumb).toHaveBeenCalledTimes(COUNT));
    const book = within(screen.getByRole("list", { name: "平台" })).getAllByRole("button")[0];
    await waitFor(() => expect(book.querySelector(".hiradai__placeholder")).toBeTruthy());
    expect(book.querySelector("img")).toBeNull();
  });

  it("reshuffle re-reads records without collecting again", async () => {
    setup();
    const user = await renderHiradai();
    await user.click(screen.getByRole("button", { name: "入れ替える" }));
    await waitFor(() => expect(readAllLastOpened).toHaveBeenCalledTimes(2));
    expect(collectBooks).toHaveBeenCalledTimes(1);
    expect(bookPaths("平台")).toHaveLength(COUNT);
  });

  it("show all lists every match and back returns", async () => {
    setup();
    const user = await renderHiradai();
    await user.click(screen.getByRole("button", { name: "全部見る（5 冊）" }));
    expect(bookPaths("平台の本すべて")).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: "戻る" }));
    expect(screen.queryByRole("list", { name: "平台の本すべて" })).toBeNull();
    expect(bookPaths("平台")).toHaveLength(COUNT);
  });

  it("moves focus to 戻る after 全部見る, and back to 全部見る after 戻る", async () => {
    setup();
    const user = await renderHiradai();
    await user.click(screen.getByRole("button", { name: "全部見る（5 冊）" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "戻る" }));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "全部見る（5 冊）" }));
  });

  it("sorts all by name when chosen", async () => {
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    setup({
      condition: { kind: "stale", months: 1 },
      // 開いていない期間の長い順：記録の無い c・d（名前順）、b（400 日前）、e（200 日前）、a（100 日前）
      lastOpened: new Map([
        ["/m/manga/a.zip", now - 100 * day],
        ["/m/manga/b.zip", now - 400 * day],
        ["/m/manga/e.zip", now - 200 * day],
      ]),
    });
    const user = await renderHiradai();
    await user.click(screen.getByRole("button", { name: "全部見る（5 冊）" }));
    const sort = screen.getByRole("combobox", { name: "並び順" }) as HTMLSelectElement;
    expect(sort.selectedOptions[0].textContent).toBe("開いていない期間の長い順");
    expect(bookPaths("平台の本すべて")).toEqual([
      "/m/manga/c.zip",
      "/m/manga/d.zip",
      "/m/manga/b.zip",
      "/m/manga/e.zip",
      "/m/manga/a.zip",
    ]);
    await user.selectOptions(sort, "名前順");
    expect(bookPaths("平台の本すべて")).toEqual([
      "/m/manga/a.zip",
      "/m/manga/b.zip",
      "/m/manga/c.zip",
      "/m/manga/d.zip",
      "/m/manga/e.zip",
    ]);
  });

  it("changing target saves it and collects the new folder", async () => {
    setup();
    const user = await renderHiradai();
    vi.mocked(collectBooks).mockResolvedValue([entry("/m/mag/x.zip")]);
    await user.selectOptions(screen.getByRole("combobox", { name: "平台の対象" }), "mag");
    await waitFor(() => expect(bookPaths("平台")).toEqual(["/m/mag/x.zip"]));
    expect(setHiradaiTarget).toHaveBeenCalledWith("/m/mag");
    expect(collectBooks).toHaveBeenLastCalledWith("/m/mag");
  });

  it("changing condition saves it", async () => {
    // すべて 2 か月前に開いた本なので、1 か月以上には出て、半年以上には無い
    const twoMonthsAgo = Date.now() - 62 * 24 * 60 * 60 * 1000;
    setup({
      condition: { kind: "stale", months: 1 },
      lastOpened: new Map(MANGA.map((e) => [e.path, twoMonthsAgo])),
    });
    const user = await renderHiradai();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "探す条件" }),
      "半年以上開いていない本",
    );
    expect(setHiradaiCondition).toHaveBeenCalledWith({ kind: "stale", months: 6 });
    await waitFor(() => expect(collectBooks).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("半年以上開いていない本はありません")).toBeTruthy();
  });

  it("carries over the old target before reading the settings", async () => {
    setup();
    await renderHiradai();
    expect(migrateHiradaiFolders).toHaveBeenCalledWith(["/m/manga", "/m/mag"]);
    expect(vi.mocked(migrateHiradaiFolders).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(getHiradaiSettings).mock.invocationCallOrder[0],
    );
  });

  it("guides and hides the selector when no folder is designated", async () => {
    setup({ folders: [] });
    render(<Harness />);
    expect(
      await screen.findByText(
        "平台に並べるフォルダがありません。フォルダツリーかお気に入りを右クリックして「平台の対象にする」を選んでください",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "平台の対象" })).toBeNull();
    expect(collectBooks).not.toHaveBeenCalled();
  });

  it("shows empty text when nothing matches", async () => {
    setup({ lastOpened: new Map(MANGA.map((e) => [e.path, Date.now()])) });
    render(<Harness />);
    expect(await screen.findByText("この中の本は、すべて開いた記録があります")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "入れ替える" })).toBeNull();
  });

  it("shows missing target and keeps the selector", async () => {
    setup();
    vi.mocked(existingDirs).mockResolvedValue([]);
    render(<Harness />);
    expect(
      await screen.findByText("「manga」が見つかりません。ドライブを外しているかもしれません"),
    ).toBeTruthy();
    const select = screen.getByRole("combobox", { name: "平台の対象" }) as HTMLSelectElement;
    expect(select.disabled).toBe(false);
    expect(collectBooks).not.toHaveBeenCalled();
  });

  it("picks again when the missing target comes back after a file change", async () => {
    setup();
    await renderHiradai();
    // ドライブを外した
    vi.mocked(existingDirs).mockResolvedValue([]);
    await act(async () => fileChanged());
    expect(
      await screen.findByText("「manga」が見つかりません。ドライブを外しているかもしれません"),
    ).toBeTruthy();
    // ドライブを付け直した
    vi.mocked(existingDirs).mockImplementation(async (paths) => paths);
    await act(async () => fileChanged());
    await waitFor(() => expect(bookPaths("平台")).toHaveLength(COUNT));
  });

  it("shows an error and reloads", async () => {
    setup();
    vi.mocked(collectBooks).mockRejectedValueOnce("permission denied");
    const user = userEvent.setup();
    render(<Harness />);
    expect(await screen.findByText("本を探せませんでした: permission denied")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "再読み込み" }));
    await waitFor(() => expect(bookPaths("平台")).toHaveLength(COUNT));
  });

  it("drops picks that disappeared after a file change", async () => {
    setup();
    await renderHiradai();
    const before = bookPaths("平台");
    const gone = before[1];
    vi.mocked(collectBooks).mockResolvedValue(MANGA.filter((e) => e.path !== gone));
    await act(async () => fileChanged());
    await waitFor(() => expect(bookPaths("平台")).toEqual(before.filter((p) => p !== gone)));
    expect(collectBooks).toHaveBeenCalledTimes(2);
  });

  it("applies new favorites when a file change comes during the reload", async () => {
    setup();
    const { rerender } = render(<Harness favorites={0} />);
    await waitFor(() => expect(bookPaths("平台")).toHaveLength(COUNT));
    const favorites = deferred<string[]>();
    vi.mocked(getFavorites).mockReturnValueOnce(favorites.promise);
    vi.mocked(collectBooks).mockResolvedValue([entry("/m/mag/x.zip")]);
    // 対象のフォルダをゴミ箱に移した：ファイルの変化を知らせてから、お気に入りを外して読み直す
    rerender(<Harness favorites={1} />);
    await act(async () => fileChanged());
    await act(async () => favorites.resolve(["/m/mag"]));
    await waitFor(() => expect(bookPaths("平台")).toEqual(["/m/mag/x.zip"]));
    const select = screen.getByRole("combobox", { name: "平台の対象" }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["mag"]);
    expect(collectBooks).toHaveBeenLastCalledWith("/m/mag");
  });

  it("reshuffle during a file change keeps the new picks and drops the gone book", async () => {
    setup();
    const user = await renderHiradai();
    expect(bookPaths("平台")).toEqual(["a", "d", "b", "c"].map((n) => `/m/manga/${n}.zip`));
    const stale = deferred<DirectoryEntry[]>();
    vi.mocked(collectBooks).mockReturnValueOnce(stale.promise);
    await act(async () => fileChanged());
    await waitFor(() => expect(collectBooks).toHaveBeenCalledTimes(2));
    // 入れ替えたら e, a, d, b。そのあと e が消えていたことが分かる
    vi.mocked(Math.random).mockReturnValue(0.99);
    vi.mocked(collectBooks).mockResolvedValue(MANGA.filter((e) => !e.path.endsWith("e.zip")));
    await user.click(screen.getByRole("button", { name: "入れ替える" }));
    await act(async () => stale.resolve(MANGA));
    await waitFor(() =>
      expect(bookPaths("平台")).toEqual(["a", "d", "b"].map((n) => `/m/manga/${n}.zip`)),
    );
  });

  it("a file change during reshuffle does not discard the reshuffle", async () => {
    setup();
    const user = await renderHiradai();
    const records = deferred<Map<string, number>>();
    vi.mocked(readAllLastOpened).mockReturnValueOnce(records.promise);
    vi.mocked(Math.random).mockReturnValue(0.99);
    vi.mocked(collectBooks).mockResolvedValue(MANGA.filter((e) => !e.path.endsWith("e.zip")));
    await user.click(screen.getByRole("button", { name: "入れ替える" }));
    await act(async () => fileChanged());
    await act(async () => records.resolve(new Map()));
    await waitFor(() =>
      expect(bookPaths("平台")).toEqual(["a", "d", "b"].map((n) => `/m/manga/${n}.zip`)),
    );
  });

  it("shows frames while collecting", async () => {
    setup();
    vi.mocked(collectBooks).mockReturnValue(new Promise(() => {}));
    render(<Harness />);
    const list = await screen.findByRole("list", { name: "平台" });
    expect(list.getAttribute("aria-busy")).toBe("true");
    expect(within(list).getAllByRole("listitem")).toHaveLength(COUNT);
    expect(within(list).queryAllByRole("button")).toHaveLength(0);
  });

  it("waits for the width before picking", async () => {
    setup();
    const { rerender } = render(<Harness width={0} />);
    await waitFor(() => expect(readAllLastOpened).toHaveBeenCalled());
    expect(screen.getByRole("list", { name: "平台" }).getAttribute("aria-busy")).toBe("true");
    rerender(<Harness width={WIDTH} />);
    await waitFor(() => expect(bookPaths("平台")).toHaveLength(COUNT));
    // 後から幅が変わっても選び直さない
    const picked = bookPaths("平台");
    rerender(<Harness width={1200} />);
    expect(bookPaths("平台")).toEqual(picked);
  });

  it("Enter opens selected books and arrows move selection", async () => {
    setup();
    const user = await renderHiradai();
    const paths = bookPaths("平台");
    const button = (path: string | null) =>
      screen
        .getByRole("list", { name: "平台" })
        .querySelector(`[data-path="${path}"]`) as HTMLElement;
    await user.click(button(paths[0]));
    await user.keyboard("{ArrowRight}");
    expect(button(paths[1]).getAttribute("aria-pressed")).toBe("true");
    expect(button(paths[0]).getAttribute("aria-pressed")).toBe("false");
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledWith([paths[1], paths[2]]);
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(button(paths[0]).getAttribute("aria-pressed")).toBe("true");
    await user.keyboard("{Meta>}a{/Meta}");
    expect(paths.every((p) => button(p).getAttribute("aria-pressed") === "true")).toBe(true);
    await user.keyboard("{Escape}");
    expect(paths.some((p) => button(p).getAttribute("aria-pressed") === "true")).toBe(false);
  });
});
