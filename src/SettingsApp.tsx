import { useEffect, useRef, useState } from "react";
import {
  readKeyBindingsSetting,
  readWheelIntervalSetting,
  saveKeyBindings,
  saveWheelIntervalMs,
} from "./api/viewerInputSettings";
import { KeyBindingRow } from "./components/Settings/KeyBindingRow";
import { WheelIntervalField } from "./components/Settings/WheelIntervalField";
import { DEFAULT_WHEEL_INTERVAL_MS } from "./utils/constants";
import { errorToString } from "./utils/errorToString";
import {
  DEFAULT_KEY_BINDINGS,
  isDefaultFor,
  type KeyBindings,
  VIEWER_ACTION_LABELS,
  VIEWER_ACTIONS,
} from "./utils/keyBindings";

type Loaded = {
  bindings: KeyBindings;
  wheelIntervalMs: number;
  /** 保存値を修復した項目の名前。何か保存したら消す */
  repairedNames: string[];
};

function SettingsApp() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // 保存に失敗したときの知らせ。次に保存できたら消す
  const [saveError, setSaveError] = useState<string | null>(null);
  // 最後に保存できた（または読み込んだ）キーの割り当て。保存に失敗したら画面をこれに戻す
  const savedBindingsRef = useRef<KeyBindings | null>(null);
  // 間隔の欄を作り直す合図。保存に失敗したら、保存されている値で欄を作り直す
  const [wheelFieldKey, setWheelFieldKey] = useState(0);

  useEffect(() => {
    // 読めなかった項目は既定で開く（画面を使えないままにしない）
    // 読み込み自体の失敗は、修復とは別のこと（保存値は壊れていないかもしれない）なので知らせない
    Promise.all([
      readKeyBindingsSetting().catch((e) => {
        console.error("Failed to load key bindings:", e);
        return { bindings: structuredClone(DEFAULT_KEY_BINDINGS), repairedActions: [] };
      }),
      readWheelIntervalSetting().catch((e) => {
        console.error("Failed to load wheel interval:", e);
        return { ms: DEFAULT_WHEEL_INTERVAL_MS, repaired: false };
      }),
    ]).then(([keys, wheel]) => {
      savedBindingsRef.current = keys.bindings;
      setLoaded({
        bindings: keys.bindings,
        wheelIntervalMs: wheel.ms,
        repairedNames: [
          // 全部の操作なら名前を並べず、まとめて言う
          ...(keys.repairedActions.length === VIEWER_ACTIONS.length
            ? ["キーの割り当てすべて"]
            : keys.repairedActions.map((a) => VIEWER_ACTION_LABELS[a])),
          ...(wheel.repaired ? ["ホイールの間隔"] : []),
        ],
      });
    });
  }, []);

  if (!loaded) return null;
  const { bindings, repairedNames } = loaded;

  // 変更はその場で保存する（保存ボタンは置かない）。保存できなければ知らせて、画面を保存されている割り当てに戻す
  const update = (next: KeyBindings) => {
    setLoaded((prev) => prev && { ...prev, bindings: next, repairedNames: [] });
    saveKeyBindings(next)
      .then(() => {
        savedBindingsRef.current = next;
        setSaveError(null);
      })
      .catch((e) => {
        console.error("Failed to save key bindings:", e);
        setSaveError(`キーの割り当てを保存できませんでした: ${errorToString(e)}`);
        const saved = savedBindingsRef.current;
        if (saved) setLoaded((prev) => prev && { ...prev, bindings: saved });
      });
  };

  const allDefault = VIEWER_ACTIONS.every((a) => isDefaultFor(bindings, a));

  return (
    <main className="settings">
      <h1 className="visually-hidden">設定</h1>
      {saveError && (
        <div className="settings__error" role="alert">
          <span>{saveError}</span>
          <button
            type="button"
            className="settings__error-close"
            aria-label="閉じる"
            onClick={() => setSaveError(null)}
          >
            ×
          </button>
        </div>
      )}
      {repairedNames.length > 0 && (
        // output は role="status" を持つ
        <output className="settings__notice">
          {`保存されていた設定に読めない値があったため、その値を使わずに開きました（${repairedNames.join("、")}）。`}
        </output>
      )}
      <section className="settings__section" aria-labelledby="settings-keys">
        <h2 id="settings-keys" className="settings__heading">
          キーの割り当て
        </h2>
        <p className="settings__help">右綴じでは「左のページへ」が次のページです。</p>
        <ul ref={listRef} className="key-list">
          {VIEWER_ACTIONS.map((action) => (
            <KeyBindingRow
              key={action}
              action={action}
              bindings={bindings}
              onChange={(keys) => update({ ...bindings, [action]: keys })}
              onReset={update}
            />
          ))}
        </ul>
        <div className="settings__footer">
          <button
            type="button"
            className="settings-btn"
            disabled={allDefault}
            onClick={() => {
              update(structuredClone(DEFAULT_KEY_BINDINGS));
              // このボタンは押せなくなるので、先頭の行の「追加」へフォーカスを移す
              listRef.current?.querySelector<HTMLButtonElement>(".key-row__add")?.focus();
            }}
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
          key={wheelFieldKey}
          initialMs={loaded.wheelIntervalMs}
          onChange={(ms) => {
            setLoaded((prev) => prev && { ...prev, repairedNames: [] });
            saveWheelIntervalMs(ms)
              .then(() => {
                setLoaded((prev) => prev && { ...prev, wheelIntervalMs: ms });
                setSaveError(null);
              })
              .catch((e) => {
                console.error("Failed to save wheel interval:", e);
                setSaveError(`ホイールの間隔を保存できませんでした: ${errorToString(e)}`);
                setWheelFieldKey((k) => k + 1);
              });
          }}
        />
      </section>
    </main>
  );
}

export default SettingsApp;
