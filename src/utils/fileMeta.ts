import type { SortKey } from "./fileSort";

const UNITS = ["KB", "MB", "GB", "TB"];

/** ファイルの大きさ（1024 ごとに単位を上げる。10 未満は小数 1 桁、10 以上は整数） */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${UNITS[unit]}`;
}

/** 更新日時（その場所の日付で YYYY/MM/DD） */
export function formatModified(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

/**
 * 並べ替えに使っている値を、一覧の行に添える文字にする。名前の順のとき・値が分からないときは null
 * （並べ替えた結果が合っているかを、一覧の上で確かめられるように）
 */
export function sortValueLabel(
  entry: { modified_ms?: number | null; size?: number | null },
  key: SortKey,
): string | null {
  if (key === "modified")
    return entry.modified_ms == null ? null : formatModified(entry.modified_ms);
  if (key === "size") return entry.size == null ? null : formatFileSize(entry.size);
  return null;
}
