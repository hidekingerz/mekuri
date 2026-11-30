import { useId, useState } from "react";
import { MAX_WHEEL_INTERVAL_MS } from "../../utils/constants";

type Props = {
  /** 開いたときの値（読み込み後に描く） */
  initialMs: number;
  /** 0〜MAX_WHEEL_INTERVAL_MS の整数になったときだけ呼ぶ */
  onChange: (ms: number) => void;
};

// 全角の数字も受け付ける（NFKC で半角にそろえてから調べる）
function parseField(text: string): number | null {
  const normalized = text.normalize("NFKC").trim();
  if (!/^\d+$/.test(normalized)) return null;
  const ms = Number(normalized);
  return ms <= MAX_WHEEL_INTERVAL_MS ? ms : null;
}

export function WheelIntervalField({ initialMs, onChange }: Props) {
  const [text, setText] = useState(String(initialMs));
  const invalid = parseField(text) === null;
  const inputId = useId();
  const helpId = useId();
  const errorId = useId();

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
            const ms = parseField(e.target.value);
            if (ms !== null) onChange(ms);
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
