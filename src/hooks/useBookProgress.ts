import { useCallback, useEffect, useRef, useState } from "react";
import {
  addFavoriteBook,
  findFavoriteBook,
  onFavoriteBooksChanged,
  type RemovedBooks,
  removeFavoriteBook,
  saveBookProgress,
} from "../api/favoriteBooks";
import { recordOpened } from "../api/lastOpened";
import { findReadingPosition, saveReadingPosition } from "../api/readingPositions";
import {
  type BookProgress,
  type BookView,
  type FavoriteBook,
  progressAfterView,
} from "../utils/favoriteBooks";

type View = Omit<BookView, "now">;

type Loaded = {
  path: string;
  book: FavoriteBook | null;
  /**
   * 開いたときに保存されていた位置（本棚の本はその本の位置、ほかは本棚の外で覚えた位置）。
   * 開く位置を決めるのに使うので、読み進めても変えない
   */
  progress: BookProgress | null;
};

export type BookProgressState = {
  /** 開いているファイルの登録を調べ終えたか */
  ready: boolean;
  book: FavoriteBook | null;
  progress: BookProgress | null;
  /**
   * 登録と解除を切り替える。解除したときは外す前の保存値（元に戻すのに使う）を、登録したときと
   * 何もしなかったとき（切り替えの途中に呼んだ）は null を返す
   */
  toggleFavorite: () => Promise<RemovedBooks | null>;
  /** 表示している見開きを知らせる。位置を保存する（本棚の本はその本に、ほかは本棚の外に） */
  recordView: (view: View) => void;
};

/**
 * 開いているファイルが本棚の本かどうかと、位置の保存。本棚に入れていない本も、本棚の外（`api/readingPositions`）に
 * 最後の位置を覚える。別のウィンドウで登録・解除されたら調べ直す。
 * 開くファイルが変わるたびに、開いた日時も記録する（`api/lastOpened`。位置を保存しない場合も）。
 */
export function useBookProgress(archivePath: string | null): BookProgressState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;
  // 最後に保存した（または読み込んだ）位置。次の保存の内容を決めるのに使う
  const lastProgressRef = useRef<BookProgress | null>(null);
  // 最後に表示した見開き。登録した直後に、いまの位置を保存するのに使う
  const lastViewRef = useRef<View | null>(null);
  // 保存は順に流す。前の保存があとから届いて、位置が古い値に戻らないように
  const savingRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    lastViewRef.current = null;
    if (!archivePath) return;
    const path = archivePath;
    // 位置の保存と違い、調べ終えるのを待たない。失敗しても本は開ける
    void recordOpened(path).catch((err) => console.error("Failed to record the opened time:", err));
    let cancelled = false;
    // 読み込みの通し番号。続けて変わったとき、古い読み込みの結果で上書きしない
    let started = 0;

    const load = async () => {
      started += 1;
      const id = started;
      let item: Awaited<ReturnType<typeof findFavoriteBook>> = null;
      try {
        item = await findFavoriteBook(path);
      } catch (err) {
        // 調べられなくても、本は表紙から開けるようにする
        console.error("Failed to look up the favorite book:", err);
      }
      if (cancelled || id !== started) return;
      let remembered: BookProgress | null = null;
      if (item === null) {
        try {
          remembered = await findReadingPosition(path);
        } catch (err) {
          // 読めなくても、本は表紙から開けるようにする
          console.error("Failed to read the reading position:", err);
        }
        if (cancelled || id !== started) return;
      }
      const book = item?.book ?? null;
      const progress = item?.progress ?? remembered;
      const prev = loadedRef.current;
      if (prev?.path === path) {
        // 開いたあとの読み直し。別の本に変わったときだけ、位置の元を読み直した値にする
        if (prev.book?.id !== book?.id) lastProgressRef.current = progress;
        setLoaded({ ...prev, book });
      } else {
        lastProgressRef.current = progress;
        setLoaded({ path, book, progress });
      }
    };

    // 先にリスナーを登録してから読む。順が逆だと、そのあいだの登録・解除を取りこぼす
    const unlisten = onFavoriteBooksChanged(() => void load());
    void unlisten
      .catch((err) => console.error("Failed to listen favorite book changes:", err))
      .then(() => {
        if (!cancelled) void load();
      });
    return () => {
      cancelled = true;
      void unlisten.then((fn) => fn()).catch(() => {});
    };
  }, [archivePath]);

  const current = loaded !== null && loaded.path === archivePath ? loaded : null;
  const book = current?.book ?? null;
  const bookRef = useRef(book);
  bookRef.current = book;

  /** target は本棚の本、または本棚に入れていない本のパス */
  const save = useCallback((target: FavoriteBook | string, view: View) => {
    const next = progressAfterView(lastProgressRef.current, { ...view, now: Date.now() });
    if (next === null) return;
    lastProgressRef.current = next;
    savingRef.current = savingRef.current
      .then(() =>
        typeof target === "string"
          ? saveReadingPosition(target, next)
          : saveBookProgress(target.id, next),
      )
      .catch((err) => console.error("Failed to save the reading position:", err));
  }, []);

  const recordView = useCallback(
    (view: View) => {
      lastViewRef.current = view;
      // 調べ終える前は、どちらに保存するか（と前の位置）が決まらないので保存しない
      const state = loadedRef.current;
      if (!state || state.path !== archivePath) return;
      save(bookRef.current ?? state.path, view);
    },
    [save, archivePath],
  );

  // 切り替えの途中か。続けて押したとき（ダブルクリックなど）に、同じ本を二重に登録しないように
  const togglingRef = useRef(false);

  const toggle = useCallback(async (): Promise<RemovedBooks | null> => {
    const state = loadedRef.current;
    if (!state || state.path !== archivePath) return null;
    if (state.book) {
      const removed = state.book;
      // 外しているあいだのページ送りで、外す本の位置に書かないよう、先に止める（本棚の外へ保存する）
      bookRef.current = null;
      let snapshot: RemovedBooks;
      try {
        snapshot = await removeFavoriteBook(removed.id);
      } catch (err) {
        bookRef.current = removed;
        throw err;
      }
      setLoaded((prev) => (prev?.path === state.path ? { ...prev, book: null } : prev));
      return snapshot;
    }
    // 表紙はメインウィンドウが本棚を読み込むときに作る（2 つのウィンドウで同じ本の表紙を作らない）
    const added = await addFavoriteBook(state.path, { createCover: false });
    // 登録したら、ページを送るのを待たずにいまの位置を残す
    lastProgressRef.current = null;
    bookRef.current = added;
    setLoaded((prev) => (prev?.path === state.path ? { ...prev, book: added } : prev));
    const view = lastViewRef.current;
    if (view) save(added, view);
    return null;
  }, [archivePath, save]);

  const toggleFavorite = useCallback(async () => {
    if (togglingRef.current) return null;
    togglingRef.current = true;
    try {
      return await toggle();
    } finally {
      togglingRef.current = false;
    }
  }, [toggle]);

  return {
    ready: current !== null,
    book,
    progress: current?.progress ?? null,
    toggleFavorite,
    recordView,
  };
}
