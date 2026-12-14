// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readDirectoryListing, trashFiles } from "../../api/directory";
import { removeFavoriteBooksAt } from "../../api/favoriteBooks";
import { emitFileSortChanged, onFileChanged } from "../../api/fileEvents";
import { getFileSort, saveFileSort } from "../../api/settings";
import type { ShelfItem } from "../../hooks/useFavoriteBooks";
import type { HiradaiState } from "../../hooks/useHiradai";
import type { DirectoryEntry } from "../../types";
import type { ResolvedRecentFolder } from "../../utils/recentFolders";
import { hiradaiHome } from "../Hiradai/hiradaiHome";
import { FileList } from "./FileList";

// Rust 側との境界（IPC）だけを差し替える。一覧・選択・確認・キー操作は本物のコンポーネントで動かす
vi.mock("../../api/directory", () => ({
  readDirectoryListing: vi.fn(),
  trashFiles: vi.fn(),
}));
vi.mock("../../api/favoriteBooks", () => ({ removeFavoriteBooksAt: vi.fn(async () => 0) }));
vi.mock("../../api/fileEvents", () => ({
  emitFileTrashed: vi.fn(async () => {}),
  emitFileSortChanged: vi.fn(async () => {}),
  onFileChanged: vi.fn(async () => () => {}),
}));
vi.mock("../../api/settings", () => ({
  getFileSort: vi.fn(),
  saveFileSort: vi.fn(async () => {}),
}));
vi.mock("../../api/fileDrop", () => ({ readDroppedPaths: vi.fn(async () => []) }));
vi.mock("../../api/coverSource", () => ({ createThumb: vi.fn(async () => null) }));

const FOLDER = "/m/A";
const entry = (name: string): DirectoryEntry => ({
  name,
  path: `${FOLDER}/${name}`,
  is_dir: false,
  is_archive: true,
  is_pdf: false,
  has_subfolders: false,
  modified_ms: 0,
  size: 1,
});

/** 仮のフォルダの中身。trashFiles が成功するとここから消える。 */
let folder: string[];

const onOpenFiles = vi.fn();
const onTrashError = vi.fn();
const onToggleFavoriteBooks = vi.fn();

async function renderList(favoriteBookPaths: string[] = []) {
  const user = userEvent.setup();
  render(
    <FileList
      folderPath={FOLDER}
      onArchiveSelect={vi.fn()}
      onOpenFiles={onOpenFiles}
      onFolderSelect={vi.fn()}
      searchResults={null}
      onTrashError={onTrashError}
      favoriteBookPaths={new Set(favoriteBookPaths)}
      onToggleFavoriteBooks={onToggleFavoriteBooks}
    />,
  );
  await screen.findByRole("option", { name: /^a1\.zip/ });
  return user;
}

// 並べ替えの選択欄にも option があるので、ファイルの一覧（listbox）の中だけを見る
const list = () => within(screen.getByRole("listbox", { name: "ファイル" }));
// 登録済みの行は名前の後ろに ★ の名前が付くので、先頭が合うものを探す
const item = (name: string) =>
  list().getByRole("option", { name: new RegExp(`^${name.replace(".", "\\.")}`) });
const selectedNames = () =>
  list()
    .queryAllByRole("option", { selected: true })
    .map((el) => el.textContent);
const dialog = () => screen.queryByRole("dialog");

