import type { HiradaiCondition } from "../types/hiradai";
import { parseCondition } from "../utils/hiradai";
import { isSameOrInside, segmentsBelow } from "../utils/paths";
import { getStore } from "./store";

// 項目ごとに別のキーにする（まとめて読み書きすると、同時の保存で片方が消える）
const TARGET_KEY = "hiradaiTarget";
const FOLDERS_KEY = "hiradaiFolders";
const CONDITION_KEY = "hiradaiCondition";
/** 候補を指定したフォルダだけにする前の対象を、引き継いだかどうか */
const MIGRATED_KEY = "hiradaiTargetsMigrated";

export type HiradaiSettings = {
  target: string | null;
  folders: string[];
  condition: HiradaiCondition;
};

const parseTarget = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

const parseFolders = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** 平台の設定を読む。壊れた値は null・空の一覧・既定の条件に直して返す */
export async function getHiradaiSettings(): Promise<HiradaiSettings> {
  const store = await getStore();
  return {
    target: parseTarget(await store.get(TARGET_KEY)),
    folders: parseFolders(await store.get(FOLDERS_KEY)),
    condition: parseCondition(await store.get(CONDITION_KEY)),
  };
}

export async function setHiradaiTarget(path: string): Promise<void> {
  const store = await getStore();
  await store.set(TARGET_KEY, path);
}

/** 一覧に無ければ足し、対象にもする。前の対象を失わないよう、先に引き継ぎを済ませる */
export async function addHiradaiFolder(
  path: string,
  favorites: readonly string[] = [],
): Promise<void> {
  await migrateHiradaiFolders(favorites);
  const store = await getStore();
  const folders = parseFolders(await store.get(FOLDERS_KEY));
  if (!folders.includes(path)) await store.set(FOLDERS_KEY, [...folders, path]);
  await store.set(TARGET_KEY, path);
}

/**
 * 1 回だけ、候補が指定したフォルダだけになる前の対象（無ければ先頭のお気に入り）を、候補の一覧の後ろに足す。
 * それまでは、お気に入りがすべて候補だったので、指定した一覧に入っていない対象もあり得る
 */
export async function migrateHiradaiFolders(favorites: readonly string[]): Promise<void> {
  const store = await getStore();
  if ((await store.get(MIGRATED_KEY)) === true) return;
  const folders = parseFolders(await store.get(FOLDERS_KEY));
  const carried = parseTarget(await store.get(TARGET_KEY)) ?? favorites[0] ?? null;
  const next = carried === null || folders.includes(carried) ? folders : [...folders, carried];
  await store.set(FOLDERS_KEY, next);
  await store.set(MIGRATED_KEY, true);
}

/** 一覧から path（末尾の区切りだけが違うものを含む）を消す。対象が path なら対象も消す。下のフォルダの指定は残す */
export async function removeHiradaiFolder(path: string): Promise<void> {
  const store = await getStore();
  const isSame = (other: string) => segmentsBelow(path, other)?.length === 0;
  const folders = parseFolders(await store.get(FOLDERS_KEY));
  await store.set(
    FOLDERS_KEY,
    folders.filter((f) => !isSame(f)),
  );
  const target = parseTarget(await store.get(TARGET_KEY));
  if (target !== null && isSame(target)) await store.delete(TARGET_KEY);
}

export async function setHiradaiCondition(condition: HiradaiCondition): Promise<void> {
  const store = await getStore();
  await store.set(CONDITION_KEY, condition);
}

/**
 * paths それぞれのパス自身か、その下にある指定を一覧から消す。対象がそこにあれば対象も消す。
 * keep のどれかのパス自身か、その下にある指定は消さない（外したお気に入りの中に、残すお気に入りがあるとき）。
 * 一覧か対象を変えたら true を返す
 */
export async function removeHiradaiFoldersAt(
  paths: string[],
  keep: readonly string[] = [],
): Promise<boolean> {
  if (paths.length === 0) return false;
  const store = await getStore();
  const isRemoved = (path: string) =>
    paths.some((p) => isSameOrInside(p, path)) && !keep.some((k) => isSameOrInside(k, path));
  const folders = parseFolders(await store.get(FOLDERS_KEY));
  const kept = folders.filter((f) => !isRemoved(f));
  const foldersChanged = kept.length !== folders.length;
  if (foldersChanged) await store.set(FOLDERS_KEY, kept);
  const target = parseTarget(await store.get(TARGET_KEY));
  const targetRemoved = target !== null && isRemoved(target);
  if (targetRemoved) await store.delete(TARGET_KEY);
  return foldersChanged || targetRemoved;
}
