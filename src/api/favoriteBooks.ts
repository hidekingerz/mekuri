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
async function readAllBooks(): Promise<FavoriteBook[]> {
  const store = await getStore();
  const books: FavoriteBook[] = [];
  for (const [key, value] of await store.entries()) {
    if (!key.startsWith(BOOK_PREFIX)) continue;
    const book = parseFavoriteBook(key.slice(BOOK_PREFIX.length), value);
    if (book !== null) books.push(book);
  }
  return books;
}

/**
 * 登録の一覧。同じパスの登録が 2 つ以上ある（別々のウィンドウから同時に登録したなど）ときは、
 * いちばん古い登録だけをその本の登録として扱う。保存されている値は変えない。
 */
async function readBooks(): Promise<FavoriteBook[]> {
  const byPath = new Map<string, FavoriteBook>();
  for (const book of await readAllBooks()) {
    const current = byPath.get(book.path);
    if (current === undefined || book.addedAt < current.addedAt) byPath.set(book.path, book);
  }
  return [...byPath.values()];
}

/** このウィンドウの中で、登録を変える操作を 1 つずつ順に行う（読んでから書くまでの間に別の操作が割り込まないように） */
let pendingChange: Promise<unknown> = Promise.resolve();

function serialized<T>(change: () => Promise<T>): Promise<T> {
  const result = pendingChange.then(change);
  pendingChange = result.catch(() => {});
  return result;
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
  const [book] = await addFavoriteBooks([path]);
  return book;
}

/**
 * paths の本をまとめて登録し、パスごとの登録（登録済みならその登録）を返す。
 * 何冊でも変更通知は 1 回だけ送る（1 冊ずつ送ると、本棚がそのたびに読み直す）。
 */
export function addFavoriteBooks(paths: string[]): Promise<FavoriteBook[]> {
  return serialized(() => addBooks(paths));
}

async function addBooks(paths: string[]): Promise<FavoriteBook[]> {
  const byPath = new Map((await readBooks()).map((b) => [b.path, b]));
  const store = await getStore();
  const result: FavoriteBook[] = [];
  const added: FavoriteBook[] = [];
  for (const path of new Set(paths)) {
    const existing = byPath.get(path);
    if (existing) {
      result.push(existing);
      continue;
    }
    const book: FavoriteBook = { id: crypto.randomUUID(), path, addedAt: Date.now() };
    await store.set(BOOK_PREFIX + book.id, { path: book.path, addedAt: book.addedAt });
    result.push(book);
    added.push(book);
  }
  if (added.length > 0) await emitFavoriteBooksChanged();
  // 表紙は待たずに作る。失敗しても登録は成功のまま
  for (const book of added) enqueueCover(book.id, book.path);
  return result;
}

/**
 * 表紙を作る本の列。表紙づくり（先頭ページの読み込みと縮小）は重いので、1 冊ずつ順に作る
 * （まとめて登録した本の表紙を一度に作ると、IPC とメインスレッドが埋まって、ほかの操作が待たされる）
 */
const coverQueue: { id: string; path: string }[] = [];
let coverQueueRunning = false;

function enqueueCover(id: string, path: string): void {
  coverQueue.push({ id, path });
  if (coverQueueRunning) return;
  coverQueueRunning = true;
  void runCoverQueue();
}

async function runCoverQueue(): Promise<void> {
  try {
    for (let next = coverQueue.shift(); next !== undefined; next = coverQueue.shift()) {
      await createCoverAndNotify(next.id, next.path);
    }
  } finally {
    coverQueueRunning = false;
  }
}

async function isRegistered(id: string): Promise<boolean> {
  return (await (await getStore()).get(BOOK_PREFIX + id)) !== undefined;
}

/**
 * 表紙ができたら本棚へ知らせる。順番が来る前に登録が外されていたら作らない。
 * 作っている間に外されていたら、できた表紙を捨てる
 */
async function createCoverAndNotify(id: string, path: string): Promise<void> {
  try {
    if (!(await isRegistered(id))) return;
    await createCover(id, path);
    if (!(await isRegistered(id))) {
      await deleteCoverQuietly(id);
      return;
    }
    await emitFavoriteBooksChanged();
  } catch (e) {
    console.error("Failed to create cover:", e);
  }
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

export function removeFavoriteBook(id: string): Promise<void> {
  return removeFavoriteBooks([id]);
}

/** ids の本をまとめて外す。何冊でも変更通知は 1 回だけ送る（1 冊ずつ送ると、本棚がそのたびに読み直す） */
export function removeFavoriteBooks(ids: string[]): Promise<void> {
  return serialized(() => removeBooks(ids));
}

async function removeBooks(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const all = await readAllBooks();
  const paths = new Set(all.filter((b) => ids.includes(b.id)).map((b) => b.path));
  // 同じパスの重複した登録も一緒に外す（残すと、外したはずの本が本棚に戻ってくる）
  const targets = new Set([...ids, ...all.filter((b) => paths.has(b.path)).map((b) => b.id)]);
  for (const target of targets) {
    await deleteBook(target);
    await deleteCoverQuietly(target);
  }
  await emitFavoriteBooksChanged();
}

/** paths それぞれのパス自身か、その下にある登録を外し、外した数を返す。 */
export function removeFavoriteBooksAt(paths: string[]): Promise<number> {
  return serialized(() => removeBooksAt(paths));
}

async function removeBooksAt(paths: string[]): Promise<number> {
  const targets = (await readAllBooks()).filter((b) =>
    paths.some((p) => isSameOrInside(p, b.path)),
  );
  for (const book of targets) {
    await deleteBook(book.id);
    await deleteCoverQuietly(book.id);
  }
  if (targets.length > 0) await emitFavoriteBooksChanged();
  // 重複した登録は 1 冊として数える
  return new Set(targets.map((b) => b.path)).size;
}

/** 移動・名前変更した本の登録を新しいパスへ付け替える。登録が無ければ何もしない。 */
export function relocateFavoriteBook(oldPath: string, newPath: string): Promise<void> {
  return serialized(() => relocateBook(oldPath, newPath));
}

async function relocateBook(oldPath: string, newPath: string): Promise<void> {
  const book = (await readBooks()).find((b) => b.path === oldPath);
  if (!book) return;
  // 行き先に別の本が登録されたまま（ファイルは見つからない状態）なら、動かした本が実体なので古い登録を外す。
  // 元のパスに残った重複した登録も外す
  const stales = (await readAllBooks()).filter(
    (b) => (b.path === newPath || b.path === oldPath) && b.id !== book.id,
  );
  for (const stale of stales) {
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
