import { useCallback, useRef, useState } from "react";
import { errorToString } from "../utils/errorToString";

/** 元に戻せる操作の知らせ。id は知らせごとに変わる（新しい知らせで数え直すのに使う） */
export type UndoOffer = { id: number; message: string };

/**
 * 直前の操作を少しのあいだ元に戻せるようにする。新しい操作を知らせると、前の操作は元に戻せなくなる（確定する）。
 * 元に戻すのに失敗したら error に理由を入れる
 */
export function useUndo() {
  const [offer, setOffer] = useState<UndoOffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef<(() => Promise<void>) | null>(null);
  const idRef = useRef(0);

  const offerUndo = useCallback((message: string, run: () => Promise<void>) => {
    idRef.current += 1;
    runRef.current = run;
    setOffer({ id: idRef.current, message });
  }, []);

  const close = useCallback(() => {
    runRef.current = null;
    setOffer(null);
  }, []);

  const undo = useCallback(async () => {
    const run = runRef.current;
    runRef.current = null;
    setOffer(null);
    if (!run) return;
    setError(null);
    try {
      await run();
    } catch (err) {
      console.error("Failed to undo:", err);
      setError(errorToString(err));
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { offer, offerUndo, close, undo, error, clearError };
}
