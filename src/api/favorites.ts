import { parseFavorites } from "../utils/settingsValues";
import { getStore } from "./store";

const FAVORITES_KEY = "favorites";

export async function getFavorites(): Promise<string[]> {
  const store = await getStore({ [FAVORITES_KEY]: [] });
  return parseFavorites(await store.get<unknown>(FAVORITES_KEY));
}

export async function addFavorite(path: string): Promise<void> {
  const store = await getStore({ [FAVORITES_KEY]: [] });
  const favorites = parseFavorites(await store.get<unknown>(FAVORITES_KEY));
  if (!favorites.includes(path)) {
    favorites.push(path);
    await store.set(FAVORITES_KEY, favorites);
  }
}

export async function removeFavorite(path: string): Promise<void> {
  const store = await getStore({ [FAVORITES_KEY]: [] });
  const favorites = parseFavorites(await store.get<unknown>(FAVORITES_KEY));
  const index = favorites.indexOf(path);
  if (index !== -1) {
    favorites.splice(index, 1);
    await store.set(FAVORITES_KEY, favorites);
  }
}

/** 渡したお気に入りをまとめて外す。 */
export async function removeFavorites(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const store = await getStore({ [FAVORITES_KEY]: [] });
  const favorites = parseFavorites(await store.get<unknown>(FAVORITES_KEY));
  const removing = new Set(paths);
  await store.set(
    FAVORITES_KEY,
    favorites.filter((fav) => !removing.has(fav)),
  );
}
