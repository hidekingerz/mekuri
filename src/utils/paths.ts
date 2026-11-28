/**
 * パスの文字列の扱い。Rust は OS の区切りのまま返すので、macOS / Linux の `/` 区切りのパスと、
 * Windows の `\` 区切りのパス（`C:\…`、`\\server\share\…`）のどちらでも同じ結果になるようにする。
 *
 * `/` で始まるパスでは、`\` は名前に使える普通の文字なので区切りとして扱わない。
 */

type Separators = { each: RegExp; trailing: RegExp; last: (path: string) => number };

const POSIX: Separators = {
  each: /\//,
  trailing: /\/+$/,
  last: (path) => path.lastIndexOf("/"),
};

const WINDOWS: Separators = {
  each: /[/\\]/,
  trailing: /[/\\]+$/,
  last: (path) => Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")),
};

function separatorsOf(path: string): Separators {
  return path.startsWith("/") ? POSIX : WINDOWS;
}

/** ドライブ名だけ（`D:`）。フォルダとして指すには区切りが要る。 */
const DRIVE = /^[A-Za-z]:$/;

/** path を入れているフォルダ。区切りが無い、または最上位なら null。 */
export function parentPath(path: string): string | null {
  const index = separatorsOf(path).last(path);
  if (index <= 0) return null;
  const parent = path.slice(0, index);
  if (!DRIVE.test(parent)) return parent;
  // ドライブの直下。`D:` ではなく `D:\` を返す（`D:\` 自身には親が無い）
  return index === path.length - 1 ? null : path.slice(0, index + 1);
}

/** パスの最後の名前。 */
export function baseName(path: string): string {
  return path.slice(separatorsOf(path).last(path) + 1);
}

/**
 * folder から path までの名前の並び（folder 自身なら空）。path が folder の中に無ければ null。
 * 名前の前半が同じだけのフォルダ（manga と manga2）は、中にあるとは見なさない。
 */
export function segmentsBelow(folder: string, path: string): string[] | null {
  const separators = separatorsOf(folder);
  const base = folder.replace(separators.trailing, "");
  if (!path.startsWith(base)) return null;
  const rest = path.slice(base.length);
  if (rest !== "" && !separators.each.test(rest[0])) return null;
  return rest.split(separators.each).filter(Boolean);
}

/** path が folder 自身か、その中にあるか。 */
export function isSameOrInside(folder: string, path: string): boolean {
  return segmentsBelow(folder, path) !== null;
}

/** path が folder の中にあるか（folder 自身は含まない）。 */
export function isInside(folder: string, path: string): boolean {
  return (segmentsBelow(folder, path)?.length ?? 0) > 0;
}

/** folder の下の name のパス。区切りは folder が使っているものに合わせる。 */
export function joinPath(folder: string, name: string): string {
  const separators = separatorsOf(folder);
  const backslash = separators === WINDOWS && folder.includes("\\") && !folder.includes("/");
  return `${folder.replace(separators.trailing, "")}${backslash ? "\\" : "/"}${name}`;
}
