import { useCallback } from "react";
import { trashConfirmLines, trashConfirmTitle } from "../utils/trashConfirm";
import { useConfirmDialog } from "./useConfirmDialog";

/**
 * ファイルをゴミ箱に移す前の確認。`confirm(paths, extraLines)` は利用者が選ぶまで待つ。
 * extraLines はファイル名の後ろに足す本文（お気に入りの本の登録も外すことなど）。
 */
export function useTrashConfirm() {
  const { confirm: ask, dialog } = useConfirmDialog();

  const confirm = useCallback(
    (paths: string[], extraLines: string[] = []) =>
      ask({
        title: trashConfirmTitle(paths.length),
        lines: [...trashConfirmLines(paths), ...extraLines],
        confirmLabel: "ゴミ箱に移動",
        danger: true,
      }),
    [ask],
  );

  return { confirm, dialog };
}
