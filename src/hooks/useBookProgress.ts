import { useCallback, useEffect, useRef, useState } from "react";
import {
  addFavoriteBook,
  findFavoriteBook,
  onFavoriteBooksChanged,
  type RemovedBooks,
  removeFavoriteBook,
  saveBookProgress,
} from "../api/favoriteBooks";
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
  /** 開いたときに保存されていた位置。開く位置を決めるのに使うので、読み進めても変えない */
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
  /** 表示している見開きを知らせる。本棚の本なら位置を保存する */
  recordView: (view: View) => void;
};

/**
 * 開いているファイルが本棚の本かどうかと、その本の位置の保存。
 * 別のウィンドウで登録・解除されたら調べ直す。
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
      const book = item?.book ?? null;
      const prev = loadedRef.current;
      if (prev?.path === path) {
        // 開いたあとの読み直し。別の本に変わったときだけ、位置の元を読み直した値にする
        if (prev.book?.id !== book?.id) lastProgressRef.current = item?.progress ?? null;
        setLoaded({ ...prev, book });
      } else {
        lastProgressRef.current = item?.progress ?? null;
        setLoaded({ path, book, progress: item?.progress ?? null });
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

  const save = useCallback((target: FavoriteBook, view: View) => {
    const next = progressAfterView(lastProgressRef.current, { ...view, now: Date.now() });
    if (next === null) return;
    lastProgressRef.current = next;
    savingRef.current = savingRef.current
      .then(() => saveBookProgress(target.id, next))
      .catch((err) => console.error("Failed to save the reading position:", err));
  }, []);

  const recordView = useCallback(
    (view: View) => {
      lastViewRef.current = view;
      const target = bookRef.current;
      if (target) save(target, view);
    },
    [save],
  );

  // 切り替えの途中か。続けて押したとき（ダブルクリックなど）に、同じ本を二重に登録しないように
  const togglingRef = useRef(false);

  const toggle = useCallback(async (): Promise<RemovedBooks | null> => {
    const state = loadedRef.current;
    if (!state || state.path !== archivePath) return null;
    if (state.book) {
      const removed = state.book;
      // 外しているあいだのページ送りで書かないよう、先に止める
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
