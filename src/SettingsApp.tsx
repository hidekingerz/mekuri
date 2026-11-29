import { useEffect, useState } from "react";
import {
  getKeyBindings,
  getWheelIntervalMs,
  saveKeyBindings,
  saveWheelIntervalMs,
} from "./api/viewerInputSettings";
import { KeyBindingRow } from "./components/Settings/KeyBindingRow";
import { WheelIntervalField } from "./components/Settings/WheelIntervalField";
import {
  DEFAULT_KEY_BINDINGS,
  isDefaultFor,
  type KeyBindings,
  resetToDefault,
  VIEWER_ACTIONS,
} from "./utils/keyBindings";

type Loaded = { bindings: KeyBindings; wheelIntervalMs: number };

function SettingsApp() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    Promise.all([getKeyBindings(), getWheelIntervalMs()])
      .then(([bindings, wheelIntervalMs]) => setLoaded({ bindings, wheelIntervalMs }))
      .catch((e) => console.error("Failed to load viewer input settings:", e));
  }, []);

  if (!loaded) return null;
  const { bindings } = loaded;

  // 変更はその場で保存する（保存ボタンは置かない）
  const update = (next: KeyBindings) => {
    setLoaded((prev) => prev && { ...prev, bindings: next });
    saveKeyBindings(next).catch((e) => console.error("Failed to save key bindings:", e));
  };

  const allDefault = VIEWER_ACTIONS.every((a) => isDefaultFor(bindings, a));

  return (
    <main className="settings">
      <h1 className="visually-hidden">設定</h1>
      <section className="settings__section" aria-labelledby="settings-keys">
        <h2 id="settings-keys" className="settings__heading">
          キーの割り当て
        </h2>
        <p className="settings__help">右綴じでは「左のページへ」が次のページです。</p>
        <ul className="key-list">
          {VIEWER_ACTIONS.map((action) => (
            <KeyBindingRow
              key={action}
              action={action}
              bindings={bindings}
              onChange={(keys) => update({ ...bindings, [action]: keys })}
              onReset={() => update(resetToDefault(bindings, action))}
            />
          ))}
        </ul>
        <div className="settings__footer">
          <button
            type="button"
            className="settings-btn"
            disabled={allDefault}
            onClick={() => update(structuredClone(DEFAULT_KEY_BINDINGS))}
          >
            すべて既定に戻す
          </button>
        </div>
      </section>
      <section className="settings__section" aria-labelledby="settings-wheel">
        <h2 id="settings-wheel" className="settings__heading">
          ホイール
        </h2>
        <WheelIntervalField
          initialMs={loaded.wheelIntervalMs}
          onChange={(ms) =>
            saveWheelIntervalMs(ms).catch((e) => console.error("Failed to save wheel interval:", e))
          }
        />
      </section>
    </main>
  );
}

export default SettingsApp;
