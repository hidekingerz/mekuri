import { useEffect, useId, useRef, useState } from "react";
import { MAX_WHEEL_INTERVAL_MS } from "../../utils/constants";

type Props = {
  /** 開いたときの値（読み込み後に描く） */
  initialMs: number;
  /** 欄を離れたとき・Enter のときに、書き換えた値が 0〜MAX_WHEEL_INTERVAL_MS の整数なら呼ぶ */
  onChange: (ms: number) => void;
};

// 全角の数字も受け付ける（NFKC で半角にそろえてから調べる）
function parseField(text: string): number | null {
  const normalized = text.normalize("NFKC").trim();
  if (!/^\d+$/.test(normalized)) return null;
  const ms = Number(normalized);
  return ms <= MAX_WHEEL_INTERVAL_MS ? ms : null;
}

/**
 * ホイールの間隔の欄。保存するのは欄を離れたときと Enter のときだけ（打っている途中の 1・12・120 を保存しない）。
 * 範囲の外なら保存せずに理由を出し、保存されている値は前のまま
 */
export function WheelIntervalField({ initialMs, onChange }: Props) {
  const [text, setText] = useState(String(initialMs));
  const [invalid, setInvalid] = useState(false);
  // 前に保存してから書き換えたか（書き換えていなければ、離れても保存し直さない）
  const dirtyRef = useRef(false);
  const inputId = useId();
  const helpId = useId();
  const errorId = useId();

  const commitRef = useRef(() => {});
  commitRef.current = () => {
    if (!dirtyRef.current) return;
    const ms = parseField(text);
    if (ms === null) {
      setInvalid(true);
      return;
    }
    dirtyRef.current = false;
    setInvalid(false);
    onChange(ms);
  };

  // 欄にいるままウィンドウを閉じたときも、書き換えた値を残す
  useEffect(() => {
    const commit = () => commitRef.current();
    window.addEventListener("pagehide", commit);
    return () => window.removeEventListener("pagehide", commit);
  }, []);

  return (
    <div className="interval-field">
      <div className="interval-field__line">
        <label htmlFor={inputId}>ページを送る間隔</label>
        <input
          id={inputId}
          className="interval-field__input"
          type="text"
          inputMode="numeric"
          value={text}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${errorId} ${helpId}` : helpId}
          onChange={(e) => {
            setText(e.target.value);
            dirtyRef.current = true;
            setInvalid(false);
          }}
          onBlur={() => commitRef.current()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitRef.current();
            }
          }}
        />
        <span className="interval-field__unit">ms</span>
      </div>
      <p id={errorId} className="interval-field__error" aria-live="polite">
        {invalid ? `0 から ${MAX_WHEEL_INTERVAL_MS} の整数で入れてください` : null}
      </p>
      <p id={helpId} className="settings__help">
        続けて回したとき、この時間は次のページへ送りません。0 にすると回した分だけ送ります。
      </p>
    </div>
  );
}
