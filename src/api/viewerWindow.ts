import { invoke } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { VIEWER_MIN_HEIGHT, VIEWER_MIN_WIDTH } from "../utils/constants";
import type { WindowSize } from "../utils/settingsValues";
import { cascadePositions, type ScreenArea } from "../utils/windowCascade";
import { fitWindowSize } from "../utils/windowFit";
import { appTitle, fileNameFromPath } from "../utils/windowLabel";
import { getViewerWindowSize } from "./settings";
import { currentWorkArea, roomIn } from "./windowRoom";

type WindowPosition = { x: number; y: number };

/**
 * アーカイブ/PDF のビューワーウィンドウを開く。そのファイルを表示中のウィンドウがあれば、それを前に出す。
 * 「表示中」は、開いたときのファイルではなく、いま表示しているファイルで決まる（ビューワーは同じ
 * ウィンドウのまま前後のファイルへ移れる）。判定とラベルの割り当ては Rust 側が行う。
 * position を渡すとその位置（論理ピクセル）に開く。placement は、まとめて開くときに 1 回だけ求めた大きさ。
 */
export async function openViewerWindow(
  archivePath: string,
  position?: WindowPosition,
  placement?: ViewerPlacement,
): Promise<void> {
  const label = await invoke<string | null>("claim_viewer_label", { path: archivePath });
  // 表示中のウィンドウがあり、それを前に出した
  if (label === null) return;

  const { size, shrunk } = placement ?? (await viewerPlacement());
  const webview = new WebviewWindow(label, {
    url: `viewer.html?archive=${encodeURIComponent(archivePath)}`,
    title: appTitle(fileNameFromPath(archivePath)),
    width: size.width,
    height: size.height,
    // 位置を決めていないときは、縮めただけでは右や下が画面の外に残ることがあるので、中央に置く
    ...(position ?? (shrunk ? { center: true } : {})),
    minWidth: VIEWER_MIN_WIDTH,
    minHeight: VIEWER_MIN_HEIGHT,
    visible: true,
    // Tauri のネイティブ drag-drop 横取りを無効化しないと、
    // webview 内の HTML5 D&D（ファイル移動）が発火しない
    dragDropEnabled: false,
  });
  webview.once("tauri://error", (e) => {
    console.error("Failed to create viewer window:", e);
  });
}

/**
 * 複数のファイルをまとめて開く。2 件以上のときは、重なって隠れないよう
 * ウィンドウを少しずつ右下へずらして並べる。
 */
export async function openViewerWindows(archivePaths: string[]): Promise<void> {
  const placement = await viewerPlacement();
  const positions =
    archivePaths.length > 1 && placement.area
      ? cascadePositions(archivePaths.length, placement.area, placement.size)
      : null;
  for (const [i, path] of archivePaths.entries()) {
    await openViewerWindow(path, positions?.[i], placement);
  }
}

type ViewerPlacement = { size: WindowSize; shrunk: boolean; area: ScreenArea | null };

/**
 * 次に開くビューワーの大きさと、いまの画面の作業領域。保存してあった大きさが作業領域に収まらなければ
 * （大きな外部ディスプレイで保存したあと、小さい画面で開いたとき）、収まる大きさに縮める。
 * 画面が分からなければ、保存してあった大きさのまま（area は null）。
 */
async function viewerPlacement(): Promise<ViewerPlacement> {
  const saved = await getViewerWindowSize();
  let area: ScreenArea | null = null;
  let room: WindowSize | null = null;
  try {
    area = await currentWorkArea();
    room = area ? await roomIn(area) : null;
  } catch (err) {
    console.error("Failed to read the current monitor:", err);
  }
  return {
    ...fitWindowSize(saved, room, { width: VIEWER_MIN_WIDTH, height: VIEWER_MIN_HEIGHT }),
    area,
  };
}

/** このビューワーウィンドウが、いま path を表示していることを知らせる（二重に開かないための控え）。 */
export function reportViewerShowing(path: string): Promise<void> {
  return invoke<void>("viewer_showing", { path });
}
