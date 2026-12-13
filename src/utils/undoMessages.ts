import { baseName } from "./paths";

/** 本棚から出したことの知らせ。1 冊なら書名、2 冊以上なら冊数 */
export function removedBooksMessage(titles: string[]): string {
  if (titles.length === 1) return `「${titles[0]}」を本棚から出しました`;
  return `${titles.length} 冊を本棚から出しました`;
}

/** ファイルを移したことの知らせ。1 件ならファイル名、2 件以上なら件数と、移した先のフォルダ名 */
export function movedFilesMessage(paths: string[], destDir: string): string {
  const dest = baseName(destDir);
  if (paths.length === 1) return `「${baseName(paths[0])}」を「${dest}」へ移しました`;
  return `${paths.length} 件を「${dest}」へ移しました`;
}
