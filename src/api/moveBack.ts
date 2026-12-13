import { errorToString } from "../utils/errorToString";
import { parentPath } from "../utils/paths";
import { moveFile } from "./directory";
import { relocateFavoriteBook } from "./favoriteBooks";

/**
 * 移したファイルを元のフォルダへ戻す（移動の「元に戻す」）。本棚の本は登録も元の場所へ付け替える。
 * 1 件の失敗で止めず、戻せなかった分のエラーを返す（戻す先に同じ名前のファイルができていた、など）
 */
export async function moveFilesBack(pairs: { from: string; to: string }[]): Promise<string[]> {
  const errors: string[] = [];
  for (const { from, to } of pairs) {
    const dir = parentPath(from);
    if (dir === null) {
      errors.push(`Invalid file path: ${from}`);
      continue;
    }
    try {
      await moveFile(to, dir);
    } catch (err) {
      errors.push(errorToString(err));
      continue;
    }
    try {
      await relocateFavoriteBook(to, from);
    } catch (err) {
      console.error("Failed to relocate a favorite book back:", err);
    }
  }
  return errors;
}
