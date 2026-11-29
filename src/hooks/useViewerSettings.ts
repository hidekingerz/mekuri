import { useCallback, useEffect, useState } from "react";
import {
  getReadingDirection,
  getViewMode,
  saveReadingDirection,
  saveViewMode,
} from "../api/settings";
import type { ReadingDirection, ViewMode } from "../utils/spreadLayout";

const logSaveError = (err: unknown) => {
  console.error("Failed to save viewer settings:", err);
};

/**
 * ビューワーの表示モードと読み方向。マウント時に保存値を復元し、変更時に永続化する。
 * 保存値が無いか知らない値なら、既定（見開き、defaultReadingDirection）のまま。
 * @param defaultReadingDirection 保存値が無いときの読み方向
 */
export function useViewerSettings(defaultReadingDirection: ReadingDirection) {
  const [viewMode, setViewModeState] = useState<ViewMode>("spread");
  const [readingDirection, setReadingDirection] =
    useState<ReadingDirection>(defaultReadingDirection);

  useEffect(() => {
    Promise.all([getViewMode(), getReadingDirection()])
      .then(([savedMode, savedDirection]) => {
        if (savedMode) setViewModeState(savedMode);
        if (savedDirection) setReadingDirection(savedDirection);
      })
      .catch((err) => {
        console.error("Failed to load viewer settings:", err);
      });
  }, []);

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    saveViewMode(mode).catch(logSaveError);
  }, []);

  const toggleReadingDirection = useCallback(() => {
    setReadingDirection((prev) => {
      const next: ReadingDirection = prev === "rtl" ? "ltr" : "rtl";
      saveReadingDirection(next).catch(logSaveError);
      return next;
    });
  }, []);

  return { viewMode, readingDirection, setViewMode, toggleReadingDirection };
}
