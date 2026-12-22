import { invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { openedRecord, parseRecentFolders, type RecentFolder } from "../utils/recentFolders";
import { getStore } from "./store";

const RECENT_FOLDERS_KEY = "recentFolders";
/** 履歴が変わったことをメインウィンドウへ知らせるアプリ内イベント */
const RECENT_FOLDERS_CHANGED = "recent-folders-changed";

export async function getRecentFolders(): Promise<RecentFolder[]> {
  const store = await getStore({ [RECENT_FOLDERS_KEY]: [] });
  return parseRecentFolders(await store.get(RECENT_FOLDERS_KEY));
}

/**
 * ビューワで filePath を開いたことを記録する。一覧を読んで書き戻すのは Rust の record_recent_folder で、
 * どのウィンドウの記録も 1 件ずつ行う（ウィンドウごとに読んで書き戻すと、同時の記録で片方が消える）。
 */
export async function recordRecentFolder(filePath: string): Promise<void> {
  const record = openedRecord(filePath, Date.now());
  if (!record) return;
  await invoke<void>("record_recent_folder", record);
  await emit(RECENT_FOLDERS_CHANGED);
}

export function onRecentFoldersChanged(listener: () => void): Promise<UnlistenFn> {
  return listen(RECENT_FOLDERS_CHANGED, listener);
}
