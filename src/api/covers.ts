import { invoke } from "@tauri-apps/api/core";

/** 表紙の JPEG（base64）を、本の id に結びつけて保存する。 */
export async function saveCover(id: string, jpegBase64: string): Promise<void> {
  return invoke<void>("save_cover", { id, data: jpegBase64 });
}

/** 表紙の data URL を返す。保存されていなければ null。 */
export async function readCover(id: string): Promise<string | null> {
  return invoke<string | null>("read_cover", { id });
}

export async function deleteCover(id: string): Promise<void> {
  return invoke<void>("delete_cover", { id });
}
