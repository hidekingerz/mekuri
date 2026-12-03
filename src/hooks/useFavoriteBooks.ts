import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readCover } from "../api/covers";
import { existingFiles } from "../api/directory";
import { listFavoriteBooks, onFavoriteBooksChanged } from "../api/favoriteBooks";
import { onFileChanged } from "../api/fileEvents";
import { type BookProgress, type FavoriteBook, sortShelf } from "../utils/favoriteBooks";

export type ShelfItem = {
  book: FavoriteBook;
  progress: BookProgress | null;
  exists: boolean;
  cover: string | null;
};

async function coverOrNull(id: string): Promise<string | null> {
  try {
    return await readCover(id);
  } catch (err) {
    console.error("Failed to read cover:", err);
    return null;
  }
}

/**
 * 本棚の本（画面に出す形）。登録が変わったとき・ファイルが動いたとき・
 * reloadTrigger が変わったときに読み直す。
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

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    try {
      const listed = await listFavoriteBooks();
      const existing = new Set(await existingFiles(listed.map((entry) => entry.book.path)));
      const resolved = await Promise.all(
        listed.map(async (entry) => ({
          ...entry,
          exists: existing.has(entry.book.path),
          cover: await coverOrNull(entry.book.id),
        })),
      );
      if (requestId !== requestIdRef.current) return;
      setItems(sortShelf(resolved));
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
    const unlisteners = [onFavoriteBooksChanged(load), onFileChanged(load)];
    return () => {
      for (const unlisten of unlisteners) unlisten.then((fn) => fn());
    };
  }, [load]);

  const paths = useMemo(() => new Set(items.map((item) => item.book.path)), [items]);

  return { items, paths, loaded };
}
