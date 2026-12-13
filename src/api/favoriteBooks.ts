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
import { moveLastOpened, removeLastOpenedAt } from "./lastOpened";
import {
  moveReadingPosition,
  removeReadingPositionsAt,
  takeReadingPosition,
} from "./readingPositions";
import { getStore } from "./store";

const BOOK_PREFIX = "favoriteBook:";
const PROGRESS_PREFIX = "bookProgress:";
/** 本棚の登録が変わったことを知らせるアプリ内イベント */
const FAVORITE_BOOKS_CHANGED = "favorite-books-changed";

export type ShelfItem = { book: FavoriteBook; progress: BookProgress | null };

/**
 * 外した本の、外す前の保存値（元に戻すのに使う）。表紙は外したときに消すので持たない
 * （戻した本の表紙は、メインウィンドウが本棚を読み込むときに作り直す）
 */
export type RemovedBooks = {
  entries: { id: string; path: string; registration: unknown; progress: unknown }[];
};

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

export async function addFavoriteBook(
  path: string,
  options: { createCover?: boolean } = {},
): Promise<FavoriteBook> {
  const [book] = await addFavoriteBooks([path], options);
  return book;
}

/**
 * paths の本をまとめて登録し、パスごとの登録（登録済みならその登録）を返す。
 * 何冊でも変更通知は 1 回だけ送る（1 冊ずつ送ると、本棚がそのたびに読み直す）。
 * createCover を false にすると、表紙は作らない（ほかのウィンドウが本棚を読み込むときに作る）。
 */
export function addFavoriteBooks(
  paths: string[],
  { createCover = true }: { createCover?: boolean } = {},
): Promise<FavoriteBook[]> {
  return serialized(() => addBooks(paths, createCover));
}

async function addBooks(paths: string[], withCovers: boolean): Promise<FavoriteBook[]> {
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
    const book: FavoriteBook = {
      id: crypto.randomUUID(),
      path,
      addedAt: Date.now(),
      coverFailures: 0,
    };
    await store.set(BOOK_PREFIX + book.id, { path: book.path, addedAt: book.addedAt });
    // 本棚に入れる前に読んでいた位置を引き継ぐ（本棚の外の位置は消す。同じ本の位置を 2 か所に持たない）
    const remembered = await takeReadingPosition(path);
    if (remembered !== null) await store.set(PROGRESS_PREFIX + book.id, remembered);
    result.push(book);
    added.push(book);
  }
  if (added.length > 0) await emitFavoriteBooksChanged();
  // 表紙は待たずに作る。失敗しても登録は成功のまま
  if (withCovers) for (const book of added) enqueueCover(book.id);
  return result;
}

/** 表紙を作れなかった回数がこれに届いた本は、もう作り直さない（書名を描いた代わりの表紙のまま） */
const MAX_COVER_FAILURES = 3;

/**
 * 表紙を作る本（id）の列。表紙づくり（先頭ページの読み込みと縮小）は重いので、1 冊ずつ順に作る
 * （まとめて登録した本の表紙を一度に作ると、IPC とメインスレッドが埋まって、ほかの操作が待たされる）
 */
const coverQueue: string[] = [];
let coverQueueRunning = false;
/** 列に並んでいる本と、いま表紙を作っている本。同じ本を重ねて並べない */
const coverPending = new Set<string>();
/**
 * このメインウィンドウを開いているあいだに表紙を作れなかった本（id → そのときのパス）。
 * メインウィンドウを開き直すまで作り直さない（本棚を読み直すたびに作り直すと、すぐに失敗の上限を使い切る）。
 * 付け替えてパスが変わった本はまた作る
 */
const coverFailedThisRun = new Map<string, string>();

function enqueueCover(id: string): void {
  if (coverPending.has(id)) return;
  coverPending.add(id);
  coverQueue.push(id);
  if (coverQueueRunning) return;
  coverQueueRunning = true;
  void runCoverQueue();
}

async function runCoverQueue(): Promise<void> {
  try {
    for (let next = coverQueue.shift(); next !== undefined; next = coverQueue.shift()) {
      try {
        await createCoverAndNotify(next);
      } finally {
        coverPending.delete(next);
      }
    }
  } finally {
    coverQueueRunning = false;
  }
}

/**
 * 表紙が無い本（本棚が、ファイルが見つかって表紙が無い本を渡す）の表紙を作り直す。
 * 失敗が上限に届いた本と、このメインウィンドウを開いているあいだに失敗した本は作らない
 */
export function regenerateMissingCovers(books: FavoriteBook[]): void {
  for (const book of books) {
    if (book.coverFailures >= MAX_COVER_FAILURES) continue;
    if (coverFailedThisRun.get(book.id) === book.path) continue;
    enqueueCover(book.id);
  }
}

async function readRegistration(id: string): Promise<FavoriteBook | null> {
  return parseFavoriteBook(id, await (await getStore()).get(BOOK_PREFIX + id));
}

async function isRegistered(id: string): Promise<boolean> {
  return (await (await getStore()).get(BOOK_PREFIX + id)) !== undefined;
}

/**
 * 表紙ができたら本棚へ知らせる。順番が来る前に登録が外されていたら作らない。
 * 作るのは順番が来たときのパスから（並んでいる間に付け替えられても、新しいファイルから作る）。
 * 作っている間に外されていたら、できた表紙を捨てる。作れなかったら失敗の数を足す
 */
