import type { DirectoryEntry } from "../types";
import { DEFAULT_CONDITION, type HiradaiBook, type HiradaiCondition } from "../types/hiradai";
import { compareNatural } from "./naturalOrder";
import { baseName, segmentsBelow } from "./paths";

/** 平台の本 1 冊の幅と、本どうしの間（px）。 */
const BOOK_WIDTH = 112;
const BOOK_GAP = 16;
/** 平台（.hiradai）の左右の余白（px）。global.css と同じ値にする（hiradai.test.ts で確かめる） */
export const HIRADAI_PADDING_X = 16;
const MIN_SHELF = 3;
const MAX_SHELF = 8;

/** date に n か月を足す（UTC）。足した先に同じ日が無ければ、その月の末日にする（1/31 + 1 か月は 2 月末）。 */
function addMonths(time: number, n: number): number {
  const date = new Date(time);
  const month = date.getUTCMonth() + n;
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return Date.UTC(
    date.getUTCFullYear(),
    month,
    Math.min(date.getUTCDate(), lastDay),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
}

/** from から to までに経過した暦の月の数。addMonths(from, n) <= to を満たす最大の n（from が未来なら 0）。 */
function elapsedMonths(from: number, to: number): number {
  const a = new Date(from);
  const b = new Date(to);
  const n = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  // n は暦の月の差。日付が届いていなければ 1 つ少ない（from が未来のときは 0 に丸める）
  return Math.max(addMonths(from, n) > to ? n - 1 : n, 0);
}

/** 条件に合う本だけを返す。開いた記録の有無だけで決め、更新日時などでは代用しない。 */
export function matchBooks(
  entries: DirectoryEntry[],
  lastOpened: ReadonlyMap<string, number>,
  condition: HiradaiCondition,
  now: number,
): HiradaiBook[] {
  const books: HiradaiBook[] = entries.map((entry) => ({
    path: entry.path,
    name: entry.name,
    size: entry.size ?? null,
    modifiedMs: entry.modified_ms ?? null,
    lastOpened: lastOpened.get(entry.path) ?? null,
  }));
  if (condition.kind === "unopened") return books.filter((book) => book.lastOpened === null);
  // 記録が無い本は、記録を付け始める前に開いたか、開いたことがないかのどちらかなので含める
  return books.filter(
    (book) => book.lastOpened === null || addMonths(book.lastOpened, condition.months) <= now,
  );
}

/** items から重複なしで count 個を選ぶ（Fisher–Yates で混ぜた先頭）。元の配列は変えない。 */
export function pickRandom<T>(
  items: readonly T[],
  count: number,
  random: () => number = Math.random,
): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.max(count, 0));
}

/** ファイルの列の幅から、平台の本を並べられる幅を求める（左右の余白を引く）。 */
export function shelfWidth(columnWidth: number): number {
  return Math.max(columnWidth - 2 * HIRADAI_PADDING_X, 0);
}

/** 本を並べられる幅に並べる冊数（3〜8）。 */
export function shelfCount(width: number): number {
  const fit = Math.floor((width + BOOK_GAP) / (BOOK_WIDTH + BOOK_GAP));
  return Math.min(Math.max(fit, MIN_SHELF), MAX_SHELF);
}

/** 本の帯の文言。記録がないことを「まだ開いていない」とは言わない。 */
export function obiText(book: HiradaiBook, now: number): string {
  if (book.lastOpened === null) return "開いた記録なし";
  const months = elapsedMonths(book.lastOpened, now);
  if (months < 1) return "最近開いた";
  if (months < 12) return `${months} か月ぶり`;
  return `${Math.floor(months / 12)} 年ぶり`;
}

/** 全件の一覧の並び。stale は記録なし、次に開いた日の古い順（同じなら名前）。 */
export function sortAll(books: readonly HiradaiBook[], key: "stale" | "name"): HiradaiBook[] {
  const byName = (a: HiradaiBook, b: HiradaiBook) => compareNatural(a.name, b.name);
  if (key === "name") return [...books].sort(byName);
  return [...books].sort((a, b) => {
    if (a.lastOpened === b.lastOpened) return byName(a, b);
    if (a.lastOpened === null) return -1;
    if (b.lastOpened === null) return 1;
    return a.lastOpened - b.lastOpened;
  });
}

export const CONDITIONS: HiradaiCondition[] = [
  { kind: "unopened" },
  { kind: "stale", months: 1 },
  { kind: "stale", months: 3 },
  { kind: "stale", months: 6 },
  { kind: "stale", months: 12 },
];

export function conditionLabel(condition: HiradaiCondition): string {
  if (condition.kind === "unopened") return "開いた記録のない本";
  if (condition.months === 6) return "半年以上開いていない本";
  if (condition.months === 12) return "1 年以上開いていない本";
  return `${condition.months} か月以上開いていない本`;
}

export function emptyText(condition: HiradaiCondition): string {
  if (condition.kind === "unopened") return "この中の本は、すべて開いた記録があります";
  return `${conditionLabel(condition)}はありません`;
}

/**
 * 平台の対象の候補。「平台の対象にする」で指定したフォルダを、指定した順に並べる。
 * どのお気に入りの下にもないフォルダは出さない。お気に入りそのものはフォルダ名、下にあれば「お気に入り名 / 下の場所」で出す。
 */
export function hiradaiTargets(
  favorites: string[],
  folders: string[],
): { path: string; label: string }[] {
  const targets: { path: string; label: string }[] = [];
  for (const folder of folders) {
    // 末尾の区切りだけが違うパスは同じフォルダとして 1 つにする
    if (targets.some((target) => segmentsBelow(target.path, folder)?.length === 0)) continue;
    const itself = favorites.find((favorite) => segmentsBelow(favorite, folder)?.length === 0);
    if (itself !== undefined) {
      targets.push({ path: folder, label: baseName(itself) });
      continue;
    }
    for (const favorite of favorites) {
      const below = segmentsBelow(favorite, folder);
      if (below === null) continue;
      targets.push({ path: folder, label: `${baseName(favorite)} / ${below.join("/")}` });
      break;
    }
  }
  return targets;
}

/** 保存した対象が候補にあればそれ、無ければ先頭、候補が空なら null。 */
export function resolveTarget(saved: string | null, targets: { path: string }[]): string | null {
  if (targets.some((target) => target.path === saved)) return saved;
  return targets[0]?.path ?? null;
}

/** 保存値から条件を戻す。壊れた値は既定の条件にする。 */
export function parseCondition(value: unknown): HiradaiCondition {
  const { kind, months } = (value ?? {}) as { kind?: unknown; months?: unknown };
  if (kind === "unopened") return { kind };
  const match = CONDITIONS.find(
    (c) => kind === "stale" && c.kind === "stale" && c.months === months,
  );
  return match ?? DEFAULT_CONDITION;
}
