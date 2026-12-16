import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from "react";
import type { HiradaiState } from "../../hooks/useHiradai";
import { useThumbnails } from "../../hooks/useThumbnails";
import type { HiradaiCondition } from "../../types/hiradai";
import { CONDITIONS, conditionLabel, emptyText, sortAll } from "../../utils/hiradai";
import { BookGrid } from "./BookGrid";

type HiradaiProps = {
  state: HiradaiState;
  onOpen: (paths: string[]) => void;
  /** 平台の本すべてを出しているか（「全部見る」で true、「戻る」で false） */
  showingAll: boolean;
  onShowAll: () => void;
  onBack: () => void;
};

type SortKey = "stale" | "name";

const SORT_LABELS: Record<SortKey, string> = {
  stale: "開いていない期間の長い順",
  name: "名前順",
};

/** 条件の select の value */
const conditionKey = (c: HiradaiCondition) =>
  c.kind === "unopened" ? c.kind : `stale-${c.months}`;

/**
 * ホームの一番上の平台。条件に合う本から選んだ数冊を出す。
 * 「全部見る」のあいだは、平台の代わりに条件に合う本すべてを出す
 */
export function Hiradai({ state, onOpen, showingAll, onShowAll, onBack }: HiradaiProps) {
  const headingId = useId();
  // 全部見るときの並び順（保存しない）
  const [sortKey, setSortKey] = useState<SortKey>("stale");
  // 「全部見る」「戻る」を押したら、切り替えたあとに出る方のボタンへフォーカスを移す（押したボタンは消える）
  const showAllRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const focusToggleRef = useRef(false);
  useEffect(() => {
    if (!focusToggleRef.current) return;
    focusToggleRef.current = false;
    (showingAll ? backRef : showAllRef).current?.focus();
  }, [showingAll]);
  const { status, error, targets, target, condition, matched, picks, slots } = state;

  const allBooks = useMemo(() => sortAll(matched, sortKey), [matched, sortKey]);
  const shown = showingAll ? allBooks : picks;
  const { thumbs, observe } = useThumbnails(shown);
  const hasBooks = status === "ready" && matched.length > 0;
  const targetLabel = targets.find((t) => t.path === target)?.label ?? target ?? "";

  const renderBody = () => {
    switch (status) {
      case "error":
        return (
          <div className="hiradai__message hiradai__message--error" role="alert">
            <span>{`本を探せませんでした: ${error}`}</span>
            <button type="button" className="hiradai__button" onClick={state.refresh}>
              再読み込み
            </button>
          </div>
        );
      case "none":
        return (
          <p className="hiradai__message">
            平台に並べるフォルダがありません。フォルダツリーかお気に入りを右クリックして「平台の対象にする」を選んでください
          </p>
        );
      case "missing":
        return (
          <p className="hiradai__message">
            {`「${targetLabel}」が見つかりません。ドライブを外しているかもしれません`}
          </p>
        );
      case "ready":
        if (matched.length === 0) return <p className="hiradai__message">{emptyText(condition)}</p>;
        return (
          <BookGrid
            books={shown}
            label={showingAll ? "平台の本すべて" : "平台"}
            thumbs={thumbs}
            observe={observe}
            onOpen={onOpen}
            columns={slots}
          />
        );
      default:
        // 集めている間は、表紙の場所に枠だけを出す
        return (
          <ul
            className="hiradai__grid"
            aria-label={showingAll ? "平台の本すべて" : "平台"}
            aria-busy="true"
            style={{ "--hiradai-columns": slots } as CSSProperties}
          >
            {Array.from({ length: slots }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: frames have no identity
              <li key={i} className="hiradai__item">
                <span className="hiradai__frame" />
              </li>
            ))}
          </ul>
        );
    }
  };

  return (
    <section className="hiradai" aria-labelledby={headingId}>
      <div className="hiradai__header">
        <h2 id={headingId} className="hiradai__heading">
          平台
        </h2>
        {status !== "none" && (
          <select
            className="hiradai__select"
            aria-label="平台の対象"
            value={target ?? ""}
            onChange={(e) => state.selectTarget(e.target.value)}
          >
            {targets.map((t) => (
              <option key={t.path} value={t.path}>
                {t.label}
              </option>
            ))}
          </select>
        )}
        <select
          className="hiradai__select"
          aria-label="探す条件"
          value={conditionKey(condition)}
          onChange={(e) => {
            const next = CONDITIONS.find((c) => conditionKey(c) === e.target.value);
            if (next) state.selectCondition(next);
          }}
        >
          {CONDITIONS.map((c) => (
            <option key={conditionKey(c)} value={conditionKey(c)}>
              {conditionLabel(c)}
            </option>
          ))}
        </select>
        <span className="hiradai__actions">
          {showingAll ? (
            <>
              <select
                className="hiradai__select"
                aria-label="並び順"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
              >
                {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                  <option key={key} value={key}>
                    {SORT_LABELS[key]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="hiradai__button"
                ref={backRef}
                onClick={() => {
                  focusToggleRef.current = true;
                  onBack();
                }}
              >
                戻る
              </button>
            </>
          ) : (
            hasBooks && (
              <>
                <button type="button" className="hiradai__button" onClick={state.reshuffle}>
                  入れ替える
                </button>
                <button
                  type="button"
                  className="hiradai__button"
                  ref={showAllRef}
                  onClick={() => {
                    focusToggleRef.current = true;
                    onShowAll();
                  }}
                >
                  {`全部見る（${matched.length} 冊）`}
                </button>
              </>
            )
          )}
        </span>
      </div>
      {renderBody()}
    </section>
  );
}
