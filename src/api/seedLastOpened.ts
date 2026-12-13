import { listFavoriteBooks } from "./favoriteBooks";
import { setLastOpenedIfNewer } from "./lastOpened";
import { listReadingPositions } from "./readingPositions";
import { getStore } from "./store";

/**
 * 開いた日時を記録し始める前に読んだ本の記録を、読んだ位置から 1 回だけ補う。
 * 使うのは位置の `readAt`（最後にページを表示した時刻）で、開いた時刻の代わりにする。
 * `favoriteBooks` は `lastOpened` を import しているので、循環しないよう別のファイルに置く
 */
const SEEDED_KEY = "lastOpenedSeeded";

export async function seedLastOpened(): Promise<void> {
  const store = await getStore();
  if ((await store.get(SEEDED_KEY)) === true) return;
  for (const { book, progress } of await listFavoriteBooks()) {
    if (progress !== null) await setLastOpenedIfNewer(book.path, progress.readAt);
  }
  for (const { path, progress } of await listReadingPositions()) {
    await setLastOpenedIfNewer(path, progress.readAt);
  }
  // すべて終えてから印を付ける（途中で失敗したら、次の起動でやり直す）
  await store.set(SEEDED_KEY, true);
}
