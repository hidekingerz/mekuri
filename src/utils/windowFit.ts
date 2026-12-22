import type { WindowSize } from "./settingsValues";

/**
 * 保存してあったウィンドウの大きさ size を、置ける範囲 room（画面の作業領域から、タイトルバーなどの
 * 枠を引いた大きさ）に収める。はみ出す辺だけを room まで縮め、ウィンドウの最小の大きさ min より
 * 小さくはしない。room が分からない（null）ときは、そのまま返す。shrunk は、どちらかの辺を縮めたか。
 */
export function fitWindowSize(
  size: WindowSize,
  room: WindowSize | null,
  min: WindowSize,
): { size: WindowSize; shrunk: boolean } {
  if (!room) return { size, shrunk: false };
  const within = (saved: number, limit: number, least: number) =>
    saved <= limit ? saved : Math.max(least, Math.floor(limit));
  const width = within(size.width, room.width, min.width);
  const height = within(size.height, room.height, min.height);
  return { size: { width, height }, shrunk: width < size.width || height < size.height };
}
