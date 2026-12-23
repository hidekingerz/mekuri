import { invoke } from "@tauri-apps/api/core";
import type { DirectoryEntry } from "../types";
import { errorToString } from "../utils/errorToString";
import { type FileSort, sortEntries } from "../utils/fileSort";
import { getFileSort } from "./settings";

export async function readDirectory(path: string): Promise<DirectoryEntry[]> {
  return invoke<DirectoryEntry[]>("read_directory", { path });
}

export async function readDirectoryFolders(path: string): Promise<DirectoryEntry[]> {
  const entries = await readDirectory(path);
  return entries.filter((entry) => entry.is_dir);
}

const isListedFile = (entry: DirectoryEntry) => !entry.is_dir && (entry.is_archive || entry.is_pdf);

export async function readDirectoryFiles(path: string): Promise<DirectoryEntry[]> {
  const entries = await readDirectory(path);
  return entries.filter(isListedFile);
}

/** ファイル一覧に出すファイルと、直下にフォルダがあるか（ファイルが無いときの案内を変えるのに使う） */
export async function readDirectoryListing(
  path: string,
): Promise<{ files: DirectoryEntry[]; hasSubfolders: boolean }> {
  const entries = await readDirectory(path);
  return { files: entries.filter(isListedFile), hasSubfolders: entries.some((e) => e.is_dir) };
}

export async function searchDirectory(path: string, query: string): Promise<DirectoryEntry[]> {
  return invoke<DirectoryEntry[]>("search_directory", { path, query });
}

/** ファイルの大きさ（バイト）。開けない・読めないファイルは失敗する */
export async function fileLength(path: string): Promise<number> {
  return invoke<number>("file_len", { path });
}

/**
 * ファイルの offset から length バイトを、バイト列で返す（base64 の文字列を介さない）。
 * expectedLen を渡すと、ファイルの大きさがそれと違うときに失敗する（開いたあとでファイルが変わった）。
 */
export async function readFileRange(
  path: string,
  offset: number,
  length: number,
  expectedLen?: number,
): Promise<Uint8Array> {
  return new Uint8Array(
    await invoke<ArrayBuffer>("read_file_range", { path, offset, length, expectedLen }),
  );
}

export function getParentDirectory(filePath: string): string {
  // Handle both Unix and Windows paths
  const lastSlash = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  if (lastSlash === -1) return filePath;
  return filePath.substring(0, lastSlash);
}

export async function trashFile(path: string): Promise<void> {
  return invoke<void>("trash_file", { path });
}

export async function moveFile(src: string, destDir: string): Promise<string> {
  return invoke<string>("move_file", { src, destDir });
}

/** currentPath と同じフォルダのファイルを、メインウィンドウの一覧と同じ並び順で返す。 */
export async function getSiblingFiles(
  currentPath: string,
): Promise<{ entries: DirectoryEntry[]; sort: FileSort }> {
  const [files, sort] = await Promise.all([
    readDirectoryFiles(getParentDirectory(currentPath)),
    getFileSort(),
  ]);
  return { entries: sortEntries(files, sort.key, sort.direction), sort };
}

export async function trashFiles(paths: string[]): Promise<void> {
  return invoke<void>("trash_files", { paths });
}

export type MoveFilesResult = {
  moved: string[];
  /** 移す前と移したあとのパスの組（本棚の本の付け替えに使う） */
  pairs: { from: string; to: string }[];
  errors: string[];
};

/** 複数ファイルを順に移動する。1 件の失敗で止めず、成功分と失敗分を分けて返す。 */
export async function moveFiles(srcPaths: string[], destDir: string): Promise<MoveFilesResult> {
  const moved: string[] = [];
  const pairs: { from: string; to: string }[] = [];
  const errors: string[] = [];
  for (const src of srcPaths) {
    try {
      const to = await moveFile(src, destDir);
      moved.push(to);
      pairs.push({ from: src, to });
    } catch (err) {
      errors.push(errorToString(err));
    }
  }
  return { moved, pairs, errors };
}

/** フォルダを中身ごとゴミ箱へ移す。 */
export async function trashFolder(path: string): Promise<void> {
  return invoke<void>("trash_folder", { path });
}

/** フォルダ内の、ファイルリストに出るファイル（アーカイブと PDF）をサブフォルダまで数える。 */
export async function countFiles(path: string): Promise<number> {
  return invoke<number>("count_files", { path });
}

/** 渡したパスのうち、いまファイルとして存在するものだけを返す。 */
export async function existingFiles(paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  return invoke<string[]>("existing_files", { paths });
}

/** 渡したパスのうち、いまフォルダとして存在するものだけを返す。 */
export async function existingDirs(paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  return invoke<string[]>("existing_dirs", { paths });
}

/** path の下にある本（アーカイブと PDF）を、サブフォルダまでたどって集める。 */
export async function collectBooks(path: string): Promise<DirectoryEntry[]> {
  return invoke<DirectoryEntry[]>("collect_books", { path });
}