beforeEach(() => {
  folder = ["a1.zip", "a2.zip", "a3.zip", "a4.zip"];
  vi.mocked(readDirectoryListing).mockImplementation(async () => ({
    files: folder.map(entry),
    hasSubfolders: false,
  }));
  vi.mocked(getFileSort).mockResolvedValue({ key: "name", direction: "asc" });
  vi.mocked(trashFiles).mockImplementation(async (paths) => {
    folder = folder.filter((name) => !paths.includes(`${FOLDER}/${name}`));
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const MAC_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const WINDOWS_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const runOn = (userAgent: string) =>
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);

describe("selection", () => {
  it("selects only the clicked file", async () => {
    const user = await renderList();
    await user.click(item("a2.zip"));
    await user.click(item("a3.zip"));
    expect(selectedNames()).toEqual(["a3.zip"]);
  });

  it("toggles a file with Cmd+click", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Meta>}");
    await user.click(item("a3.zip"));
    expect(selectedNames()).toEqual(["a1.zip", "a3.zip"]);
    await user.click(item("a3.zip"));
    await user.keyboard("{/Meta}");
    expect(selectedNames()).toEqual(["a1.zip"]);
  });

  it("replaces the selection with the range from the anchor on Shift+click", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Shift>}");
    await user.click(item("a4.zip"));
    expect(selectedNames()).toEqual(["a1.zip", "a2.zip", "a3.zip", "a4.zip"]);
    await user.click(item("a2.zip"));
    await user.keyboard("{/Shift}");
    expect(selectedNames()).toEqual(["a1.zip", "a2.zip"]);
  });

  it("moves the selection with the arrow keys and clears it with Escape", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{ArrowDown}");
    expect(selectedNames()).toEqual(["a2.zip"]);
    await user.keyboard("{Escape}");
    expect(selectedNames()).toEqual([]);
  });
});

describe("Enter", () => {
  it("opens every selected file in list order", async () => {
    const user = await renderList();
    await user.click(item("a3.zip"));
    await user.keyboard("{Meta>}");
    await user.click(item("a1.zip"));
    await user.keyboard("{/Meta}{Enter}");
    expect(onOpenFiles).toHaveBeenCalledTimes(1);
    expect(onOpenFiles).toHaveBeenCalledWith([`${FOLDER}/a1.zip`, `${FOLDER}/a3.zip`]);
  });

  it("does not open a file that was taken out of the selection", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Meta>}");
    await user.click(item("a3.zip"));
    await user.click(item("a3.zip"));
    await user.keyboard("{/Meta}{Enter}");
    expect(onOpenFiles).toHaveBeenCalledWith([`${FOLDER}/a1.zip`]);
  });

  it("opens nothing after the selection is cleared", async () => {
    const user = await renderList();
    await user.click(item("a2.zip"));
    await user.keyboard("{Escape}{Enter}");
    expect(onOpenFiles).not.toHaveBeenCalled();
  });
});

describe("moving files to the trash", () => {
  it("asks once and trashes all selected files after confirming", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Shift>}");
    await user.click(item("a3.zip"));
    await user.keyboard("{/Shift}{Delete}");

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(trashFiles).not.toHaveBeenCalled();
    await user.click(within(dialog() as HTMLElement).getByRole("button", { name: "ゴミ箱に移動" }));

    await waitFor(() => expect(screen.queryByRole("option", { name: "a1.zip" })).toBeNull());
    expect(trashFiles).toHaveBeenCalledTimes(1);
    expect(trashFiles).toHaveBeenCalledWith([
      `${FOLDER}/a1.zip`,
      `${FOLDER}/a2.zip`,
      `${FOLDER}/a3.zip`,
    ]);
    expect(dialog()).toBeNull();
    expect(screen.getByRole("option", { name: "a4.zip" })).toBeTruthy();
  });

  it("trashes nothing when the confirm dialog is cancelled", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Delete}");
    await user.click(within(dialog() as HTMLElement).getByRole("button", { name: "キャンセル" }));

    expect(dialog()).toBeNull();
    expect(trashFiles).not.toHaveBeenCalled();
    expect(selectedNames()).toEqual(["a1.zip"]);
  });

  it("puts the initial focus on cancel, so Enter right after opening trashes nothing", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Delete}");
    expect(document.activeElement?.textContent).toBe("キャンセル");
    await user.keyboard("{Enter}");

    expect(dialog()).toBeNull();
    expect(trashFiles).not.toHaveBeenCalled();
  });

  it("asks with Cmd+Backspace on macOS but not with Backspace alone or Ctrl+Backspace", async () => {
    runOn(MAC_USER_AGENT);
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Backspace}");
    expect(dialog()).toBeNull();
    await user.keyboard("{Control>}{Backspace}{/Control}");
    expect(dialog()).toBeNull();
    await user.keyboard("{Meta>}{Backspace}{/Meta}");
    expect(dialog()).not.toBeNull();
  });

  it("asks only with Delete outside macOS", async () => {
    runOn(WINDOWS_USER_AGENT);
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Meta>}{Backspace}{/Meta}");
    expect(dialog()).toBeNull();
    await user.keyboard("{Control>}{Backspace}{/Control}");
    expect(dialog()).toBeNull();
    await user.keyboard("{Delete}");
    expect(dialog()).not.toBeNull();
  });

  it("keeps the keyboard working after cancelling", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Delete}");
    await user.click(within(dialog() as HTMLElement).getByRole("button", { name: "キャンセル" }));
    await user.keyboard("{ArrowDown}");
    expect(selectedNames()).toEqual(["a2.zip"]);
  });

  it("reports the reason when the trash fails", async () => {
    vi.mocked(trashFiles).mockRejectedValueOnce("Operation not permitted");
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Delete}");
    await user.click(within(dialog() as HTMLElement).getByRole("button", { name: "ゴミ箱に移動" }));

    await waitFor(() => expect(onTrashError).toHaveBeenCalledWith("Operation not permitted"));
    expect(screen.getByRole("option", { name: "a1.zip" })).toBeTruthy();
  });

  it("leaves out a selected file that disappeared from the list", async () => {
    let notifyFileChanged = () => {};
    vi.mocked(onFileChanged).mockImplementation(async (listener) => {
      notifyFileChanged = listener;
      return () => {};
    });
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Meta>}");
    await user.click(item("a2.zip"));
    await user.keyboard("{/Meta}");

    // 別のウィンドウで a2 が消えた
    folder = folder.filter((name) => name !== "a2.zip");
    notifyFileChanged();
    await waitFor(() => expect(screen.queryByRole("option", { name: "a2.zip" })).toBeNull());

    // 選択（a1 と、消えた a2）を保ったまま a3 を足して、ゴミ箱へ
    await user.keyboard("{Meta>}");
    await user.click(item("a3.zip"));
    await user.keyboard("{/Meta}{Delete}");
    await user.click(within(dialog() as HTMLElement).getByRole("button", { name: "ゴミ箱に移動" }));

    await waitFor(() => expect(trashFiles).toHaveBeenCalledTimes(1));
    expect(trashFiles).toHaveBeenCalledWith([`${FOLDER}/a1.zip`, `${FOLDER}/a3.zip`]);
  });
});

