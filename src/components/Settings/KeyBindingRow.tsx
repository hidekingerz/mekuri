import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import {
  actionUsing,
  bindingFromEvent,
  formatBinding,
  isDefaultFor,
  isReservedBinding,
  type KeyBinding,
  type KeyBindings,
  sameBinding,
  VIEWER_ACTION_LABELS,
  type ViewerAction,
} from "../../utils/keyBindings";

type Props = {
  action: ViewerAction;
  /** すべての操作の割り当て（重なりの判定に使う） */
  bindings: KeyBindings;
  onChange: (next: KeyBinding[]) => void;
  onReset: () => void;
};

export function KeyBindingRow({ action, bindings, onChange, onReset }: Props) {
  const name = VIEWER_ACTION_LABELS[action];
  const current = bindings[action];
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const promptRef = useRef<HTMLOutputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const errorId = useId();

  useEffect(() => {
    if (recording) promptRef.current?.focus();
  }, [recording]);

  const stop = (refocus: boolean) => {
    setRecording(false);
    setError(null);
    if (refocus) addRef.current?.focus();
  };

  // 押したボタンが消える・押せなくなるときは、その行の「追加」へフォーカスを移す
  const focusAdd = () => addRef.current?.focus();

  // 記録中は、案内の文にフォーカスを置いてキーを受ける（ほかの欄の入力は横取りしない）
  const handleKeyDown = (e: KeyboardEvent<HTMLOutputElement>) => {
    e.preventDefault();
    // Tab はブラウザのフォーカス移動に任せない（案内の文が消えると移動先が定まらない）
    if (e.key === "Escape" || e.key === "Tab") {
      stop(true);
      return;
    }
    const b = bindingFromEvent(e);
    if (!b) return;
    if (isReservedBinding(b)) {
      setError("このキーは使えません");
      return;
    }
    const user = actionUsing(b, bindings);
    if (user && user !== action) {
      setError(`『${VIEWER_ACTION_LABELS[user]}』で使っています`);
      return;
    }
    if (!current.some((c) => sameBinding(c, b))) onChange([...current, b]);
    stop(true);
  };

  return (
    <li className={`key-row${recording ? " key-row--recording" : ""}`}>
      <div className="key-row__line">
        <span className="key-row__name">{name}</span>
        <span className="key-row__keys">
          {recording ? (
            <output
              ref={promptRef}
              className="key-row__prompt"
              tabIndex={-1}
              aria-describedby={error ? errorId : undefined}
              onKeyDown={handleKeyDown}
              onBlur={() => stop(false)}
            >
              キーを押してください
              <span className="key-row__prompt-hint">（Esc で取りやめ）</span>
            </output>
          ) : current.length === 0 ? (
            <span className="key-row__none">なし</span>
          ) : (
            current.map((b) => {
              const label = formatBinding(b);
              return (
                <span key={label} className="keycap">
                  <kbd>{label}</kbd>
                  <button
                    type="button"
                    className="keycap__remove"
                    aria-label={`${label} の割り当てを外す`}
                    onClick={() => {
                      onChange(current.filter((c) => !sameBinding(c, b)));
                      focusAdd();
                    }}
                  >
                    ×
                  </button>
                </span>
              );
            })
          )}
        </span>
        <button
          ref={addRef}
          type="button"
          className="settings-btn key-row__add"
          aria-label={`${name}にキーを追加`}
          onClick={() => {
            setError(null);
            setRecording(true);
          }}
        >
          追加
        </button>
        <button
          type="button"
          className="settings-btn"
          aria-label={`${name}を既定に戻す`}
          disabled={isDefaultFor(bindings, action)}
          onClick={() => {
            onReset();
            focusAdd();
          }}
        >
          既定
        </button>
      </div>
      <p id={errorId} className="key-row__error" aria-live="polite">
        {error}
      </p>
    </li>
  );
}
