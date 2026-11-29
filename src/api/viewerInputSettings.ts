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

export async function getKeyBindings(): Promise<KeyBindings> {
  const store = await getStore();
  return parseKeyBindings(await store.get<unknown>(KEY_BINDINGS_KEY));
}

export async function saveKeyBindings(bindings: KeyBindings): Promise<void> {
  const store = await getStore();
  await store.set(KEY_BINDINGS_KEY, bindings);
  await emit(VIEWER_INPUT_CHANGED);
}

export async function getWheelIntervalMs(): Promise<number> {
  const store = await getStore();
  return (
    parseWheelInterval(await store.get<unknown>(WHEEL_INTERVAL_KEY)) ?? DEFAULT_WHEEL_INTERVAL_MS
  );
}

export async function saveWheelIntervalMs(ms: number): Promise<void> {
  const store = await getStore();
  await store.set(WHEEL_INTERVAL_KEY, ms);
  await emit(VIEWER_INPUT_CHANGED);
}

export function onViewerInputChanged(listener: () => void): Promise<UnlistenFn> {
  return listen(VIEWER_INPUT_CHANGED, listener);
}