describe("sort order", () => {
  const names = () =>
    list()
      .getAllByRole("option")
      .map((el) => el.textContent);

  it("restores the order saved last time", async () => {
    vi.mocked(getFileSort).mockResolvedValue({ key: "name", direction: "desc" });
    await renderList();
    await waitFor(() => expect(names()).toEqual(["a4.zip", "a3.zip", "a2.zip", "a1.zip"]));
    expect(screen.getByRole("button", { name: "降順。クリックで昇順" })).toBeTruthy();
  });

  it("saves a changed order and then tells the viewer windows", async () => {
    const user = await renderList();
    await user.click(screen.getByRole("button", { name: "昇順。クリックで降順" }));
    expect(names()).toEqual(["a4.zip", "a3.zip", "a2.zip", "a1.zip"]);
    expect(saveFileSort).toHaveBeenLastCalledWith({ key: "name", direction: "desc" });
    await waitFor(() => expect(emitFileSortChanged).toHaveBeenCalledTimes(1));

    await user.selectOptions(screen.getByRole("combobox", { name: "並び順" }), "サイズ");
    expect(saveFileSort).toHaveBeenLastCalledWith({ key: "size", direction: "desc" });
    await waitFor(() => expect(emitFileSortChanged).toHaveBeenCalledTimes(2));
  });

  it("keeps the order the user picked while the saved one was still loading", async () => {
    let finishLoading: (sort: { key: "name"; direction: "asc" }) => void = () => {};
    vi.mocked(getFileSort).mockReturnValue(
      new Promise((resolve) => {
        finishLoading = resolve;
      }),
    );
    const user = await renderList();
    await user.click(screen.getByRole("button", { name: "昇順。クリックで降順" }));
    finishLoading({ key: "name", direction: "asc" });
    // 読み終えた値が届くのを待つ
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(names()).toEqual(["a4.zip", "a3.zip", "a2.zip", "a1.zip"]);
  });
});

