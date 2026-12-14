import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collectBooks, existingDirs } from "../api/directory";
import { getFavorites } from "../api/favorites";
import { onFileChanged } from "../api/fileEvents";
import { getHiradaiSettings, setHiradaiCondition, setHiradaiTarget } from "../api/hiradai";
import { readAllLastOpened } from "../api/lastOpened";
import type { DirectoryEntry } from "../types";
import { DEFAULT_CONDITION, type HiradaiBook, type HiradaiCondition } from "../types/hiradai";
import {
  hiradaiTargets,
  matchBooks,
  pickRandom,
  resolveTarget,
  shelfCount,
} from "../utils/hiradai";

export type HiradaiState = {
  status: "idle" | "loading" | "ready" | "missing" | "error";
  error: string | null;
  targets: { path: string; label: string }[];
  target: string | null;
  condition: HiradaiCondition;
  matched: HiradaiBook[];
  picks: HiradaiBook[];
  /** 平台の 1 列の冊数（窓の幅から決める。集めている間の枠の数と、格子の列の数） */
  slots: number;
  reshuffle(): void;
  selectTarget(path: string): void;
  selectCondition(c: HiradaiCondition): void;
  refresh(): void;
};

/** pick は集め終えたら選び直す、prune は集め直した結果に無い本だけを平台から外す（選び直さない） */
type CollectMode = "pick" | "prune";

/**
 * 平台の中身。起動時・favoritesRefresh の変化・refresh で設定とお気に入りを読み直して集める。
 * width が 0 のあいだは選ばず、幅が分かってから選ぶ（後から幅が変わっても選び直さない）
 */
