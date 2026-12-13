// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShelfItem } from "../../hooks/useFavoriteBooks";
import { Bookshelf } from "./Bookshelf";

const COVER = "data:image/jpeg;base64,AAAA";

const shelfItem = (name: string, overrides: Partial<ShelfItem> = {}): ShelfItem => ({
  book: { id: `id-${name}`, path: `/m/${name}.zip`, addedAt: 1, coverFailures: 0 },
  progress: null,
  exists: true,
  cover: COVER,
  ...overrides,
});

const inProgress = shelfItem("海辺の工房", {
  progress: { position: { page: 27, pageCount: 196, entry: null }, finished: false, readAt: 3 },
});
const finished = shelfItem("旅する植物図鑑", {
  progress: { position: { page: 195, pageCount: 196, entry: null }, finished: true, readAt: 2 },
});
const missing = shelfItem("古い設計メモ", { exists: false });

const onOpen = vi.fn();
const onRemove = vi.fn();
const onRelocate = vi.fn();

function renderShelf(items: ShelfItem[]) {
  const user = userEvent.setup();
  render(<Bookshelf items={items} onOpen={onOpen} onRemove={onRemove} onRelocate={onRelocate} />);
  return user;
}

const book = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

const REMOVE_ONE = "本棚から出す（読んだ位置も消えます）";

