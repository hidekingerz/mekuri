import { type BookProgress, parseBookProgress } from "../utils/favoriteBooks";
import { isSameOrInside } from "../utils/paths";
import { getStore } from "./store";

/**
 * 本棚に入れていない本の、最後に読んだ位置。本ごとに別のキー（`readingPosition:<パス>`）に置く
 * （まとめて読み書きすると、同時の保存で片方が消える）。本棚の本の位置は `bookProgress:<id>` にあり、ここには置かない
 */
const POSITION_PREFIX = "readingPosition:";

/** 覚えておく本の数。超えたら、最後に読んだのがいちばん古い本から忘れる */
export const MAX_READING_POSITIONS = 100;

const keyOf = (path: string) => POSITION_PREFIX + path;

export async function findReadingPosition(path: string): Promise<BookProgress | null> {
  const store = await getStore();
  return parseBookProgress(await store.get(keyOf(path)));
}

/** 位置を保存する。初めて覚える本なら、数が上限を超えないように古いものを忘れる */
export async function saveReadingPosition(path: string, progress: BookProgress): Promise<void> {
  const store = await getStore();
  const isNew = (await store.get(keyOf(path))) === undefined;
  await store.set(keyOf(path), progress);
  if (isNew) await forgetOldest();
}

/** 覚えている位置の一覧。読めない値は除く */
export async function listReadingPositions(): Promise<
  Array<{ path: string; progress: BookProgress }>
> {
  const store = await getStore();
  const positions: Array<{ path: string; progress: BookProgress }> = [];
  for (const [key, value] of await store.entries()) {
    if (!key.startsWith(POSITION_PREFIX)) continue;
    const progress = parseBookProgress(value);
    if (progress !== null) positions.push({ path: key.slice(POSITION_PREFIX.length), progress });
  }
  return positions;
}

async function forgetOldest(): Promise<void> {
  const store = await getStore();
  const remembered = (await store.entries())
    .filter(([key]) => key.startsWith(POSITION_PREFIX))
    // 読めない値は、いちばん古いものとして扱う
    .map(([key, value]) => ({ key, readAt: parseBookProgress(value)?.readAt ?? -1 }));
  if (remembered.length <= MAX_READING_POSITIONS) return;
  remembered.sort((a, b) => a.readAt - b.readAt);
  for (const { key } of remembered.slice(0, remembered.length - MAX_READING_POSITIONS)) {
    await store.delete(key);
  }
}

/** ファイルを動かしたとき、位置も新しいパスへ移す（行き先にあった位置は捨てる）。位置が無ければ何もしない */
export async function moveReadingPosition(from: string, to: string): Promise<void> {
  const store = await getStore();
  const value = await store.get(keyOf(from));
  if (value === undefined) return;
  await store.set(keyOf(to), value);
  await store.delete(keyOf(from));
}

/** paths それぞれのパス自身か、その下にあるファイルの位置を忘れる（ゴミ箱へ移したとき） */
export async function removeReadingPositionsAt(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const store = await getStore();
  for (const [key] of await store.entries()) {
    if (!key.startsWith(POSITION_PREFIX)) continue;
    const path = key.slice(POSITION_PREFIX.length);
    if (paths.some((p) => isSameOrInside(p, path))) await store.delete(key);
  }
}

/** 位置を取り出して忘れる（本棚に入れた本へ引き継ぐとき）。無ければ null */
export async function takeReadingPosition(path: string): Promise<BookProgress | null> {
  const store = await getStore();
  const progress = parseBookProgress(await store.get(keyOf(path)));
  await store.delete(keyOf(path));
  return progress;
}
