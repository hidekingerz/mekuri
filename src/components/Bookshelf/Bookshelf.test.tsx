// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShelfItem } from "../../hooks/useFavoriteBooks";
import { Bookshelf } from "./Bookshelf";

const COVER = "data:image/jpeg;base64,AAAA";

const shelfItem = (name: string, overrides: Partial<ShelfItem> = {}): ShelfItem => ({
  book: { id: `id-${name}`, path: `/m/${name}.zip`, addedAt: 1 },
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

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Bookshelf", () => {
  it("shows title and 28 / 196 for a book in progress", () => {
    renderShelf([inProgress]);
    const list = screen.getByRole("list", { name: "お気に入りの本" });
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

  it("opens the book on click", async () => {
    const user = renderShelf([inProgress, missing]);
    await user.click(book("海辺の工房"));
    expect(onOpen).toHaveBeenCalledWith("/m/海辺の工房.zip");
    await user.click(book("古い設計メモ"));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("opens the book with Enter", async () => {
    const user = renderShelf([inProgress]);
    book("海辺の工房").focus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledWith("/m/海辺の工房.zip");
  });

  it("offers 場所を選び直す only for missing books in the context menu", async () => {
    const user = renderShelf([inProgress, missing]);

    fireEvent.contextMenu(book("海辺の工房"));
    expect(
      screen.getByRole("button", { name: "お気に入りの本から外す（読んだ位置も消えます）" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "場所を選び直す" })).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "お気に入りの本から外す（読んだ位置も消えます）" }),
    );
    expect(onRemove).toHaveBeenCalledWith("id-海辺の工房");
    expect(
      screen.queryByRole("button", { name: "お気に入りの本から外す（読んだ位置も消えます）" }),
    ).toBeNull();

    fireEvent.contextMenu(book("古い設計メモ"));
    await user.click(screen.getByRole("button", { name: "場所を選び直す" }));
    expect(onRelocate).toHaveBeenCalledWith(missing);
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
