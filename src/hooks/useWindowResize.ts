import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

const DEBOUNCE_MS = 500;

/**
 * ウィンドウのリサイズを、止まってから 500ms 後に onResize へ知らせる。大きさは論理ピクセル。
 * Tauri の onResized は物理ピクセル（Retina では倍率 2 の値）を渡すので、ウィンドウの倍率で割ってから渡す。
 * 復元（setSize の LogicalSize、ウィンドウを作るときの width/height）は論理ピクセルなので、単位をそろえる。
 * @param onResize - 論理ピクセルの { width, height } を受け取る
 * @param enabled - whether to listen (default: true)
 */
export function useWindowResize(
  onResize: (size: { width: number; height: number }) => Promise<void>,
  enabled = true,
) {
  useEffect(() => {
    if (!enabled) return;

    let timeoutId: ReturnType<typeof setTimeout>;
    const win = getCurrentWindow();

    const unlisten = win.onResized((event) => {
      clearTimeout(timeoutId);
      const physical = event.payload;
      timeoutId = setTimeout(async () => {
        try {
          const logical = physical.toLogical(await win.scaleFactor());
          await onResize({ width: Math.round(logical.width), height: Math.round(logical.height) });
        } catch (err) {
          console.error("Failed to save the window size:", err);
        }
      }, DEBOUNCE_MS);
    });

    return () => {
      clearTimeout(timeoutId);
      unlisten.then((fn) => fn());
    };
  }, [onResize, enabled]);
}
