import {
  DEFAULT_MAIN_HEIGHT,
  DEFAULT_MAIN_WIDTH,
  DEFAULT_TREE_COLUMN_WIDTH,
  DEFAULT_VIEWER_HEIGHT,
  DEFAULT_VIEWER_WIDTH,
} from "../utils/constants";
import { DEFAULT_FILE_SORT, type FileSort, isFileSort } from "../utils/fileSort";
import {
  fieldOf,
  isReadingDirection,
  parseWidth,
  parseWindowSize,
  type WindowSize,
} from "../utils/settingsValues";
import { isViewMode, type ReadingDirection, type ViewMode } from "../utils/spreadLayout";
import { getStore } from "./store";

/**
 * 設定は項目ごとに別のキーで保存する。1 つのオブジェクトにまとめて「読んで、1 項目だけ変えて、
 * 書き戻す」と、2 つの保存が重なったとき（同じウィンドウで続けて、または別のウィンドウから）に、
 * 先に書いたほうの項目が消える。キーを分ければ、書くのは自分の項目だけになる。
 *
 * ウィンドウのサイズは論理ピクセルで保存する（`mainWindowSize`、`viewerWindowSize`）。
 * 前の版はまとめたオブジェクト（`windowSettings`、`viewerSettings`）に物理ピクセルで保存していて、
 * 単位が分からないので、そのサイズは引き継がない（既定のサイズに戻る）。
 * カラム幅・表示モード・読み方向は単位が無いので、前の版の値を引き継ぐ。
 */
const KEYS = {
  mainWindowSize: "mainWindowSize",
  treeColumnWidth: "treeColumnWidth",
  viewerWindowSize: "viewerWindowSize",
  viewMode: "viewMode",
  readingDirection: "readingDirection",
  fileSort: "fileSort",
} as const;

/** 前の版がまとめて保存していたキー（読むだけ。書かない） */
const LEGACY_MAIN = "windowSettings";
const LEGACY_VIEWER = "viewerSettings";

export const DEFAULT_MAIN_WINDOW_SIZE: WindowSize = {
  width: DEFAULT_MAIN_WIDTH,
  height: DEFAULT_MAIN_HEIGHT,
};

export const DEFAULT_VIEWER_WINDOW_SIZE: WindowSize = {
  width: DEFAULT_VIEWER_WIDTH,
  height: DEFAULT_VIEWER_HEIGHT,
};

async function read(key: string): Promise<unknown> {
  const store = await getStore();
  return store.get<unknown>(key);
}

async function write(key: string, value: unknown): Promise<void> {
  const store = await getStore();
  await store.set(key, value);
}

/** メインウィンドウのサイズ（論理ピクセル）。 */
export async function getMainWindowSize(): Promise<WindowSize> {
  return parseWindowSize(await read(KEYS.mainWindowSize)) ?? DEFAULT_MAIN_WINDOW_SIZE;
}

export function saveMainWindowSize(size: WindowSize): Promise<void> {
  return write(KEYS.mainWindowSize, size);
}

/** ツリーのカラム幅。 */
export async function getTreeColumnWidth(): Promise<number> {
  const saved = parseWidth(await read(KEYS.treeColumnWidth));
  if (saved !== null) return saved;
  return (
    parseWidth(fieldOf(await read(LEGACY_MAIN), "treeColumnWidth")) ?? DEFAULT_TREE_COLUMN_WIDTH
  );
}

export function saveTreeColumnWidth(width: number): Promise<void> {
  return write(KEYS.treeColumnWidth, width);
}

/** ビューワーウィンドウのサイズ（論理ピクセル）。次に開くビューワーに使う。 */
export async function getViewerWindowSize(): Promise<WindowSize> {
  return parseWindowSize(await read(KEYS.viewerWindowSize)) ?? DEFAULT_VIEWER_WINDOW_SIZE;
}

export function saveViewerWindowSize(size: WindowSize): Promise<void> {
  return write(KEYS.viewerWindowSize, size);
}

/** 保存されている表示モード。無いか、知らない値なら null（呼び出し側の既定を使う）。 */
export async function getViewMode(): Promise<ViewMode | null> {
  const saved = await read(KEYS.viewMode);
  if (isViewMode(saved)) return saved;
  const legacy = fieldOf(await read(LEGACY_VIEWER), "viewMode");
  return isViewMode(legacy) ? legacy : null;
}

export function saveViewMode(mode: ViewMode): Promise<void> {
  return write(KEYS.viewMode, mode);
}

/** 保存されている読み方向。無いか、知らない値なら null（ファイル種別による既定を使う）。 */
export async function getReadingDirection(): Promise<ReadingDirection | null> {
  const saved = await read(KEYS.readingDirection);
  if (isReadingDirection(saved)) return saved;
  const legacy = fieldOf(await read(LEGACY_VIEWER), "readingDirection");
  return isReadingDirection(legacy) ? legacy : null;
}

export function saveReadingDirection(direction: ReadingDirection): Promise<void> {
  return write(KEYS.readingDirection, direction);
}

/** メインウィンドウのファイル一覧の並び順。ビューワーの前後のファイルの順にも使う。 */
export async function getFileSort(): Promise<FileSort> {
  const saved = await read(KEYS.fileSort);
  // 知らない値（別の版が保存したものなど）は使わず、名前の昇順にする
  return isFileSort(saved) ? saved : DEFAULT_FILE_SORT;
}

export function saveFileSort(sort: FileSort): Promise<void> {
  return write(KEYS.fileSort, sort);
}
