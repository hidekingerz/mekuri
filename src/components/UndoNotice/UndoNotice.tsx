import { useEffect, useState } from "react";

/** 表示してから、何もしなければ消えるまでの時間 (ms) */
export const UNDO_NOTICE_MS = 8000;

type UndoNoticeProps = {
  /** ウィンドウごとの見た目のクラス（`undo-notice` に足す） */
  className: string;
  /** したことの一文（「a1 を本棚から出しました」など） */
  message: string;
  onUndo: () => void;
  /** 閉じるボタン・時間切れで閉じる。元に戻さずに確定する */
  onClose: () => void;
};

/**
 * したことを知らせ、少しのあいだ元に戻せるようにする。ポインタが乗っているあいだと、中にフォーカスがあるあいだは消えない
 * （離れてから数え直す）
 */
export function UndoNotice({ className, message, onUndo, onClose }: UndoNoticeProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const holding = hovered || focused;

  useEffect(() => {
    if (holding) return;
    const timer = setTimeout(onClose, UNDO_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [holding, onClose]);

  return (
    // output は role="status" を持つ
    <output
      className={`undo-notice ${className}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span title={message}>{message}</span>
      <button type="button" className="undo-notice__undo" onClick={onUndo}>
        元に戻す
      </button>
      <button type="button" className="undo-notice__close" aria-label="閉じる" onClick={onClose}>
        ×
      </button>
    </output>
  );
}