describe("favorite books", () => {
  const menuItem = (name: string) => screen.getByRole("menuitem", { name });

  it("shows a star on registered books", async () => {
    await renderList([`${FOLDER}/a2.zip`]);
    expect(within(item("a2.zip")).getByLabelText("本棚にある")).toBeTruthy();
    expect(within(item("a1.zip")).queryByLabelText("本棚にある")).toBeNull();
  });

  it("offers 本棚に入れる for unregistered targets and calls onToggleFavoriteBooks(paths, true)", async () => {
    const user = await renderList([`${FOLDER}/a2.zip`]);
    await user.click(item("a1.zip"));
    await user.keyboard("{Meta>}");
    await user.click(item("a2.zip"));
    await user.keyboard("{/Meta}");
    await user.pointer({ keys: "[MouseRight]", target: item("a1.zip") });
    await user.click(menuItem("本棚に入れる"));
    // 登録済みの a2 は含めず、未登録の a1 だけを渡す
    expect(onToggleFavoriteBooks).toHaveBeenCalledWith([`${FOLDER}/a1.zip`], true);
  });

  it("offers 本棚から出す（読んだ位置も消えます） when every target is registered", async () => {
    const user = await renderList([`${FOLDER}/a1.zip`]);
    await user.pointer({ keys: "[MouseRight]", target: item("a1.zip") });
    expect(screen.queryByRole("button", { name: "本棚に入れる" })).toBeNull();
    await user.click(menuItem("本棚から出す（読んだ位置も消えます）"));
    expect(onToggleFavoriteBooks).toHaveBeenCalledWith([`${FOLDER}/a1.zip`], false);
  });

  it("adds the favorite line to the trash confirmation and removes the registration afterwards", async () => {
    const user = await renderList([`${FOLDER}/a1.zip`]);
    await user.click(item("a1.zip"));
    await user.keyboard("{Delete}");
    expect(within(dialog() as HTMLElement).getByText("本棚から 1 冊を出します")).toBeTruthy();
    await user.click(within(dialog() as HTMLElement).getByRole("button", { name: "ゴミ箱に移動" }));
    await waitFor(() => expect(removeFavoriteBooksAt).toHaveBeenCalledWith([`${FOLDER}/a1.zip`]));
  });

  it("keeps the registration when the trash confirmation is cancelled", async () => {
    const user = await renderList([`${FOLDER}/a1.zip`]);
    await user.click(item("a1.zip"));
    await user.keyboard("{Delete}");
    await user.click(within(dialog() as HTMLElement).getByRole("button", { name: "キャンセル" }));
    expect(dialog()).toBeNull();
    expect(trashFiles).not.toHaveBeenCalled();
    expect(removeFavoriteBooksAt).not.toHaveBeenCalled();
  });

  it("does not add the favorite line for unregistered files", async () => {
    const user = await renderList();
    await user.click(item("a1.zip"));
    await user.keyboard("{Delete}");
    expect(within(dialog() as HTMLElement).queryByText(/本棚の本/)).toBeNull();
  });
});

