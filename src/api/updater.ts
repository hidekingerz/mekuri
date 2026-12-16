import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { relaunch as processRelaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import {
  accumulateProgress,
  type DownloadProgress,
  INITIAL_PROGRESS,
} from "../utils/updateProgress";
import type { UpdateInfo } from "../utils/updateState";

export type AvailableUpdate = UpdateInfo;

// プラグインの Update は check() の結果に紐づくため、直近の結果をモジュール内に保持する。
let pending: Update | null = null;

/** 最新リリースを確認する。更新が無ければ null。 */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
  const previous = pending;
  const update = await check();
  pending = update;
  await previous?.close().catch(() => {});
  if (!update) return null;
  return { version: update.version, notes: update.body ?? null };
}

/** 直近の checkForUpdate で見つかった更新をダウンロードしてインストールする。 */
export async function downloadAndInstall(
  onProgress: (progress: DownloadProgress) => void,
): Promise<void> {
  if (!pending) {
    throw new Error("No update has been checked");
  }
  let progress = INITIAL_PROGRESS;
  await pending.downloadAndInstall((event) => {
    progress = accumulateProgress(progress, event);
    onProgress(progress);
  });
}

/** アプリを再起動して新バージョンを立ち上げる。 */
export async function relaunch(): Promise<void> {
  await processRelaunch();
}

/**
 * アプリメニューの「アップデートを確認…」の要求を受け取る（受け取ったら消える）。
 * メインウィンドウを作り直して開いたときは、イベントより先にウィンドウが無いので、開いたあとにこれで知る。
 */
export async function takeUpdateCheckRequest(): Promise<boolean> {
  return invoke<boolean>("take_update_check_request");
}

/** アプリメニューの「アップデートを確認…」が選ばれたことを知らせる。 */
export function onUpdateCheckRequested(listener: () => void): Promise<UnlistenFn> {
  return listen("update-check-requested", listener);
}

/** このウィンドウがフォーカスを得たこと（ほかのアプリやウィンドウから戻ったこと）を知らせる。 */
export function onWindowFocused(listener: () => void): Promise<UnlistenFn> {
  return getCurrentWindow().onFocusChanged(({ payload: focused }) => {
    if (focused) listener();
  });
}
