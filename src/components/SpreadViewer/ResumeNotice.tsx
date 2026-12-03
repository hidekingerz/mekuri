import { useEffect, useState } from "react";

/** 表示してから消えるまでの時間 (ms) */
const HIDE_AFTER_MS = 5000;

type ResumeNoticeProps = {
  /** 開いたページ index（0 始まり） */
  page: number;
  onRestart: () => void;
};

/** 続きから開いたことを知らせ、最初から読み直せるようにする。少しすると消える */
export function ResumeNotice({ page, onRestart }: ResumeNoticeProps) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    // output は role="status" を持つ
    <output className="resume-notice">
      <span>{page + 1} ページから開きました</span>
      <button
        type="button"
        className="resume-notice__restart"
        onClick={() => {
          setVisible(false);
          onRestart();
        }}
      >
        最初から読む
      </button>
    </output>
  );
}
