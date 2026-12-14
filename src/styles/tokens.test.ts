import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 色の変数のコントラスト。見た目（紙と帯）の色を変えても、文字と印が読める差を保つ。
 * 比は WCAG の相対輝度で計算する（文字 4.5:1、印やフォーカスの輪 3:1）
 */

const readCss = (file: string) => readFileSync(join(__dirname, file), "utf8");

/** css の最初の `:root { … }` から、変数名 → 値 */
function rootVars(file: string): Map<string, string> {
  const root = /:root\s*\{([\s\S]*?)\n\}/.exec(readCss(file));
  if (!root) throw new Error(`no :root in ${file}`);
  const vars = new Map<string, string>();
  const body = root[1].replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars.set(m[1], m[2].trim());
  return vars;
}

function resolver(...files: string[]) {
  const vars = new Map(files.flatMap((f) => [...rootVars(f)]));
  const value = (name: string): string => {
    const v = vars.get(name);
    if (v === undefined) throw new Error(`missing ${name}`);
    const ref = /^var\((--[\w-]+)\)$/.exec(v);
    return ref ? value(ref[1]) : v;
  };
  return { value, raw: (name: string) => vars.get(name) };
}

type Rgb = [number, number, number];

function hex(color: string): Rgb {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (!m) throw new Error(`not a hex color: ${color}`);
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const ch = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(hex(a)), luminance(hex(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hue(color: string): number {
  const [r, g, b] = hex(color).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hueDistance(a: string, b: string): number {
  const d = Math.abs(hue(a) - hue(b));
  return Math.min(d, 360 - d);
}

/** :root の外にある #… の色（rgba() の影と幕は残してよい） */
function hexOutsideRoot(file: string): string[] {
  const css = readCss(file)
    .replace(/:root\s*\{[\s\S]*?\n\}/, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  return css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
}

const main = resolver("global.css");

const PAIRS: Array<[fg: string, bg: string, min: number]> = [
  ["--color-text", "--color-paper", 4.5],
  ["--color-text", "--color-sidebar", 4.5],
  ["--color-text-muted", "--color-paper", 4.5],
  ["--color-text-muted", "--color-sidebar", 4.5],
  ["--color-text-placeholder", "--color-bg-surface", 4.5],
  ["--color-text", "--color-bg-selected", 4.5],
  ["--color-text-muted", "--color-bg-selected", 4.5],
  ["--color-text-muted", "--color-bg-selected-hover", 4.5],
  ["--color-text-muted", "--color-bg-active", 4.5],
  ["--color-on-obi", "--color-obi-strong", 4.5],
  ["--color-error", "--color-paper", 4.5],
  ["--color-error", "--color-error-bg", 4.5],
  ["--color-focus", "--color-paper", 3],
  ["--color-focus", "--color-sidebar", 3],
  ["--color-ink", "--color-bg-selected", 3],
  ["--color-done", "--color-paper", 4.5],
  ["--color-favorite-book", "--color-paper", 3],
  ["--icon-folder-stroke", "--color-paper", 3],
  ["--color-on-primary", "--color-primary", 4.5],
  ["--color-on-primary", "--color-primary-hover", 4.5],
  ["--color-on-toast", "--color-toast", 4.5],
];

describe("color tokens of the main and settings windows", () => {
  it.each(PAIRS)("%s on %s has at least %s:1 contrast", (fg, bg, min) => {
    expect(contrast(main.value(fg), main.value(bg))).toBeGreaterThanOrEqual(min);
  });

  it("error is distinguishable from the obi", () => {
    expect(
      hueDistance(main.value("--color-error"), main.value("--color-obi")),
    ).toBeGreaterThanOrEqual(25);
  });

  it("shows a hovered row lighter than the selected row, and the selected row lighter when hovered", () => {
    const lum = (name: string) => luminance(hex(main.value(name)));
    expect(lum("--color-bg-hover")).toBeGreaterThan(lum("--color-bg-selected"));
    expect(lum("--color-bg-active")).toBeGreaterThan(lum("--color-bg-selected"));
    expect(lum("--color-bg-selected")).toBeGreaterThan(lum("--color-bg-selected-hover"));
  });

  it("keeps the selected row bar in ink", () => {
    expect(main.raw("--selected-row-bar")).toContain("var(--color-ink)");
  });

  it.each(["global.css", "settings.css"])("%s has no hex colors outside :root", (file) => {
    expect(hexOutsideRoot(file)).toEqual([]);
  });
});

const viewer = resolver("viewer.css");

const VIEWER_PAIRS: Array<[fg: string, bg: string, min: number]> = [
  ["--viewer-color-text", "--viewer-color-bg", 4.5],
  ["--viewer-color-text", "--viewer-color-bg-footer", 4.5],
  ["--viewer-color-text", "--viewer-color-bg-surface", 4.5],
  ["--viewer-color-text-muted", "--viewer-color-bg-footer", 4.5],
  ["--viewer-color-text-muted", "--viewer-color-bg-surface", 4.5],
  ["--viewer-color-text-disabled", "--viewer-color-bg-disabled", 3],
  ["--viewer-color-accent", "--viewer-color-bg-elevated", 3],
  ["--viewer-color-focus", "--viewer-color-bg-footer", 3],
  ["--viewer-color-focus", "--viewer-color-bg", 3],
  ["--viewer-color-error", "--viewer-color-error-bg", 4.5],
];

describe("color tokens of the viewer chrome", () => {
  it.each(VIEWER_PAIRS)("%s on %s has at least %s:1 contrast", (fg, bg, min) => {
    expect(contrast(viewer.value(fg), viewer.value(bg))).toBeGreaterThanOrEqual(min);
  });

  it("viewer.css has no hex colors outside :root", () => {
    expect(hexOutsideRoot("viewer.css")).toEqual([]);
  });

  it("viewer chrome uses the body and heading typefaces", () => {
    expect(viewer.value("--viewer-font-body")).toMatch(/^"Hiragino Sans"/);
    expect(viewer.value("--viewer-font-heading")).toMatch(/^"Hiragino Mincho ProN"/);
  });

  it("viewer error is distinguishable from the obi", () => {
    const obi = main.value("--color-obi");
    expect(hueDistance(viewer.value("--viewer-color-error-bg"), obi)).toBeGreaterThanOrEqual(25);
    expect(hueDistance(viewer.value("--viewer-color-error-border"), obi)).toBeGreaterThanOrEqual(
      25,
    );
  });
});
