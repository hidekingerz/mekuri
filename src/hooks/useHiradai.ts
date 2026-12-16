import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collectBooks, existingDirs } from "../api/directory";
import { getFavorites } from "../api/favorites";
import { onFileChanged } from "../api/fileEvents";
import {
  getHiradaiSettings,
  migrateHiradaiFolders,
  setHiradaiCondition,
  setHiradaiTarget,
} from "../api/hiradai";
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
  /** none は、平台の対象に指定したフォルダが 1 つもないこと */
  status: "idle" | "loading" | "ready" | "missing" | "error" | "none";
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

  // 古い応答を捨てるためのリクエスト連番（読み直し・選び直し・入れ替え）
  const requestIdRef = useRef(0);
  // 読み直し・選び直し・入れ替えのどれかが途中か
  const busyRef = useRef(false);
  // ファイルの変化による集め直しの連番。集め直しは、読み直し・選び直し・入れ替えを取り消さない
  const pruneIdRef = useRef(0);
  const pruningRef = useRef(false);
  // 途中の操作が済んでから、集め直すか
  const prunePendingRef = useRef(false);
  const targetRef = useRef<string | null>(null);
  const conditionRef = useRef<HiradaiCondition>(DEFAULT_CONDITION);
  const widthRef = useRef(width);
  // 集めた本（入れ替えるときはたどり直さずにこれを使う）。集めている間は null
  const entriesRef = useRef<DirectoryEntry[] | null>(null);
  const matchedRef = useRef<HiradaiBook[]>([]);
  // 選ぶのを幅が分かるまで待っているか
  const pickPendingRef = useRef(false);
  // いまの対象と条件で選んだか（選ぶ前の集め直しでは、外すのではなく選ぶ）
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

  const showError = useCallback((err: unknown) => {
    console.error("Failed to collect hiradai books:", err);
    setError(String(err));
    setStatus("error");
  }, []);

  const showMissing = useCallback(() => {
    entriesRef.current = null;
    pickPendingRef.current = false;
    // 対象が戻ってきたら（ドライブを付け直したなど）、次に集めたときに選び直す
    pickedRef.current = false;
    matchedRef.current = [];
    setMatched([]);
    setPicks([]);
    setStatus("missing");
  }, []);

  const applyEntries = useCallback(
    (entries: DirectoryEntry[], lastOpened: ReadonlyMap<string, number>) => {
      const books = matchBooks(entries, lastOpened, conditionRef.current, Date.now());
      entriesRef.current = entries;
      matchedRef.current = books;
      setMatched(books);
      setError(null);
      return books;
    },
    [],
  );

  /** ファイルの変化で集め直し、集め直した結果に無い本だけを平台から外す（選び直さない） */
  const prune = useCallback(async () => {
    const path = targetRef.current;
    if (path === null) return;
    const requestId = requestIdRef.current;
    const pruneId = ++pruneIdRef.current;
    pruningRef.current = true;
    // あとから読み直し・選び直し・入れ替えを始めたか、もっと新しい集め直しがあれば捨てる
    const current = () => requestId === requestIdRef.current && pruneId === pruneIdRef.current;
    try {
      const existing = await existingDirs([path]);
      if (!current()) return;
      if (existing.length === 0) {
        showMissing();
        return;
      }
      const entries = await collectBooks(path);
      const lastOpened = await readAllLastOpened();
      if (!current()) return;
      const books = applyEntries(entries, lastOpened);
      if (pickPendingRef.current) return;
      if (!pickedRef.current) {
        pick(books);
        return;
      }
      const paths = new Set(entries.map((e) => e.path));
      setPicks((prev) => prev.filter((book) => paths.has(book.path)));
      setStatus("ready");
    } catch (err) {
      if (current()) showError(err);
    } finally {
      if (pruneId === pruneIdRef.current) pruningRef.current = false;
    }
  }, [applyEntries, pick, showError, showMissing]);

  /** 読み直し・選び直し・入れ替えを始める。途中の集め直しは捨てて、済んでからやり直す */
  const begin = useCallback(() => {
    if (pruningRef.current) prunePendingRef.current = true;
    busyRef.current = true;
    return ++requestIdRef.current;
  }, []);

  const end = useCallback(
    (requestId: number) => {
      if (requestId !== requestIdRef.current) return;
      busyRef.current = false;
      if (prunePendingRef.current) {
        prunePendingRef.current = false;
        void prune();
      }
    },
    [prune],
  );

  /** 対象をたどり直して選び直す */
  const collect = useCallback(
    async (path: string) => {
      const requestId = begin();
      pickedRef.current = false;
      entriesRef.current = null;
      setStatus("loading");
      setError(null);
      try {
        const existing = await existingDirs([path]);
        if (requestId !== requestIdRef.current) return;
        if (existing.length === 0) {
          showMissing();
          return;
        }
        const entries = await collectBooks(path);
        const lastOpened = await readAllLastOpened();
        if (requestId !== requestIdRef.current) return;
        pick(applyEntries(entries, lastOpened));
      } catch (err) {
        if (requestId === requestIdRef.current) showError(err);
      } finally {
        end(requestId);
      }
    },
    [begin, end, pick, applyEntries, showError, showMissing],
  );

  const load = useCallback(async () => {
    const requestId = begin();
    try {
      const favorites = await getFavorites();
      // 候補が指定したフォルダだけになる前の対象を、設定を読む前に引き継ぐ
      await migrateHiradaiFolders(favorites);
      const settings = await getHiradaiSettings();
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
        setStatus("none");
        return;
      }
      await collect(nextTarget);
    } catch (err) {
      if (requestId === requestIdRef.current) showError(err);
    } finally {
      end(requestId);
    }
  }, [begin, end, collect, showError]);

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
      // 読み直し・選び直し・入れ替えの途中なら、済んでから集め直す（途中の操作を取り消さない）
      if (busyRef.current) prunePendingRef.current = true;
      else void prune();
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [prune]);

  const reshuffle = useCallback(async () => {
    const entries = entriesRef.current;
    if (entries === null) return;
    const requestId = begin();
    try {
      const lastOpened = await readAllLastOpened();
      if (requestId !== requestIdRef.current) return;
      pick(applyEntries(entries, lastOpened));
    } catch (err) {
      if (requestId === requestIdRef.current) showError(err);
    } finally {
      end(requestId);
    }
  }, [begin, end, pick, applyEntries, showError]);

  const selectTarget = useCallback(
    async (path: string) => {
      const requestId = begin();
      targetRef.current = path;
      setTarget(path);
      try {
        await setHiradaiTarget(path);
      } catch (err) {
        console.error("Failed to save hiradai target:", err);
      }
      if (requestId === requestIdRef.current) await collect(path);
      end(requestId);
    },
    [begin, end, collect],
  );

  const selectCondition = useCallback(
    async (next: HiradaiCondition) => {
      const requestId = begin();
      conditionRef.current = next;
      setCondition(next);
      try {
        await setHiradaiCondition(next);
      } catch (err) {
        console.error("Failed to save hiradai condition:", err);
      }
      const path = targetRef.current;
      if (path !== null && requestId === requestIdRef.current) await collect(path);
      end(requestId);
    },
    [begin, end, collect],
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
