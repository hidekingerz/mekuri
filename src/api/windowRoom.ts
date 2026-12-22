import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import type { WindowSize } from "../utils/settingsValues";
import type { ScreenArea } from "../utils/windowCascade";

/**
 * このウィンドウがある画面の作業領域（メニューバーや Dock を除いた範囲。論理ピクセル）。
 * 画面が分からなければ null。
 */
export async function currentWorkArea(): Promise<ScreenArea | null> {
  const monitor = await currentMonitor();
  if (!monitor) return null;
  const { position, size } = monitor.workArea;
  const scale = monitor.scaleFactor;
  return {
    x: position.x / scale,
    y: position.y / scale,
    width: size.width / scale,
    height: size.height / scale,
  };
}

/**
 * 作業領域 area に置けるウィンドウの中身の大きさ（論理ピクセル）。ウィンドウの width / height は中身の
 * 大きさなので、作業領域からタイトルバーなどの枠を引く。枠は、このウィンドウの外側と中身の差から求める
 * （同じアプリのウィンドウは枠が同じ）。
 */
export async function roomIn(area: ScreenArea): Promise<WindowSize> {
  const win = getCurrentWindow();
  const [outer, inner, scale] = await Promise.all([
    win.outerSize(),
    win.innerSize(),
    win.scaleFactor(),
  ]);
  return {
    width: area.width - (outer.width - inner.width) / scale,
    height: area.height - (outer.height - inner.height) / scale,
  };
}

/** このウィンドウがある画面に置けるウィンドウの中身の大きさ。分からなければ null（大きさを変えない）。 */
export async function windowRoom(): Promise<WindowSize | null> {
  try {
    const area = await currentWorkArea();
    return area ? await roomIn(area) : null;
  } catch (err) {
    console.error("Failed to read the work area of the monitor:", err);
    return null;
  }
}
