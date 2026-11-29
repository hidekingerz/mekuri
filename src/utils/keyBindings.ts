import type { NavigationAction } from "./spreadNavigation";
import { isTrashShortcut } from "./trashShortcut";

export type ViewerAction =
  | "nextPage"
  | "pageLeft"
  | "pageRight"
  | "firstPage"
  | "lastPage"
  | "nextFile"
  | "prevFile";

// 画面の並びと、重複判定の優先順
export const VIEWER_ACTIONS: readonly ViewerAction[] = [
  "nextPage",
  "pageLeft",
  "pageRight",
  "firstPage",
  "lastPage",
  "nextFile",
  "prevFile",
];

// 設定画面に出す操作の名前
export const VIEWER_ACTION_LABELS: Record<ViewerAction, string> = {
  nextPage: "次のページ",
  pageLeft: "左のページへ",
  pageRight: "右のページへ",
  firstPage: "最初のページ",
  lastPage: "最後のページ",
  nextFile: "次のファイル",
  prevFile: "前のファイル",
};

export type KeyBinding = {
  key: string;
  meta: boolean;
  alt: boolean;
  ctrl: boolean;
  shift: boolean;
};

export type KeyBindings = Record<ViewerAction, KeyBinding[]>;

type KeyEventLike = {
  key: string;
  metaKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
};

const binding = (key: string, mods: Partial<Omit<KeyBinding, "key">> = {}): KeyBinding => ({
  key,
  meta: false,
  alt: false,
  ctrl: false,
  shift: false,
  ...mods,
});

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  nextPage: [binding(" ")],
  pageLeft: [binding("ArrowLeft")],
  pageRight: [binding("ArrowRight")],
  firstPage: [binding("Home")],
  lastPage: [binding("End")],
  nextFile: [binding("ArrowDown", { alt: true })],
  prevFile: [binding("ArrowUp", { alt: true })],
};

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta"]);

export function bindingFromEvent(e: KeyEventLike): KeyBinding | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  return {
    key: e.key.length === 1 ? e.key.toLowerCase() : e.key,
    meta: e.metaKey,
    alt: e.altKey,
    ctrl: e.ctrlKey,
    shift: e.shiftKey,
  };
}

// macOS の既定メニュー（Tauri 2.10 の Menu::default）と、アプリメニューの「設定…」が使うキー。修飾キーまで一致したものだけ
const RESERVED_MENU_SHORTCUTS: readonly KeyBinding[] = [
  binding("w", { meta: true }), // ウィンドウを閉じる
  binding("q", { meta: true }), // 終了
  binding(",", { meta: true }), // 設定…
  binding("h", { meta: true }), // 隠す
  binding("h", { meta: true, alt: true }), // ほかを隠す
  binding("m", { meta: true }), // 最小化
  binding("z", { meta: true }), // 取り消す
  binding("z", { meta: true, shift: true }), // やり直す
  binding("x", { meta: true }), // カット
  binding("c", { meta: true }), // コピー
  binding("v", { meta: true }), // ペースト
  binding("a", { meta: true }), // すべてを選択
  binding("f", { meta: true, ctrl: true }), // フルスクリーン
];

// 実際のキーを表さない値（デッドキー、IME の変換中、不明なキー）
const NON_KEY_VALUES = new Set(["Dead", "Unidentified", "Process"]);

// アプリや OS が使うので割り当てられないキー
export function isReservedBinding(b: KeyBinding): boolean {
  if (NON_KEY_VALUES.has(b.key)) return true;
  // ゴミ箱へ移すキーは、押されたときの判定と同じ関数で決める（修飾キーが増えても反応するため）
  if (isTrashShortcut({ key: b.key, metaKey: b.meta, ctrlKey: b.ctrl }, true)) return true;
  if (RESERVED_MENU_SHORTCUTS.some((r) => sameBinding(r, b))) return true;
  const noMods = !b.meta && !b.alt && !b.ctrl && !b.shift;
  if (noMods) return b.key === "Escape" || b.key === "Tab";
  return b.key === "Tab" && b.shift && !b.meta && !b.alt && !b.ctrl;
}

