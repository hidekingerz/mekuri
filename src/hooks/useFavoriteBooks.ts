import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readCover } from "../api/covers";
import { existingFiles } from "../api/directory";
import {
  listFavoriteBooks,
  onFavoriteBooksChanged,
  regenerateMissingCovers,
} from "../api/favoriteBooks";
import { onFileChanged } from "../api/fileEvents";
import { onWindowFocused } from "../api/windowFocus";
import { type BookProgress, type FavoriteBook, sortShelf } from "../utils/favoriteBooks";

export type ShelfItem = {
  book: FavoriteBook;
  progress: BookProgress | null;
  exists: boolean;
  cover: string | null;
};

/** 続けて届いた読み直しのきっかけ（変更通知・ファイルの変化・前面に来た）を 1 回にまとめる待ち時間 */
const RELOAD_DELAY_MS = 150;

/** missing は表紙の画像が無いこと（読み込めなかっただけなら false。作り直さない） */
async function loadCover(id: string): Promise<{ cover: string | null; missing: boolean }> {
  try {
    const cover = await readCover(id);
    return { cover, missing: cover === null };
  } catch (err) {
    console.error("Failed to read cover:", err);
    return { cover: null, missing: false };
  }
}

/**
 * 本棚の本（画面に出す形）。登録が変わったとき・ファイルが動いたとき・
 * ウィンドウが前面に来たとき・reloadTrigger が変わったときに読み直す。
 */
export function useFavoriteBooks(reloadTrigger: number): {
  items: ShelfItem[];
  paths: ReadonlySet<string>;
  loaded: boolean;
} {
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  // 古い応答を捨てるためのリクエスト連番
  const requestIdRef = useRef(0);
  // 読んだ表紙（id ごと）。読み直すたびに表紙を読み込み直さないように。
  // 表紙が無かった本は覚えない（あとからできた表紙を出すため）。パスが変わった本・外した本は捨てる
  const coversRef = useRef(new Map<string, { path: string; cover: string }>());

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    try {
      const listed = await listFavoriteBooks();
      const existing = new Set(await existingFiles(listed.map((entry) => entry.book.path)));
      const covers = coversRef.current;
      const resolved = await Promise.all(
        listed.map(async (entry) => {
          const { id, path } = entry.book;
          const cached = covers.get(id);
          const { cover, missing } =
            cached?.path === path ? { cover: cached.cover, missing: false } : await loadCover(id);
          return { ...entry, exists: existing.has(path), cover, missing };
        }),
      );
      if (requestId !== requestIdRef.current) return;
      // 登録したときに表紙を作れなかった（作り終える前にアプリを閉じた、など）本は、ここで作り直す
      regenerateMissingCovers(
        resolved.filter((item) => item.missing && item.exists).map((item) => item.book),
      );
      covers.clear();
      for (const item of resolved) {
        if (item.cover !== null)
          covers.set(item.book.id, { path: item.book.path, cover: item.cover });
      }
      setItems(sortShelf(resolved.map(({ missing: _, ...item }) => item)));
      setLoaded(true);
    } catch (err) {
      console.error("Failed to load favorite books:", err);
      // 読めなくても読み込みは終えたことにする（本棚を待ったまま、最初の画面が空にならないように）
      if (requestId === requestIdRef.current) setLoaded(true);
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTrigger is intentionally used to force re-fetch
  useEffect(() => {
    void load();
  }, [load, reloadTrigger]);

  useEffect(() => {
    // 最初のきっかけから RELOAD_DELAY_MS 後に 1 回だけ読み直す（その間に届いたきっかけはまとめる）。
    // 待ちを延ばし直さないので、きっかけが続いても読み直しは止まらない
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleLoad = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void load();
      }, RELOAD_DELAY_MS);
    };
    // ビューワーでの読み進みは知らせが来ないので、メインウィンドウに戻ったときに読み直す
    const unlisteners = [
      onFavoriteBooksChanged(scheduleLoad),
      onFileChanged(scheduleLoad),
      onWindowFocused(scheduleLoad),
    ];
    return () => {
      clearTimeout(timer);
      for (const unlisten of unlisteners) unlisten.then((fn) => fn());
    };
  }, [load]);

  const paths = useMemo(() => new Set(items.map((item) => item.book.path)), [items]);

  return { items, paths, loaded };
}
