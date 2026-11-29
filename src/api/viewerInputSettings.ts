import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { DEFAULT_WHEEL_INTERVAL_MS } from "../utils/constants";
import { type KeyBindings, parseKeyBindings } from "../utils/keyBindings";
import { parseWheelInterval } from "../utils/settingsValues";
import { getStore } from "./store";

/** 項目ごとに別のキーで保存する（settings.ts と同じ理由: 同時の保存で片方が消えないように） */
const KEY_BINDINGS_KEY = "viewerKeyBindings";
const WHEEL_INTERVAL_KEY = "wheelIntervalMs";
/** 入力の設定が変わったことをビューワーへ知らせるアプリ内イベント */
const VIEWER_INPUT_CHANGED = "viewer-input-changed";

/**
 * 保存を呼んだ順に 1 つずつ行う。続けて入力したとき、遅れて終わった古い保存が新しい値を上書きしないように。
 * 前の保存が失敗しても、次の保存は行う。
 */
let saveQueue: Promise<unknown> = Promise.resolve();
function enqueueSave(task: () => Promise<void>): Promise<void> {
  const run = saveQueue.then(task, task);
  saveQueue = run.catch(() => {});
  return run;
}

export async function getKeyBindings(): Promise<KeyBindings> {
  const store = await getStore();
  return parseKeyBindings(await store.get<unknown>(KEY_BINDINGS_KEY));
}

export function saveKeyBindings(bindings: KeyBindings): Promise<void> {
  return enqueueSave(async () => {
    const store = await getStore();
    await store.set(KEY_BINDINGS_KEY, bindings);
    await emit(VIEWER_INPUT_CHANGED);
  });
}

export async function getWheelIntervalMs(): Promise<number> {
  const store = await getStore();
  return (
    parseWheelInterval(await store.get<unknown>(WHEEL_INTERVAL_KEY)) ?? DEFAULT_WHEEL_INTERVAL_MS
  );
}

export function saveWheelIntervalMs(ms: number): Promise<void> {
  return enqueueSave(async () => {
    const store = await getStore();
    await store.set(WHEEL_INTERVAL_KEY, ms);
    await emit(VIEWER_INPUT_CHANGED);
  });
}

export function onViewerInputChanged(listener: () => void): Promise<UnlistenFn> {
  return listen(VIEWER_INPUT_CHANGED, listener);
}