export function sameBinding(a: KeyBinding, b: KeyBinding): boolean {
  return (
    a.key === b.key &&
    a.meta === b.meta &&
    a.alt === b.alt &&
    a.ctrl === b.ctrl &&
    a.shift === b.shift
  );
}

export function actionUsing(b: KeyBinding, bindings: KeyBindings): ViewerAction | null {
  return VIEWER_ACTIONS.find((action) => bindings[action].some((x) => sameBinding(x, b))) ?? null;
}

// 並びは問わず、既定と同じキーだけが割り当てられているか
export function isDefaultFor(bindings: KeyBindings, action: ViewerAction): boolean {
  const current = bindings[action];
  const defaults = DEFAULT_KEY_BINDINGS[action];
  return (
    current.length === defaults.length &&
    defaults.every((d) => current.some((c) => sameBinding(c, d)))
  );
}

// その操作を既定に戻す。既定のキーをほかの操作が使っていれば、そちらから外す
export function resetToDefault(bindings: KeyBindings, action: ViewerAction): KeyBindings {
  const defaults = DEFAULT_KEY_BINDINGS[action];
  const result = {} as KeyBindings;
  for (const a of VIEWER_ACTIONS) {
    result[a] =
      a === action
        ? defaults.map((d) => ({ ...d }))
        : bindings[a].filter((b) => !defaults.some((d) => sameBinding(b, d)));
  }
  return result;
}

export function actionForEvent(e: KeyEventLike, bindings: KeyBindings): ViewerAction | null {
  const b = bindingFromEvent(e);
  return b ? actionUsing(b, bindings) : null;
}

function isBinding(value: unknown): value is KeyBinding {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.key === "string" &&
    v.key !== "" &&
    typeof v.meta === "boolean" &&
    typeof v.alt === "boolean" &&
    typeof v.ctrl === "boolean" &&
    typeof v.shift === "boolean"
  );
}

// 保存値を検証する。不正・予約済み・先の操作と重なる割り当ては捨てる
export function parseKeyBindings(value: unknown): KeyBindings {
  const raw = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const result = {} as KeyBindings;
  const taken: KeyBinding[] = [];
  for (const action of VIEWER_ACTIONS) {
    const stored = raw[action];
    const candidates = Array.isArray(stored) ? stored : DEFAULT_KEY_BINDINGS[action];
    result[action] = [];
    for (const c of candidates) {
      if (!isBinding(c)) continue;
      const key = c.key.length === 1 ? c.key.toLowerCase() : c.key;
      const b = binding(key, { meta: c.meta, alt: c.alt, ctrl: c.ctrl, shift: c.shift });
      if (isReservedBinding(b) || taken.some((t) => sameBinding(t, b))) continue;
      taken.push(b);
      result[action].push(b);
    }
  }
  return result;
}

const KEY_LABELS: Record<string, string> = {
  " ": "Space",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
};

// 例: ⌥↓ / Space / ⇧⌘K
export function formatBinding(b: KeyBinding): string {
  const mods = `${b.ctrl ? "⌃" : ""}${b.alt ? "⌥" : ""}${b.shift ? "⇧" : ""}${b.meta ? "⌘" : ""}`;
  const key = KEY_LABELS[b.key] ?? (b.key.length === 1 ? b.key.toUpperCase() : b.key);
  return mods + key;
}

export function pageMoveFor(
  action: "nextPage" | "pageLeft" | "pageRight" | "firstPage" | "lastPage",
  isRtl: boolean,
): NavigationAction {
  switch (action) {
    case "nextPage":
      return "next";
    case "firstPage":
      return "first";
    case "lastPage":
      return "last";
    case "pageLeft":
      return isRtl ? "next" : "prev";
    case "pageRight":
      return isRtl ? "prev" : "next";
  }
}
