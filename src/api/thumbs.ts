import { invoke } from "@tauri-apps/api/core";

/** パス・大きさ・更新日時から縮小版のキー（SHA-256 の小文字 16 進数 64 文字）を作る。 */
export async function thumbKey(
  path: string,
  size: number | null,
  modifiedMs: number | null,
): Promise<string> {
  const input = `${path}\0${size ?? ""}\0${modifiedMs ?? ""}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 縮小版の data URL を返す。保存されていなければ null。 */
export async function readThumb(key: string): Promise<string | null> {
  return invoke<string | null>("read_thumb", { key });
}

/** 縮小版の JPEG（base64）をキーに結びつけて保存する。 */
export async function saveThumb(key: string, jpegBase64: string): Promise<void> {
  return invoke<void>("save_thumb", { key, data: jpegBase64 });
}