export function useHiradai(favoritesRefresh: number, width: number): HiradaiState {
  const [status, setStatus] = useState<HiradaiState["status"]>("idle");
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<HiradaiState["targets"]>([]);
  const [target, setTarget] = useState<string | null>(null);
  const [condition, setCondition] = useState<HiradaiCondition>(DEFAULT_CONDITION);
  const [matched, setMatched] = useState<HiradaiBook[]>([]);
  const [picks, setPicks] = useState<HiradaiBook[]>([]);

  // 古い応答を捨てるためのリクエスト連番
  const requestIdRef = useRef(0);
  const targetRef = useRef<string | null>(null);
  const conditionRef = useRef<HiradaiCondition>(DEFAULT_CONDITION);
  const widthRef = useRef(width);
  // 集めた本（入れ替えるときはたどり直さずにこれを使う）。集めている間は null
  const entriesRef = useRef<DirectoryEntry[] | null>(null);
  const matchedRef = useRef<HiradaiBook[]>([]);
  // 選ぶのを幅が分かるまで待っているか
  const pickPendingRef = useRef(false);
  // 最後に頼んだ選び直しが済んだか（済む前のファイルの変化では、外すのではなく選ぶ）
  const pickedRef = useRef(false);

  const pick = useCallback((books: HiradaiBook[]) => {
    if (widthRef.current <= 0) {
      pickPendingRef.current = true;
      return;
    }
    pickPendingRef.current = false;
    pickedRef.current = true;
    setPicks(pickRandom(books, shelfCount(widthRef.current)));
    setStatus("ready");
  }, []);

  const fail = useCallback((requestId: number, err: unknown) => {
    if (requestId !== requestIdRef.current) return;
    console.error("Failed to collect hiradai books:", err);
    setError(String(err));
    setStatus("error");
  }, []);

  const collect = useCallback(
    async (path: string, cond: HiradaiCondition, mode: CollectMode) => {
      const requestId = ++requestIdRef.current;
      if (mode === "pick") {
        pickedRef.current = false;
        entriesRef.current = null;
        setStatus("loading");
        setError(null);
      }
      try {
        const existing = await existingDirs([path]);
        if (requestId !== requestIdRef.current) return;
        if (existing.length === 0) {
          entriesRef.current = null;
          pickPendingRef.current = false;
          matchedRef.current = [];
          setMatched([]);
          setPicks([]);
          setStatus("missing");
          return;
        }
        const entries = await collectBooks(path);
        const lastOpened = await readAllLastOpened();
        if (requestId !== requestIdRef.current) return;
        const books = matchBooks(entries, lastOpened, cond, Date.now());
        entriesRef.current = entries;
        matchedRef.current = books;
        setMatched(books);
        setError(null);
        if (mode === "pick") {
          pick(books);
        } else {
          const paths = new Set(entries.map((e) => e.path));
          setPicks((prev) => prev.filter((book) => paths.has(book.path)));
          setStatus("ready");
        }
      } catch (err) {
        fail(requestId, err);
      }
    },
    [pick, fail],
  );

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    try {
      const [settings, favorites] = await Promise.all([getHiradaiSettings(), getFavorites()]);
      if (requestId !== requestIdRef.current) return;
      const nextTargets = hiradaiTargets(favorites, settings.folders);
      const nextTarget = resolveTarget(settings.target, nextTargets);
      targetRef.current = nextTarget;
      conditionRef.current = settings.condition;
      setTargets(nextTargets);
      setTarget(nextTarget);
      setCondition(settings.condition);
      if (nextTarget === null) {
        entriesRef.current = null;
        matchedRef.current = [];
        setMatched([]);
        setPicks([]);
        setStatus("idle");
        return;
      }
      await collect(nextTarget, settings.condition, "pick");
    } catch (err) {
      fail(requestId, err);
    }
  }, [collect, fail]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: favoritesRefresh is intentionally used to force re-fetch
  useEffect(() => {
    void load();
  }, [load, favoritesRefresh]);

  useEffect(() => {
    widthRef.current = width;
    if (width > 0 && pickPendingRef.current) pick(matchedRef.current);
  }, [width, pick]);

  useEffect(() => {
    const unlisten = onFileChanged(() => {
      const path = targetRef.current;
      if (path === null) return;
      void collect(path, conditionRef.current, pickedRef.current ? "prune" : "pick");
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [collect]);

  const reshuffle = useCallback(async () => {
    const entries = entriesRef.current;
    if (entries === null) return;
    const requestId = ++requestIdRef.current;
    try {
      const lastOpened = await readAllLastOpened();
      if (requestId !== requestIdRef.current) return;
      const books = matchBooks(entries, lastOpened, conditionRef.current, Date.now());
      matchedRef.current = books;
      setMatched(books);
      pick(books);
    } catch (err) {
      fail(requestId, err);
    }
  }, [pick, fail]);

  const selectTarget = useCallback(
    async (path: string) => {
      targetRef.current = path;
      setTarget(path);
      try {
        await setHiradaiTarget(path);
      } catch (err) {
        console.error("Failed to save hiradai target:", err);
      }
      if (targetRef.current === path) await collect(path, conditionRef.current, "pick");
    },
    [collect],
  );

  const selectCondition = useCallback(
    async (next: HiradaiCondition) => {
      conditionRef.current = next;
      setCondition(next);
      try {
        await setHiradaiCondition(next);
      } catch (err) {
        console.error("Failed to save hiradai condition:", err);
      }
      const path = targetRef.current;
      if (path !== null && conditionRef.current === next) await collect(path, next, "pick");
    },
    [collect],
  );

  const refresh = useCallback(() => void load(), [load]);

  return useMemo(
    () => ({
      status,
      error,
      targets,
      target,
      condition,
      matched,
      picks,
      slots: shelfCount(width),
      reshuffle: () => void reshuffle(),
      selectTarget: (path: string) => void selectTarget(path),
      selectCondition: (c: HiradaiCondition) => void selectCondition(c),
      refresh,
    }),
    [
      status,
      error,
      targets,
      target,
      condition,
      matched,
      picks,
      width,
      reshuffle,
      selectTarget,
      selectCondition,
      refresh,
    ],
  );
}