async function createCoverAndNotify(id: string): Promise<void> {
  try {
    const book = await readRegistration(id);
    if (book === null || book.coverFailures >= MAX_COVER_FAILURES) return;
    try {
      await createCover(id, book.path);
    } catch (e) {
      console.error("Failed to create cover:", e);
      await recordCoverFailure(id, book.path);
      return;
    }
    if (!(await isRegistered(id))) {
      await deleteCoverQuietly(id);
      return;
    }
    await emitFavoriteBooksChanged();
  } catch (e) {
    console.error("Failed to create cover:", e);
  }
}

/**
 * 表紙を作れなかった回数を登録に足す。ほかの変更を消さないよう、順に行う変更の中で読み直してから書く。
 * 外された本は書き戻さない。付け替えられた本は新しいファイルで数え直すので、数えない
 */
function recordCoverFailure(id: string, path: string): Promise<void> {
  return serialized(async () => {
    const store = await getStore();
    const value = await store.get(BOOK_PREFIX + id);
    const book = parseFavoriteBook(id, value);
    if (book === null || book.path !== path) return;
    coverFailedThisRun.set(id, path);
    await store.set(BOOK_PREFIX + id, {
      ...(value as Record<string, unknown>),
      coverFailures: book.coverFailures + 1,
    });
  });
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

export function removeFavoriteBook(id: string): Promise<RemovedBooks> {
  return removeFavoriteBooks([id]);
}

/**
 * ids の本をまとめて外し、外す前の保存値を返す（restoreFavoriteBooks で元に戻せる）。
 * 何冊でも変更通知は 1 回だけ送る（1 冊ずつ送ると、本棚がそのたびに読み直す）
 */
export function removeFavoriteBooks(ids: string[]): Promise<RemovedBooks> {
  return serialized(() => removeBooks(ids));
}

async function removeBooks(ids: string[]): Promise<RemovedBooks> {
  const removed: RemovedBooks = { entries: [] };
  if (ids.length === 0) return removed;
  const all = await readAllBooks();
  const paths = new Set(all.filter((b) => ids.includes(b.id)).map((b) => b.path));
  // 同じパスの重複した登録も一緒に外す（残すと、外したはずの本が本棚に戻ってくる）
  const targets = new Set([...ids, ...all.filter((b) => paths.has(b.path)).map((b) => b.id)]);
  const store = await getStore();
  for (const target of targets) {
    const registration = await store.get(BOOK_PREFIX + target);
    const book = parseFavoriteBook(target, registration);
    if (book !== null) {
      removed.entries.push({
        id: target,
        path: book.path,
        registration,
        progress: (await store.get(PROGRESS_PREFIX + target)) ?? null,
      });
    }
    await deleteBook(target);
    await deleteCoverQuietly(target);
  }
  await emitFavoriteBooksChanged();
  return removed;
}

/**
 * 外した本を、同じ id・登録・位置のまま戻す。外したあとに同じパスが登録し直されていたら、その本は戻さない
 * （登録し直した方を残す）
 */
export function restoreFavoriteBooks(removed: RemovedBooks): Promise<void> {
  return serialized(async () => {
    if (removed.entries.length === 0) return;
    const registered = new Set((await readAllBooks()).map((b) => b.path));
    const store = await getStore();
    let restored = 0;
    for (const entry of removed.entries) {
      if (registered.has(entry.path)) continue;
      await store.set(BOOK_PREFIX + entry.id, entry.registration);
      if (entry.progress !== null) await store.set(PROGRESS_PREFIX + entry.id, entry.progress);
      // 外していたあいだに本棚の外の位置として覚えた分は捨てる（戻した本の位置を使う）
      await takeReadingPosition(entry.path);
      registered.add(entry.path);
      restored += 1;
    }
    if (restored > 0) await emitFavoriteBooksChanged();
  });
}

/** paths それぞれのパス自身か、その下にある登録（と本棚の外の本の位置、開いた記録）を外し、外した登録の数を返す。 */
export function removeFavoriteBooksAt(paths: string[]): Promise<number> {
  return serialized(() => removeBooksAt(paths));
}

async function removeBooksAt(paths: string[]): Promise<number> {
  await removeReadingPositionsAt(paths);
  await removeLastOpenedAt(paths);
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

/**
 * 移動・名前変更した本の登録（と本棚の外の本の位置、開いた記録）を新しいパスへ付け替える。
 * 登録が無ければ位置と開いた記録だけを動かす。
 */
export function relocateFavoriteBook(oldPath: string, newPath: string): Promise<void> {
  return serialized(() => relocateBook(oldPath, newPath));
}

async function relocateBook(oldPath: string, newPath: string): Promise<void> {
  // 本棚の外の本の位置と開いた記録も、ファイルと一緒に動かす
  await moveReadingPosition(oldPath, newPath);
  await moveLastOpened(oldPath, newPath);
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
  // 新しいファイルなので、表紙を作れなかった回数は数え直す（表紙が無ければ、本棚を出したときにまた作る）
  await store.set(BOOK_PREFIX + book.id, { path: newPath, addedAt: book.addedAt });
  coverFailedThisRun.delete(book.id);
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