/** 選択中の本の書名（本棚の並び順） */
const selectedNames = () =>
  screen
    .getAllByRole("listitem")
    .map((item) => within(item).getByRole("button"))
    .filter((button) => button.getAttribute("aria-pressed") === "true")
    .map((button) => button.querySelector(".bookshelf__title")?.textContent);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Bookshelf", () => {
  it("shows title and 28 / 196 for a book in progress", () => {
    renderShelf([inProgress]);
    const list = screen.getByRole("list", { name: "本棚" });
    const cover = within(list).getByRole("listitem");
    expect(within(cover).getByText("海辺の工房")).toBeTruthy();
    expect(within(cover).getByText("28 / 196")).toBeTruthy();
  });

  it("shows 読了 for a finished book and 見つかりません for a missing one", () => {
    renderShelf([finished, missing]);
    expect(within(book("旅する植物図鑑")).getByText("読了")).toBeTruthy();
    expect(within(book("古い設計メモ")).getByText("見つかりません")).toBeTruthy();
  });

  it("shows no status for a book that has not been read", () => {
    renderShelf([shelfItem("未読の本")]);
    expect(book("未読の本").textContent).toBe("未読の本");
  });

  it("shows a title-only placeholder cover when there is no cover image", () => {
    renderShelf([shelfItem("表紙のない本", { cover: null }), inProgress]);
    const noCover = book("表紙のない本");
    expect(noCover.querySelector("img")).toBeNull();
    // 書名の行と、表紙の位置の 2 か所に出る
    expect(within(noCover).getAllByText("表紙のない本")).toHaveLength(2);
    expect(book("海辺の工房").querySelector("img")?.getAttribute("src")).toBe(COVER);
  });

  it("selects a book on click without opening it", async () => {
    const user = renderShelf([inProgress, finished]);
    await user.click(book("海辺の工房"));
    expect(onOpen).not.toHaveBeenCalled();
    expect(book("海辺の工房").getAttribute("aria-pressed")).toBe("true");
    await user.click(book("旅する植物図鑑"));
    expect(book("海辺の工房").getAttribute("aria-pressed")).toBe("false");
    expect(book("旅する植物図鑑").getAttribute("aria-pressed")).toBe("true");
    expect(book("旅する植物図鑑").className).toContain("bookshelf__book--selected");
  });

  it("toggles a book with ⌘ or Ctrl click", async () => {
    const user = renderShelf([inProgress, finished, missing]);
    await user.click(book("海辺の工房"));
    await user.keyboard("{Meta>}");
    await user.click(book("古い設計メモ"));
    await user.keyboard("{/Meta}");
    expect(selectedNames()).toEqual(["海辺の工房", "古い設計メモ"]);
    await user.keyboard("{Control>}");
    await user.click(book("海辺の工房"));
    await user.keyboard("{/Control}");
    expect(selectedNames()).toEqual(["古い設計メモ"]);
  });

  it("selects a range from the anchor with Shift click", async () => {
    const user = renderShelf([inProgress, finished, missing, shelfItem("未読の本")]);
    await user.click(book("旅する植物図鑑"));
    await user.keyboard("{Shift>}");
    await user.click(book("未読の本"));
    expect(selectedNames()).toEqual(["旅する植物図鑑", "古い設計メモ", "未読の本"]);
    // 起点はそのままで、範囲を縮める
    await user.click(book("古い設計メモ"));
    await user.keyboard("{/Shift}");
    expect(selectedNames()).toEqual(["旅する植物図鑑", "古い設計メモ"]);
  });

  it("selects every book with ⌘A and clears the selection with Esc", async () => {
    const user = renderShelf([inProgress, finished, missing]);
    await user.click(book("海辺の工房"));
    await user.keyboard("{Meta>}a{/Meta}");
    expect(selectedNames()).toEqual(["海辺の工房", "旅する植物図鑑", "古い設計メモ"]);
    await user.keyboard("{Escape}");
    expect(selectedNames()).toEqual([]);
  });

  it("keeps keys working when the shelf container itself has focus (WebKit does not focus a clicked button)", async () => {
    const user = renderShelf([inProgress, finished, missing]);
    const container = screen.getByRole("list", { name: "本棚" }).parentElement as HTMLElement;
    expect(container.getAttribute("tabindex")).toBe("-1");
    container.focus();
    expect(document.activeElement).toBe(container);
    await user.keyboard("{Meta>}a{/Meta}");
    expect(selectedNames()).toEqual(["海辺の工房", "旅する植物図鑑", "古い設計メモ"]);
    await user.keyboard("{Escape}");
    expect(selectedNames()).toEqual([]);
  });

  it("does not remove books with Delete or Cmd+Backspace", async () => {
    const user = renderShelf([inProgress, finished]);
    await user.click(book("海辺の工房"));
    await user.keyboard("{Meta>}a{/Meta}");
    await user.keyboard("{Delete}");
    await user.keyboard("{Meta>}{Backspace}{/Meta}");
    await user.keyboard("{Backspace}");
    expect(onRemove).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /外す/ })).toBeNull();
  });

  it("draws the band under the cover by the share read, full when finished, and none otherwise", () => {
    renderShelf([inProgress, finished, missing, shelfItem("未読の本")]);
    const band = (name: string) =>
      book(name).querySelector<HTMLElement>("[style*='width']")?.style.width ?? null;
    expect(Number.parseFloat(band("海辺の工房") ?? "")).toBeCloseTo((28 / 196) * 100, 3);
    expect(band("旅する植物図鑑")).toBe("100%");
    expect(band("古い設計メモ")).toBeNull();
    expect(band("未読の本")).toBeNull();
  });

  it("moves the selection with the arrow keys", async () => {
    const user = renderShelf([inProgress, finished, missing]);
    await user.click(book("海辺の工房"));
    await user.keyboard("{ArrowRight}");
    expect(selectedNames()).toEqual(["旅する植物図鑑"]);
    expect(document.activeElement).toBe(book("旅する植物図鑑"));
    await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(selectedNames()).toEqual(["旅する植物図鑑", "古い設計メモ"]);
    await user.keyboard("{Home}");
    expect(selectedNames()).toEqual(["海辺の工房"]);
  });

  it("opens the book on double click, but not a missing one", async () => {
    const user = renderShelf([inProgress, missing]);
    await user.dblClick(book("海辺の工房"));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(["/m/海辺の工房.zip"]);
    await user.dblClick(book("古い設計メモ"));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("opens the focused book with Enter", async () => {
    const user = renderShelf([inProgress]);
    book("海辺の工房").focus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(["/m/海辺の工房.zip"]);
  });

  it("opens the selected books in shelf order with Enter, skipping missing ones", async () => {
    const user = renderShelf([inProgress, missing, finished]);
    await user.click(book("旅する植物図鑑"));
    await user.keyboard("{Meta>}");
    await user.click(book("古い設計メモ"));
    await user.click(book("海辺の工房"));
    await user.keyboard("{/Meta}{Enter}");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(["/m/海辺の工房.zip", "/m/旅する植物図鑑.zip"]);
  });

  it("does not open anything with Enter when only a missing book is selected", async () => {
    const user = renderShelf([missing]);
    await user.click(book("古い設計メモ"));
    await user.keyboard("{Enter}");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("says a missing book cannot be found when opening it, and offers to relocate or remove it", async () => {
    const user = renderShelf([inProgress, missing]);
    await user.dblClick(book("古い設計メモ"));
    expect(onOpen).not.toHaveBeenCalled();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("「古い設計メモ」が見つかりません");

    await user.click(within(alert).getByRole("button", { name: "場所を選び直す" }));
    expect(onRelocate).toHaveBeenCalledExactlyOnceWith(missing);
    expect(screen.queryByRole("alert")).toBeNull();

    await user.dblClick(book("古い設計メモ"));
    await user.click(
      within(screen.getByRole("alert")).getByRole("button", { name: "本棚から出す" }),
    );
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(["id-古い設計メモ"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so with Enter too, and closes the message without doing anything", async () => {
    const user = renderShelf([missing]);
    await user.click(book("古い設計メモ"));
    await user.keyboard("{Enter}");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("「古い設計メモ」が見つかりません");
    await user.click(within(alert).getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
    expect(onRelocate).not.toHaveBeenCalled();
  });

  it("opens the found books and counts the missing ones when opening several", async () => {
    const other = shelfItem("消えた本", { exists: false });
    const user = renderShelf([inProgress, missing, other]);
    await user.keyboard("{Meta>}");
    await user.click(book("海辺の工房"));
    await user.click(book("古い設計メモ"));
    await user.click(book("消えた本"));
    await user.keyboard("{/Meta}{Enter}");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(["/m/海辺の工房.zip"]);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("2 冊が見つかりません");
    expect(within(alert).queryByRole("button", { name: "場所を選び直す" })).toBeNull();
    await user.click(within(alert).getByRole("button", { name: "本棚から出す" }));
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(["id-古い設計メモ", "id-消えた本"]);
  });

  it("removes one book from the context menu and offers 場所を選び直す only for a missing one", async () => {
    const user = renderShelf([inProgress, missing]);

    fireEvent.contextMenu(book("海辺の工房"));
    expect(screen.queryByRole("menuitem", { name: "場所を選び直す" })).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: REMOVE_ONE }));
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(["id-海辺の工房"]);
    expect(screen.queryByRole("menuitem", { name: REMOVE_ONE })).toBeNull();

    fireEvent.contextMenu(book("古い設計メモ"));
    await user.click(screen.getByRole("menuitem", { name: "場所を選び直す" }));
    expect(onRelocate).toHaveBeenCalledWith(missing);
  });

  it("removes every selected book when right-clicking one of them", async () => {
    const user = renderShelf([inProgress, finished, missing]);
    await user.click(book("海辺の工房"));
    await user.keyboard("{Meta>}");
    await user.click(book("古い設計メモ"));
    await user.keyboard("{/Meta}");

    fireEvent.contextMenu(book("古い設計メモ"));
    expect(screen.queryByRole("menuitem", { name: "場所を選び直す" })).toBeNull();
    await user.click(
      screen.getByRole("menuitem", { name: "2 冊を本棚から出す（読んだ位置も消えます）" }),
    );
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(["id-海辺の工房", "id-古い設計メモ"]);
  });

  it("selects only the right-clicked book when it was not selected", async () => {
    const user = renderShelf([inProgress, finished, missing]);
    await user.click(book("海辺の工房"));
    await user.keyboard("{Meta>}");
    await user.click(book("旅する植物図鑑"));
    await user.keyboard("{/Meta}");

    fireEvent.contextMenu(book("古い設計メモ"));
    expect(selectedNames()).toEqual(["古い設計メモ"]);
    expect(screen.getByRole("menuitem", { name: "場所を選び直す" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: REMOVE_ONE }));
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(["id-古い設計メモ"]);
  });

  it("drops books that leave the shelf from the selection", async () => {
    const user = userEvent.setup();
    const props = { onOpen, onRemove, onRelocate };
    const { rerender } = render(<Bookshelf items={[inProgress, finished]} {...props} />);
    await user.click(book("海辺の工房"));
    await user.keyboard("{Meta>}");
    await user.click(book("旅する植物図鑑"));
    await user.keyboard("{/Meta}");
    rerender(<Bookshelf items={[finished]} {...props} />);
    rerender(<Bookshelf items={[inProgress, finished]} {...props} />);
    expect(selectedNames()).toEqual(["旅する植物図鑑"]);
  });

  it("shows the title in place of a cover image that fails to load", () => {
    renderShelf([shelfItem("壊れた表紙")]);
    const item = screen.getByRole("listitem");
    const image = item.querySelector(".bookshelf__image");
    expect(image).not.toBeNull();
    fireEvent.error(image as Element);
    expect(item.querySelector(".bookshelf__image")).toBeNull();
    expect(item.querySelector(".bookshelf__placeholder")?.textContent).toBe("壊れた表紙");
  });
});
