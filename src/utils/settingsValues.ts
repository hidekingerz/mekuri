import { DEFAULT_WHEEL_INTERVAL_MS, MAX_WHEEL_INTERVAL_MS } from "./constants";
import type { ReadingDirection } from "./spreadLayout";

/**
 * settings.json から読んだ値の検証。別の版が保存した値や、手で書き換えた値が入っていても、
 * 使える形の値だけを通し、それ以外は null にする（呼び出し側が既定値に置き換える）。
 */

export type WindowSize = { width: number; height: number };

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** 幅と高さが正の数のときだけ、そのサイズ。 */
export function parseWindowSize(value: unknown): WindowSize | null {
  if (typeof value !== "object" || value === null) return null;
  const { width, height } = value as Record<string, unknown>;
  return isPositiveNumber(width) && isPositiveNumber(height) ? { width, height } : null;
}

/** 正の数のときだけ、その幅。 */
export function parseWidth(value: unknown): number | null {
  return isPositiveNumber(value) ? value : null;
}

export function isReadingDirection(value: unknown): value is ReadingDirection {
  return value === "rtl" || value === "ltr";
}

/** お気に入りの一覧。配列でなければ空、文字列でない要素は捨てる。 */
export function parseFavorites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item !== "");
}

/** オブジェクトなら、その項目を読む。前の版の保存形式（項目をまとめたオブジェクト）からの引き継ぎに使う。 */
export function fieldOf(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

/** 有限の数で 0〜MAX_WHEEL_INTERVAL_MS のときだけ、四捨五入したホイールの間隔 (ms)。 */
export function parseWheelInterval(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_WHEEL_INTERVAL_MS
    ? Math.round(value)
    : null;
}

/**
 * 保存されたホイールの間隔を読む。無ければ（undefined）既定で、修復には数えない。
 * 数でない・範囲外なら既定に戻し、修復したことにする。
 */
export function readWheelInterval(value: unknown): { ms: number; repaired: boolean } {
  const ms = parseWheelInterval(value);
  if (ms !== null) return { ms, repaired: false };
  return { ms: DEFAULT_WHEEL_INTERVAL_MS, repaired: value !== undefined };
}
