import { isSameOrInside } from "../utils/paths";
import { getStore } from "./store";

/**
 * 本ごとの、ビューワーで最後に開いた日時（ミリ秒）。本ごとに別のキー（`lastOpened:<パス>`）に置く
 * （まとめて読み書きすると、同時の保存で片方が消える）。「しばらく開いていない本」を探すのに使うので、
 * 読んだ位置と違って件数の上限を設けない
 */
const PREFIX = "lastOpened:";

const keyOf = (path: string) => PREFIX + path;

function parseTime(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function recordOpened(path: string, now: number = Date.now()): Promise<void> {
  const store = await getStore();
  await store.set(keyOf(path), now);
}

/** 記録が無いか、読めない値なら null */
export async function findLastOpened(path: string): Promise<number | null> {
  const store = await getStore();
  return parseTime(await store.get(keyOf(path)));
}

/** パス → 最後に開いた日時。読めない値は含めない */
export async function readAllLastOpened(): Promise<Map<string, number>> {
  const store = await getStore();
  const records = new Map<string, number>();
  for (const [key, value] of await store.entries()) {
    if (!key.startsWith(PREFIX)) continue;
    const at = parseTime(value);
    if (at !== null) records.set(key.slice(PREFIX.length), at);
  }
  return records;
}

/**
 * ファイルを動かしたとき、記録も新しいパスへ移す。記録が無ければ何もしない。
 * 行き先にもっと新しい記録があれば、そちらを残す（見つからない本の場所を選び直す前に、新しい場所で開いていたとき）
 */
export async function moveLastOpened(from: string, to: string): Promise<void> {
  const store = await getStore();
  const value = await store.get(keyOf(from));
  if (value === undefined) return;
  const moved = parseTime(value);
  const existing = parseTime(await store.get(keyOf(to)));
  if (existing === null || (moved !== null && moved > existing)) await store.set(keyOf(to), value);
  await store.delete(keyOf(from));
}

/** paths それぞれのパス自身か、その下にあるファイルの記録を消す（ゴミ箱へ移したとき） */
export async function removeLastOpenedAt(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const store = await getStore();
  for (const [key] of await store.entries()) {
    if (!key.startsWith(PREFIX)) continue;
    const path = key.slice(PREFIX.length);
    if (paths.some((p) => isSameOrInside(p, path))) await store.delete(key);
  }
}

/** 今ある記録より新しいときだけ書く（読めない記録は無いものとして扱う） */
export async function setLastOpenedIfNewer(path: string, at: number): Promise<void> {
  const current = await findLastOpened(path);
  if (current !== null && current >= at) return;
  await recordOpened(path, at);
}
