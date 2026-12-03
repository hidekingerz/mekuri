import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  type BookProgress,
  type FavoriteBook,
  parseBookProgress,
  parseFavoriteBook,
} from "../utils/favoriteBooks";
import { isSameOrInside } from "../utils/paths";
import { createCover } from "./coverSource";
import { deleteCover } from "./covers";
import { getStore } from "./store";

const BOOK_PREFIX = "favoriteBook:";
const PROGRESS_PREFIX = "bookProgress:";
/** 本棚の登録が変わったことを知らせるアプリ内イベント */
const FAVORITE_BOOKS_CHANGED = "favorite-books-changed";

export type ShelfItem = { book: FavoriteBook; progress: BookProgress | null };

/** 本ごとに別のキーへ保存する（まとめて読み書きすると、同時の保存で片方が消える） */
async function readBooks(): Promise<FavoriteBook[]> {
  const store = await getStore();
  const books: FavoriteBook[] = [];
  for (const [key, value] of await store.entries()) {
    if (!key.startsWith(BOOK_PREFIX)) continue;
    const book = parseFavoriteBook(key.slice(BOOK_PREFIX.length), value);
    if (book !== null) books.push(book);
  }
  return books;
}

async function readProgress(id: string): Promise<BookProgress | null> {
  const store = await getStore();
  return parseBookProgress(await store.get(PROGRESS_PREFIX + id));
}

export async function listFavoriteBooks(): Promise<ShelfItem[]> {
  const books = await readBooks();
  return Promise.all(books.map(async (book) => ({ book, progress: await readProgress(book.id) })));
}

export async function findFavoriteBook(path: string): Promise<ShelfItem | null> {
  const book = (await readBooks()).find((b) => b.path === path);
  if (!book) return null;
  return { book, progress: await readProgress(book.id) };
}

export async function addFavoriteBook(path: string): Promise<FavoriteBook> {
  const existing = (await readBooks()).find((b) => b.path === path);
  if (existing) return existing;
  const store = await getStore();
  const book: FavoriteBook = { id: crypto.randomUUID(), path, addedAt: Date.now() };
  await store.set(BOOK_PREFIX + book.id, { path: book.path, addedAt: book.addedAt });
  await emitFavoriteBooksChanged();
  // 表紙は待たずに作る。失敗しても登録は成功のまま
  createCover(book.id, path).catch((e) => console.error("Failed to create cover:", e));
  return book;
}

async function deleteBook(id: string): Promise<void> {
  const store = await getStore();
  await store.delete(BOOK_PREFIX + id);
  await store.delete(PROGRESS_PREFIX + id);
}

async function deleteCoverQuietly(id: string): Promise<void> {
  try {
    await deleteCover(id);
  } catch (e) {
    console.error("Failed to delete cover:", e);
  }
}

export async function removeFavoriteBook(id: string): Promise<void> {
  await deleteBook(id);
  await deleteCoverQuietly(id);
  await emitFavoriteBooksChanged();
}

/** paths それぞれのパス自身か、その下にある登録を外し、外した数を返す。 */
export async function removeFavoriteBooksAt(paths: string[]): Promise<number> {
  const targets = (await readBooks()).filter((b) => paths.some((p) => isSameOrInside(p, b.path)));
  for (const book of targets) {
    await deleteBook(book.id);
    await deleteCoverQuietly(book.id);
  }
  if (targets.length > 0) await emitFavoriteBooksChanged();
  return targets.length;
}

/** 移動・名前変更した本の登録を新しいパスへ付け替える。登録が無ければ何もしない。 */
export async function relocateFavoriteBook(oldPath: string, newPath: string): Promise<void> {
  const books = await readBooks();
  const book = books.find((b) => b.path === oldPath);
  if (!book) return;
  // 行き先に別の本が登録されたまま（ファイルは見つからない状態）なら、動かした本が実体なので古い登録を外す
  for (const stale of books.filter((b) => b.path === newPath && b.id !== book.id)) {
    await deleteBook(stale.id);
    await deleteCoverQuietly(stale.id);
  }
  const store = await getStore();
  await store.set(BOOK_PREFIX + book.id, { path: newPath, addedAt: book.addedAt });
  await emitFavoriteBooksChanged();
}

/** 登録が無い本（外した直後など）には書かない。ページ送りのたびに呼ばれるので変更通知も送らない。 */
export async function saveBookProgress(id: string, progress: BookProgress): Promise<void> {
  const store = await getStore();
  if ((await store.get(BOOK_PREFIX + id)) === undefined) return;
  await store.set(PROGRESS_PREFIX + id, progress);
}

export function emitFavoriteBooksChanged(): Promise<void> {
  return emit(FAVORITE_BOOKS_CHANGED);
}

export function onFavoriteBooksChanged(listener: () => void): Promise<UnlistenFn> {
  return listen(FAVORITE_BOOKS_CHANGED, listener);
}
