import { useCallback, useEffect, useRef, useState } from "react";
import { createThumb } from "../api/coverSource";

type ThumbBook = { path: string; size: number | null; modifiedMs: number | null };

/** 同時に作る縮小版の数 */
const CONCURRENCY = 2;

/**
 * 本の縮小版。observe した要素のうち画面に見えた本だけを列に入れ、同時に 2 冊まで作る。
 * 作れなかった本は "failed"。一度作った（作れなかった）本は、books が変わっても作り直さない
 */
export function useThumbnails(books: ThumbBook[]): {
  thumbs: ReadonlyMap<string, string | "failed">;
  observe: (el: HTMLElement | null, path: string) => void;
} {
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string | "failed">>(new Map());
  const booksRef = useRef(new Map<string, ThumbBook>());
  booksRef.current = new Map(books.map((book) => [book.path, book]));
  // 列に入れたか、作っている・作り終えた本（同じ本を 2 度作らない）
  const requestedRef = useRef(new Set<string>());
  const queueRef = useRef<string[]>([]);
  const activeRef = useRef(0);
  const mountedRef = useRef(true);
  const observerRef = useRef<IntersectionObserver | null>(null);
  // 観察している要素（パスごと）と、要素からパス
  const elementsRef = useRef(new Map<string, HTMLElement>());
  const pathsRef = useRef(new WeakMap<Element, string>());

  const pump = useCallback(() => {
    while (activeRef.current < CONCURRENCY && queueRef.current.length > 0) {
      const path = queueRef.current.shift() as string;
      const book = booksRef.current.get(path);
      if (!book) {
        // 今は出していない本。また見えたら列に入れ直す
        requestedRef.current.delete(path);
        continue;
      }
      activeRef.current++;
      createThumb({ path: book.path, size: book.size, modified_ms: book.modifiedMs })
        .then(
          (url): string | "failed" => url,
          (err): "failed" => {
            console.error("Failed to create thumbnail:", err);
            return "failed";
          },
        )
        .then((result) => {
          if (mountedRef.current) setThumbs((prev) => new Map(prev).set(path, result));
        })
        .finally(() => {
          activeRef.current--;
          pump();
        });
    }
  }, []);

  const getObserver = useCallback((): IntersectionObserver | null => {
    if (observerRef.current) return observerRef.current;
    if (typeof IntersectionObserver === "undefined") return null;
    observerRef.current = new IntersectionObserver((entries, observer) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const path = pathsRef.current.get(entry.target);
        if (path === undefined || requestedRef.current.has(path)) continue;
        requestedRef.current.add(path);
        queueRef.current.push(path);
      }
      pump();
    });
    return observerRef.current;
  }, [pump]);

  const observe = useCallback(
    (el: HTMLElement | null, path: string) => {
      const previous = elementsRef.current.get(path);
      if (previous && previous !== el) {
        observerRef.current?.unobserve(previous);
        elementsRef.current.delete(path);
      }
      if (!el || previous === el) return;
      elementsRef.current.set(path, el);
      pathsRef.current.set(el, path);
      if (!requestedRef.current.has(path)) getObserver()?.observe(el);
    },
    [getObserver],
  );

  useEffect(() => {
    mountedRef.current = true;
    // 付け直したとき（StrictMode の 2 度目など）は、観察していた要素を観察し直す
    const observer = getObserver();
    for (const [path, el] of elementsRef.current) {
      if (!requestedRef.current.has(path)) observer?.observe(el);
    }
    return () => {
      mountedRef.current = false;
      observerRef.current?.disconnect();
      observerRef.current = null;
    };
  }, [getObserver]);

  return { thumbs, observe };
}
