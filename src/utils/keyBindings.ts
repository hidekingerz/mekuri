import type { NavigationAction } from "./spreadNavigation";
import { isTrashShortcut } from "./trashShortcut";

export type ViewerAction =
  | "nextPage"
  | "prevPage"
  | "pageLeft"
  | "pageRight"
  | "firstPage"
  | "lastPage"
  | "nextFile"
  | "prevFile";

// 画面の並びと、重複判定の優先順
export const VIEWER_ACTIONS: readonly ViewerAction[] = [
  "nextPage",
  "prevPage",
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
  prevPage: "前のページ",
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
  prevPage: [binding(" ", { shift: true })],
  pageLeft: [binding("ArrowLeft")],
  pageRight: [binding("ArrowRight")],
  firstPage: [binding("Home")],
  lastPage: [binding("End")],
  nextFile: [binding("ArrowDown", { alt: true })],
  prevFile: [binding("ArrowUp", { alt: true })],
};

// 単独では割り当てない修飾キー・ロックキー
const MODIFIER_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "AltGraph",
  "CapsLock",
  "Fn",
  "FnLock",
  "NumLock",
  "ScrollLock",
  "Symbol",
  "SymbolLock",
  "Hyper",
  "Super",
]);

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
  if (NON_KEY_VALUES.has(b.key) || MODIFIER_KEYS.has(b.key)) return true;
  // ゴミ箱へ移すキーは、押されたときの判定と同じ関数で決める（修飾キーが増えても反応するため）
  if (isTrashShortcut({ key: b.key, metaKey: b.meta, ctrlKey: b.ctrl }, true)) return true;
  if (RESERVED_MENU_SHORTCUTS.some((r) => sameBinding(r, b))) return true;
  // Esc と Tab は、修飾キーがあってもなくても記録の取りやめとフォーカス移動に使う
  return b.key === "Escape" || b.key === "Tab";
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

export type RemovedBinding = { action: ViewerAction; binding: KeyBinding };

// その操作を既定に戻す。既定のキーをほかの操作が使っていれば、そちらから外し、外したものを返す
export function resetToDefault(
  bindings: KeyBindings,
  action: ViewerAction,
): { bindings: KeyBindings; removed: RemovedBinding[] } {
  const defaults = DEFAULT_KEY_BINDINGS[action];
  const result = {} as KeyBindings;
  const removed: RemovedBinding[] = [];
  for (const a of VIEWER_ACTIONS) {
    if (a === action) {
      result[a] = defaults.map((d) => ({ ...d }));
      continue;
    }
    result[a] = [];
    for (const b of bindings[a]) {
      if (defaults.some((d) => sameBinding(b, d))) removed.push({ action: a, binding: b });
      else result[a].push(b);
    }
  }
  return { bindings: result, removed };
}

// 例: 「⌥↓」を『次のファイル』から外しました
export function removedMessage(removed: readonly RemovedBinding[]): string | null {
  if (removed.length === 0) return null;
  return removed
    .map(
      (r) => `「${formatBinding(r.binding)}」を『${VIEWER_ACTION_LABELS[r.action]}』から外しました`,
    )
    .join("、");
}

export function actionForEvent(e: KeyEventLike, bindings: KeyBindings): ViewerAction | null {
  const b = bindingFromEvent(e);
  return b ? actionUsing(b, bindings) : null;
}

// KeyboardEvent.key の値（"ArrowDown"、"AudioVolumeMute" など）に十分な長さ。これより長いものは不正として捨てる
export const MAX_KEY_LENGTH = 32;

function isBinding(value: unknown): value is KeyBinding {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.key === "string" &&
    v.key !== "" &&
    v.key.length <= MAX_KEY_LENGTH &&
    typeof v.meta === "boolean" &&
    typeof v.alt === "boolean" &&
    typeof v.ctrl === "boolean" &&
    typeof v.shift === "boolean"
  );
}

export type KeyBindingsReadResult = {
  bindings: KeyBindings;
  /** 保存値の一部が使えず、捨てたり既定に戻したりしたか */
  repaired: boolean;
  /** そうした操作（VIEWER_ACTIONS の順） */
  repairedActions: ViewerAction[];
};

/**
 * 保存値を検証する。不正・予約済み・先の操作と重なる割り当ては捨てる。
 * 保存されていた要素がすべて捨てられた操作は既定に戻す（[] はキーなしのまま）。
 * 値が無い（undefined）操作は既定を使い、修復には数えない（新しい版で増えた操作など）。
 * その既定は、保存されていた割り当てのあとに取る（増えた操作の既定のキーを、利用者がすでにほかの操作に割り当てていれば、そちらを残す）。
 */
export function readKeyBindings(value: unknown): KeyBindingsReadResult {
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value);
  // 全体が壊れていれば、すべての操作を既定に戻したことになる
  const wholeBroken = value !== undefined && !isObject;
  const raw = isObject ? (value as Record<string, unknown>) : {};
  const bindings = {} as KeyBindings;
  const repairedActions: ViewerAction[] = [];
  const taken: KeyBinding[] = [];

  // 使える要素だけを、先の操作と重ならないように取る。捨てたものがあれば true
  const take = (candidates: readonly unknown[], into: KeyBinding[]): boolean => {
    let dropped = false;
    for (const c of candidates) {
      if (!isBinding(c)) {
        dropped = true;
        continue;
      }
      const key = c.key.length === 1 ? c.key.toLowerCase() : c.key;
      const b = binding(key, { meta: c.meta, alt: c.alt, ctrl: c.ctrl, shift: c.shift });
      if (isReservedBinding(b) || taken.some((t) => sameBinding(t, b))) {
        dropped = true;
        continue;
      }
      taken.push(b);
      into.push(b);
    }
    return dropped;
  };

  const withoutArray: ViewerAction[] = [];
  for (const action of VIEWER_ACTIONS) {
    const stored = raw[action];
    const result: KeyBinding[] = [];
    bindings[action] = result;
    if (!Array.isArray(stored)) {
      withoutArray.push(action);
      continue;
    }
    const dropped = take(stored, result);
    if (dropped) repairedActions.push(action);
    if (stored.length > 0 && result.length === 0) take(DEFAULT_KEY_BINDINGS[action], result);
  }
  for (const action of withoutArray) {
    if (wholeBroken || raw[action] !== undefined) repairedActions.push(action);
    take(DEFAULT_KEY_BINDINGS[action], bindings[action]);
  }
  repairedActions.sort((a, b) => VIEWER_ACTIONS.indexOf(a) - VIEWER_ACTIONS.indexOf(b));
  return { bindings, repaired: repairedActions.length > 0, repairedActions };
}

export function parseKeyBindings(value: unknown): KeyBindings {
  return readKeyBindings(value).bindings;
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
  action: "nextPage" | "prevPage" | "pageLeft" | "pageRight" | "firstPage" | "lastPage",
  isRtl: boolean,
): NavigationAction {
  switch (action) {
    case "nextPage":
      return "next";
    case "prevPage":
      return "prev";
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
