import { useEffect, useState } from "react";
import {
  getKeyBindings,
  getWheelIntervalMs,
  onViewerInputChanged,
} from "../api/viewerInputSettings";
import { DEFAULT_WHEEL_INTERVAL_MS } from "../utils/constants";
import { DEFAULT_KEY_BINDINGS, type KeyBindings } from "../utils/keyBindings";

type ViewerInputSettings = { keyBindings: KeyBindings; wheelIntervalMs: number };

const DEFAULTS: ViewerInputSettings = {
  keyBindings: DEFAULT_KEY_BINDINGS,
  wheelIntervalMs: DEFAULT_WHEEL_INTERVAL_MS,
};

/**
 * ビューワーのキー割り当てとホイールの間隔。読み込むまでは既定で、設定が変わったら読み直す。
 * 読み込めなかったときは、それまでの値のまま。
 */
export function useViewerInputSettings(): ViewerInputSettings {
  const [settings, setSettings] = useState<ViewerInputSettings>(DEFAULTS);

  useEffect(() => {
    let cancelled = false;
    // 読み込みの通し番号。続けて変わったとき、古い読み込みの結果で上書きしない
    let started = 0;
    const load = async () => {
      started += 1;
      const id = started;
      try {
        const [keyBindings, wheelIntervalMs] = await Promise.all([
          getKeyBindings(),
          getWheelIntervalMs(),
        ]);
        if (cancelled || id !== started) return;
        setSettings({ keyBindings, wheelIntervalMs });
      } catch (err) {
        console.error("Failed to load viewer input settings:", err);
      }
    };

    void load();
    const unlisten = onViewerInputChanged(() => void load());
    return () => {
      cancelled = true;
      void unlisten.then((fn) => fn());
    };
  }, []);

  return settings;
}
