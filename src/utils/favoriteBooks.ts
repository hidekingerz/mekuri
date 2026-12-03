/** coverFailures は表紙を作れなかった回数（保存値に無ければ 0） */
export type FavoriteBook = { id: string; path: string; addedAt: number; coverFailures: number };

/** page は 0 始まり。entry はネストの中のアーカイブ名で、ふつうの本は null */
export type BookPosition = {
  page: number;
  pageCount: number;
  entry: string | null;
};

/** position が null なのは、ネストの中のアーカイブを読み終えて位置を忘れた状態 */
export type BookProgress = {
  position: BookPosition | null;
  finished: boolean;
  readAt: number;
};

export type BookView = {
  firstPage: number;
  isLastSpread: boolean;
  pageCount: number;
  entry: string | null;
  now: number;
};

export type ShelfStatus =
  | { kind: "position"; page: number; pageCount: number }
  | { kind: "finished" }
  | { kind: "missing" }
  | { kind: "none" };

const OUTER_EXTENSION = /\.(zip|cbz|rar|cbr|pdf)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function parseFavoriteBook(id: string, value: unknown): FavoriteBook | null {
  if (!isRecord(value)) return null;
  const { path, addedAt, coverFailures } = value;
  if (typeof path !== "string" || typeof addedAt !== "number") return null;
  // 回数が壊れていても登録は残す（失敗の回数を数え直すだけで済む）
  const failures =
    typeof coverFailures === "number" && Number.isInteger(coverFailures) && coverFailures >= 0
      ? coverFailures
      : 0;
  return { id, path, addedAt, coverFailures: failures };
}

function parsePosition(value: unknown): BookPosition | null {
  if (!isRecord(value)) return null;
  const { page, pageCount, entry } = value;
  if (!Number.isInteger(page) || !Number.isInteger(pageCount)) return null;
  const p = page as number;
  const count = pageCount as number;
  if (p < 0 || count < 1 || p >= count) return null;
  if (entry !== null && typeof entry !== "string") return null;
  return { page: p, pageCount: count, entry };
}

export function parseBookProgress(value: unknown): BookProgress | null {
  if (!isRecord(value)) return null;
  const { position, finished, readAt } = value;
  if (typeof finished !== "boolean" || typeof readAt !== "number") return null;
  if (position === null) return { position: null, finished, readAt };
  const parsed = parsePosition(position);
  if (parsed === null) return null;
  return { position: parsed, finished, readAt };
}

/** 開くときの最初のページ。読み終えた本、範囲外、別のネスト先は表紙から */
export function resumePageFor(
  progress: BookProgress | null,
  pageCount: number,
  entry: string | null,
): number {
  if (progress === null || progress.finished || progress.position === null) {
    return 0;
  }
  const { position } = progress;
  if (position.entry !== entry) return 0;
  if (position.page >= pageCount) return 0;
  return position.page;
}

/** ネストの選択を省くときの、前回のアーカイブ名（まだ中にあるときだけ） */
export function pickNestedEntry(progress: BookProgress | null, names: string[]): string | null {
  const entry = progress?.position?.entry ?? null;
  if (entry === null) return null;
  return names.includes(entry) ? entry : null;
}

/** 表示した見開きから保存する内容を作る。null は「保存しない」 */
export function progressAfterView(prev: BookProgress | null, view: BookView): BookProgress | null {
  if (view.entry !== null) {
    // ネストの中を読み終えても、外側のファイルは読了にしない
    if (view.isLastSpread) {
      return { position: null, finished: false, readAt: view.now };
    }
  } else if (prev?.finished && view.firstPage === 0 && !view.isLastSpread) {
    return null;
  }
  return {
    position: {
      page: view.firstPage,
      pageCount: view.pageCount,
      entry: view.entry,
    },
    finished: view.isLastSpread,
    readAt: view.now,
  };
}

export function shelfStatus(progress: BookProgress | null, exists: boolean): ShelfStatus {
  if (!exists) return { kind: "missing" };
  if (progress === null) return { kind: "none" };
  if (progress.finished) return { kind: "finished" };
  if (progress.position === null) return { kind: "none" };
  return {
    kind: "position",
    page: progress.position.page + 1,
    pageCount: progress.position.pageCount,
  };
}

/** 最後に読んだ順（未読は追加した日時）に新しいものから並べる */
export function sortShelf<T extends { book: FavoriteBook; progress: BookProgress | null }>(
  items: T[],
): T[] {
  const key = (item: T) => item.progress?.readAt ?? item.book.addedAt;
  return [...items].sort((a, b) => key(b) - key(a));
}

export function bookTitle(book: FavoriteBook, progress: BookProgress | null): string {
  const outer = baseName(book.path).replace(OUTER_EXTENSION, "");
  const entry = progress?.position?.entry;
  return entry ? `${outer} › ${baseName(entry)}` : outer;
}