describe("bookshelf and recent folders", () => {
  const recent: ResolvedRecentFolder = {
    folder: "/m/B",
    file: "/m/B/b1.zip",
    openedAt: 0,
    favorite: "/m",
    name: "B",
    fileName: "b1.zip",
    location: ["m"],
  };
  const shelfBook: ShelfItem = {
    book: { id: "id-1", path: "/m/海辺の工房.zip", addedAt: 1, coverFailures: 0 },
    progress: null,
    exists: true,
    cover: null,
  };

  function renderHome({
    folderPath = null,
    items = [shelfBook],
    loaded = true,
    home,
  }: {
    folderPath?: string | null;
    items?: ShelfItem[];
    loaded?: boolean;
    home?: { top: ReactNode; replacement: ReactNode | null };
  } = {}) {
    const user = userEvent.setup();
    const props = (
      path: string | null,
      shown: ShelfItem[] = items,
      shownHome: { top: ReactNode; replacement: ReactNode | null } | undefined = home,
    ) => (
      <FileList
        folderPath={path}
        onArchiveSelect={vi.fn()}
        onOpenFiles={vi.fn()}
        onFolderSelect={vi.fn()}
        searchResults={null}
        recentFolders={[recent]}
        onRecentSelect={vi.fn()}
        bookshelf={{
          items: shown,
          loaded,
          onOpen: vi.fn(),
          onRemove: vi.fn(),
          onRelocate: vi.fn(),
        }}
        home={shownHome}
      />
    );
    const { rerender } = render(props(folderPath));
    return {
      user,
      showFolder: (path: string | null) => rerender(props(path)),
      showBooks: (shown: ShelfItem[]) => rerender(props(folderPath, shown)),
      rerenderHome: (next: { top: ReactNode; replacement: ReactNode | null }) =>
        rerender(props(folderPath, items, next)),
    };
  }

  const shelf = () => screen.queryByRole("list", { name: "本棚" });
  const recentList = () => screen.queryByRole("button", { name: /^B/ });
  const toggle = (name: "ファイル" | "本棚" | "最近") => screen.queryByRole("button", { name });

  it("starts on the bookshelf when nothing is selected", () => {
    renderHome();
    expect(shelf()).not.toBeNull();
    expect(screen.getByText("1 冊")).toBeTruthy();
    expect(toggle("本棚")?.getAttribute("aria-pressed")).toBe("true");
    expect(toggle("最近")?.getAttribute("aria-pressed")).toBe("false");
    expect(recentList()).toBeNull();
  });

  it("switches between the bookshelf and the recent folders", async () => {
    const { user } = renderHome();
    await user.click(toggle("最近") as HTMLElement);
    expect(shelf()).toBeNull();
    expect(recentList()).not.toBeNull();
    expect(toggle("最近")?.getAttribute("aria-pressed")).toBe("true");
    await user.click(toggle("本棚") as HTMLElement);
    expect(shelf()).not.toBeNull();
    expect(recentList()).toBeNull();
  });

  it("shows the recent folders without 本 when no book is registered", () => {
    renderHome({ items: [] });
    expect(recentList()).not.toBeNull();
    expect(toggle("本棚")).toBeNull();
    expect(shelf()).toBeNull();
  });

  it("shows neither until the books are loaded", () => {
    renderHome({ loaded: false });
    expect(recentList()).toBeNull();
    expect(shelf()).toBeNull();
  });

  it("shows the bookshelf in place of the files with 本 while a folder is shown", async () => {
    const { user } = renderHome({ folderPath: FOLDER });
    await screen.findByRole("option", { name: /^a1\.zip/ });
    expect(shelf()).toBeNull();
    expect(toggle("ファイル")?.getAttribute("aria-pressed")).toBe("true");

    await user.click(toggle("本棚") as HTMLElement);
    expect(shelf()).not.toBeNull();
    expect(screen.queryByRole("listbox", { name: "ファイル" })).toBeNull();
    expect(toggle("本棚")?.getAttribute("aria-pressed")).toBe("true");

    await user.click(toggle("ファイル") as HTMLElement);
    expect(shelf()).toBeNull();
    expect(screen.getByRole("listbox", { name: "ファイル" })).toBeTruthy();
  });

  it("shows one of the files, the bookshelf and the recent folders at a time while a folder is shown", async () => {
    const { user } = renderHome({ folderPath: FOLDER });
    await screen.findByRole("option", { name: /^a1\.zip/ });
    const files = () => screen.queryByRole("listbox", { name: "ファイル" });

    await user.click(toggle("本棚") as HTMLElement);
    expect(shelf()).not.toBeNull();
    await user.click(toggle("最近") as HTMLElement);
    expect(recentList()).not.toBeNull();
    expect(shelf()).toBeNull();
    expect(files()).toBeNull();
    expect(toggle("最近")?.getAttribute("aria-pressed")).toBe("true");

    await user.click(toggle("ファイル") as HTMLElement);
    expect(files()).not.toBeNull();
    expect(recentList()).toBeNull();
  });

  it("goes back to the files when another folder is selected", async () => {
    const { user, showFolder } = renderHome({ folderPath: FOLDER });
    await screen.findByRole("option", { name: /^a1\.zip/ });
    await user.click(toggle("本棚") as HTMLElement);
    expect(shelf()).not.toBeNull();
    showFolder("/m/C");
    expect(shelf()).toBeNull();
  });

  it("goes back to the files when the last book is removed, and stays there when one is added", async () => {
    const { user, showBooks } = renderHome({ folderPath: FOLDER });
    await screen.findByRole("option", { name: /^a1\.zip/ });
    await user.click(toggle("本棚") as HTMLElement);
    expect(shelf()).not.toBeNull();
    showBooks([]);
    expect(shelf()).toBeNull();
    showBooks([shelfBook]);
    expect(shelf()).toBeNull();
    expect(toggle("本棚")?.getAttribute("aria-pressed")).toBe("false");
  });

  it("does not offer 本 while a folder is shown and no book is registered", async () => {
    renderHome({ folderPath: FOLDER, items: [] });
    await screen.findByRole("option", { name: /^a1\.zip/ });
    expect(toggle("本棚")).toBeNull();
  });

  it("renders home.top above the bookshelf on the home screen", () => {
    renderHome({ home: { top: <p>平台の印</p>, replacement: null } });
    const top = screen.getByText("平台の印");
    const heading = screen.getByText("本棚", { selector: ".file-list__header-title" });
    expect(top.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(shelf()).not.toBeNull();
  });

  it("renders home.top above the recent folders and the guidance too", () => {
    renderHome({ items: [], home: { top: <p>平台の印</p>, replacement: null } });
    expect(screen.getByText("平台の印")).toBeTruthy();
    expect(recentList()).not.toBeNull();
  });

  it("replaces bookshelf and recent with home.replacement", () => {
    renderHome({ home: { top: null, replacement: <p>平台の本すべての印</p> } });
    expect(screen.getByText("平台の本すべての印")).toBeTruthy();
    expect(shelf()).toBeNull();
    expect(recentList()).toBeNull();
    expect(toggle("本棚")).toBeNull();
  });

  it("keeps a keyed element mounted when it moves from home.top to home.replacement", () => {
    const { rerenderHome } = renderHome({
      home: { top: <p key="hiradai">平台の印</p>, replacement: null },
    });
    const before = screen.getByText("平台の印");
    rerenderHome({ top: null, replacement: <p key="hiradai">平台の印</p> });
    expect(shelf()).toBeNull();
    expect(screen.getByText("平台の印")).toBe(before);
  });

  it("keeps focus on the hiradai's toggle when switching to show-all and back", async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const book = (name: string) => ({
      path: `/m/${name}`,
      name,
      size: 1,
      modifiedMs: 1,
      lastOpened: null,
    });
    const books = [book("a.zip"), book("b.zip")];
    const state: HiradaiState = {
      status: "ready",
      error: null,
      targets: [{ path: "/m", label: "m" }],
      target: "/m",
      condition: { kind: "unopened" },
      matched: books,
      picks: books,
      slots: 3,
      reshuffle: vi.fn(),
      selectTarget: vi.fn(),
      selectCondition: vi.fn(),
      refresh: vi.fn(),
    };
    function Home() {
      const [showingAll, setShowingAll] = useState(false);
      return (
        <FileList
          folderPath={null}
          onArchiveSelect={vi.fn()}
          onOpenFiles={vi.fn()}
          onFolderSelect={vi.fn()}
          searchResults={null}
          recentFolders={[recent]}
          onRecentSelect={vi.fn()}
          bookshelf={{
            items: [shelfBook],
            loaded: true,
            onOpen: vi.fn(),
            onRemove: vi.fn(),
            onRelocate: vi.fn(),
          }}
          home={hiradaiHome({
            state,
            onOpen: vi.fn(),
            showingAll,
            onShowAll: () => setShowingAll(true),
            onBack: () => setShowingAll(false),
          })}
        />
      );
    }
    const user = userEvent.setup();
    render(<Home />);
    await user.click(screen.getByRole("button", { name: "全部見る（2 冊）" }));
    expect(shelf()).toBeNull();
    expect(screen.getByRole("list", { name: "平台の本すべて" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "戻る" }));
    await user.keyboard("{Enter}");
    expect(shelf()).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "全部見る（2 冊）" }));
    vi.unstubAllGlobals();
  });

  it("ignores home while a folder is shown", async () => {
    renderHome({
      folderPath: FOLDER,
      home: { top: <p>平台の印</p>, replacement: <p>平台の本すべての印</p> },
    });
    await screen.findByRole("option", { name: /^a1\.zip/ });
    expect(screen.queryByText("平台の印")).toBeNull();
    expect(screen.queryByText("平台の本すべての印")).toBeNull();
  });
});
