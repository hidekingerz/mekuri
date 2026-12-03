import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** このウィンドウが前面に来たとき（フォーカスを得たとき）に listener を呼ぶ。戻り値で購読を解除する。 */
export function onWindowFocused(listener: () => void): Promise<UnlistenFn> {
  return getCurrentWindow().onFocusChanged(({ payload: focused }) => {
    if (focused) listener();
  });
}
