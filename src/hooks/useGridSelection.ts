import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useState,
} from "react";
import { isListKeySource, moveListIndex } from "../utils/listKeyboard";
import { useFileSelection } from "./useFileSelection";

// 格子の左右は、一覧の上下と同じく前後の本へ動かす
const GRID_KEYS: Record<string, string> = { ArrowLeft: "ArrowUp", ArrowRight: "ArrowDown" };

type GridSelectionOptions = {
  /** 選択のキー（格子の並び順） */
  order: string[];
  /** 本のボタン（data-path を持つ）を並べた要素。矢印で動いた先へフォーカスを移す */
  gridRef: RefObject<HTMLElement | null>;
  /** 開く本のキー（格子の並び順） */
  onOpen: (keys: string[]) => void;
  /** ボタンの data-path から選択のキーを求める。省くとパスをそのままキーにする */
  keyOfPath?: (path: string) => string | undefined;
};

/**
 * 表紙の格子（本棚・平台）の選び方とキー操作。
 * クリックで選ぶ、⌘ / Ctrl で足し引き、Shift で範囲、Enter で開く（何も選んでいなければフォーカスのある本）、
 * 矢印・Home・End で動く、⌘A ですべて選ぶ、Esc で選択を外す
 */
export function useGridSelection({
  order,
  gridRef,
  onOpen,
  keyOfPath = (path) => path,
}: GridSelectionOptions) {
  const { selected, toggle, selectRange, selectOnly, selectAll, clear, retain } =
    useFileSelection();
  // キーボード操作の現在位置（最後にクリックまたは矢印で選んだ本）
  const [cursor, setCursor] = useState<string | null>(null);

  // 格子から消えた本を選択から外す
  useEffect(() => {
    retain(order);
  }, [order, retain]);

  const focusBook = (index: number) => {
    const el = gridRef.current?.querySelectorAll<HTMLElement>("[data-path]")[index];
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  };

  // 格子の本を描き直さないよう、order が変わらなければ同じ関数を返す
  const handleClick = useCallback(
    (e: MouseEvent, key: string) => {
      setCursor(key);
      if (e.shiftKey) {
        e.preventDefault();
        selectRange(order, key);
      } else if (e.metaKey || e.ctrlKey) {
        e.preventDefault();
        toggle(key);
      } else {
        selectOnly(key);
      }
    },
    [order, selectRange, toggle, selectOnly],
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!(e.target instanceof Element) || !isListKeySource(e.target, e.currentTarget)) return;
    if (e.key === "Escape") {
      clear();
      return;
    }
    if (e.key.toLowerCase() === "a" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      selectAll(order);
      return;
    }
    // Enter は選択中の本を格子の並び順で開く。何も選んでいなければ、フォーカスのある本を開く
    if (e.key === "Enter") {
      e.preventDefault();
      if (selected.size > 0) {
        onOpen(order.filter((key) => selected.has(key)));
      } else {
        const path = e.target.closest<HTMLElement>("[data-path]")?.dataset.path;
        const key = path === undefined ? undefined : keyOfPath(path);
        if (key !== undefined && order.includes(key)) onOpen([key]);
      }
      return;
    }
    const nextIndex = moveListIndex(
      order.length,
      order.indexOf(cursor ?? ""),
      GRID_KEYS[e.key] ?? e.key,
    );
    if (nextIndex === null) return;
    e.preventDefault();
    const next = order[nextIndex];
    if (e.shiftKey) selectRange(order, next);
    else selectOnly(next);
    setCursor(next);
    focusBook(nextIndex);
  };

  return { selected, selectOnly, setCursor, handleClick, handleKeyDown };
}
