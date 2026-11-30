import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import {
  actionUsing,
  bindingFromEvent,
  formatBinding,
  isDefaultFor,
  isReservedBinding,
  type KeyBinding,
  type KeyBindings,
  removedMessage,
  resetToDefault,
  sameBinding,
  VIEWER_ACTION_LABELS,
  type ViewerAction,
} from "../../utils/keyBindings";

type Props = {
  action: ViewerAction;
  /** すべての操作の割り当て（重なりの判定に使う） */
  bindings: KeyBindings;
  onChange: (next: KeyBinding[]) => void;
  /** 「既定」を押したとき。ほかの操作から外したキーも反映した、すべての操作の割り当て */
  onReset: (next: KeyBindings) => void;
};

// エラー（キーを受け付けなかった）と、知らせ（既定に戻してほかの操作から外した）は同じ欄に出す
type Message = { text: string; isError: boolean };

export function KeyBindingRow({ action, bindings, onChange, onReset }: Props) {
  const name = VIEWER_ACTION_LABELS[action];
  const current = bindings[action];
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const promptRef = useRef<HTMLOutputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const messageId = useId();
  const setError = (text: string) => setMessage({ text, isError: true });

  useEffect(() => {
    if (recording) promptRef.current?.focus();
  }, [recording]);

  const stop = (refocus: boolean) => {
    setRecording(false);
    setMessage(null);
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
              aria-describedby={message?.isError ? messageId : undefined}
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
                      setMessage(null);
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
            setMessage(null);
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
            const { bindings: next, removed } = resetToDefault(bindings, action);
            const text = removedMessage(removed);
            setMessage(text === null ? null : { text, isError: false });
            onReset(next);
            focusAdd();
          }}
        >
          既定
        </button>
      </div>
      <p
        id={messageId}
        className={`key-row__message${message?.isError ? " key-row__message--error" : ""}`}
        aria-live="polite"
      >
        {message?.text}
      </p>
    </li>
  );
}
