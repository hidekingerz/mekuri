import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useElementSize } from "../../hooks/useElementSize";
import { useViewerSettings } from "../../hooks/useViewerSettings";
import type { SiblingNavigation } from "../../types";
import { FILE_DRAG_MIME } from "../../utils/constants";
import { errorToString } from "../../utils/errorToString";
import { actionForEvent, type KeyBindings, pageMoveFor } from "../../utils/keyBindings";
import type { PageGroup, ReadingDirection, ViewMode } from "../../utils/spreadLayout";
import {
  buildPageGroups,
  computeFitPageCount,
  currentPageFromGroup,
  groupIndexForPage,
  isWidePage,
  pageRangeLabel,
} from "../../utils/spreadLayout";
import {
  groupIndexFromRatio,
  type NavigationAction,
  navigationForClick,
  navigationForWheel,
  progressRatio,
} from "../../utils/spreadNavigation";
import {
  ChevronDown,
  ChevronUp,
  FitWindowIcon,
  LtrIcon,
  MoveFolderIcon,
  RtlIcon,
  SinglePageIcon,
  SpreadViewIcon,
  StarIcon,
  TriplePageIcon,
} from "../Icons/Icons";
import { PageImage } from "./PageImage";

export type SpreadViewerHandle = {
  viewMode: ViewMode;
  readingDirection: ReadingDirection;
  currentPage: number;
  setViewMode: (mode: ViewMode) => void;
  toggleReadingDirection: () => void;
  /** そのページを含む組へ移る */
  goToPage: (page: number) => void;
};

type SpreadViewerProps = {
  pageCount: number;
  pageNames: string[];
  getPageDataUrl: (pageIndex: number) => Promise<string>;
  /** 表示する組が変わったとき。firstPage は組の中で最も前のページ index、label はページ単位の位置（「2–3 / 10」） */
  onSpreadChange?: (
    spreadIndex: number,
    totalSpreads: number,
    firstPage: number,
    label: string,
  ) => void;
  onBack?: () => void;
  defaultReadingDirection?: ReadingDirection;
  /** マウント時に開くページ index（移動後の位置復帰用） */
  initialPage?: number;
  /** ファイル移動パネル連携（指定時のみ移動ボタンとドラッグを有効化） */
  movePanel?: {
    open: boolean;
    onToggle: () => void;
    dragData: string;
  };
  /** 本棚の本の登録（指定時のみ ★ のボタンを表示） */
  favorite?: { active: boolean; onToggle: () => void };
  /** 同一フォルダ内の前後ファイルへの移動（指定時のみボタンを表示） */
  siblingNav?: SiblingNavigation;
  /** ページ送りのキー割り当て（ファイルの移動は useSiblingNavigation が受け持つ） */
  keyBindings: KeyBindings;
  /** ホイールでページを送る最短の間隔 (ms)。0 なら間引かない */
  wheelIntervalMs: number;
  ref?: Ref<SpreadViewerHandle>;
};

/** 本の端の案内を出しておく時間 (ms) */
const EDGE_NOTICE_MS = 5000;

/** 本の端の案内の文。target は前後のファイルの名前（無ければ null）。hasSiblings は前後のファイルへ移れる画面か */
function edgeMessage(edge: "end" | "start", target: string | null, hasSiblings: boolean): string {
  if (edge === "end") {
    if (target !== null) return `最後のページです。次: ${target}（もう一度送ると開きます）`;
    return hasSiblings ? "このフォルダの最後の本です" : "最後のページです";
  }
  if (target !== null) return `最初のページです。前: ${target}（もう一度送ると開きます）`;
  return hasSiblings ? "このフォルダの最初の本です" : "最初のページです";
}

/** Assumed page aspect (width/height) until a real page is measured. A4 portrait. */
const DEFAULT_PAGE_ASPECT = Math.SQRT1_2;

const VIEW_MODE_LABELS: Record<ViewMode, string> = {
  single: "単ページ表示",
  spread: "見開き表示",
  triple: "3ページ表示",
  fit: "ウィンドウ追従表示",
};

export function SpreadViewer({
  pageCount,
  pageNames,
  getPageDataUrl,
  onSpreadChange,
  onBack,
  defaultReadingDirection = "rtl",
  initialPage,
  movePanel,
  favorite,
  siblingNav,
  keyBindings,
  wheelIntervalMs,
  ref,
}: SpreadViewerProps) {
  const [currentPage, setCurrentPage] = useState(initialPage ?? 0);
  // 読み込んだ画像と、それがどの組のものか。組が変わった直後に前の組の画像を
  // 別のページへ当ててしまうと、その画像の大きさで横長と取り違える
  const [loaded, setLoaded] = useState<{ groupKey: string; srcs: string[] }>({
    groupKey: "",
    srcs: [],
  });
  const [loadError, setLoadError] = useState<string | null>(null);
  // 「再読み込み」で増やし、いまの組を読み直す合図にする
  const [loadAttempt, setLoadAttempt] = useState(0);
  const { viewMode, readingDirection, setViewMode, toggleReadingDirection } =
    useViewerSettings(defaultReadingDirection);
  const [pageAspect, setPageAspect] = useState<number | null>(null);
  // 横長（見開きスキャン）と判明したページ。常に単独で表示する
  const [widePages, setWidePages] = useState<ReadonlySet<number>>(() => new Set());
  // 同じ描画のあいだに 2 枚が続けて横長と分かっても取りこぼさないよう、最新の集合を ref にも持つ
  const widePagesRef = useRef<ReadonlySet<number>>(widePages);
  const pagesRef = useRef<HTMLDivElement>(null);
  const containerSize = useElementSize(pagesRef);

  const isRtl = readingDirection === "rtl";

  const fitPageCount =
    viewMode === "fit"
      ? computeFitPageCount(
          containerSize.width,
          containerSize.height,
          pageAspect ?? DEFAULT_PAGE_ASPECT,
        )
      : 2;

  const groups: PageGroup[] = useMemo(
    () => buildPageGroups(pageCount, viewMode, fitPageCount, widePages),
    [pageCount, viewMode, fitPageCount, widePages],
  );

  // Derive the group index from the canonical currentPage so that position is
  // preserved whenever the grouping changes (mode switch, fit resize).
  const groupIndex = Math.max(
    0,
    groupIndexForPage(groups, Math.min(currentPage, Math.max(0, pageCount - 1))),
  );
  const currentGroup: PageGroup = groups[groupIndex] ?? [];
  const groupKey = currentGroup.join(",");
  const firstPage = currentGroup[0] ?? 0;

  useImperativeHandle(ref, () => ({
    viewMode,
    readingDirection,
    currentPage: currentPageFromGroup(currentGroup),
    setViewMode,
    toggleReadingDirection,
    goToPage: (page: number) => {
      setCurrentPage(page);
      backAnchorRef.current = null;
    },
  }));

  // Notify parent of group change
  const positionLabel = pageRangeLabel(currentGroup, pageCount);
  useEffect(() => {
    onSpreadChange?.(groupIndex, groups.length, firstPage, positionLabel);
  }, [groupIndex, groups.length, firstPage, positionLabel, onSpreadChange]);

  // Load images for the current group
  // biome-ignore lint/correctness/useExhaustiveDependencies: loadAttempt の変化を合図に読み直す
  useEffect(() => {
    let cancelled = false;
    const pages = groupKey === "" ? [] : groupKey.split(",").map(Number);

    setLoadError(null);
    if (pages.length === 0) return;

    Promise.all(pages.map((p) => getPageDataUrl(p)))
      .then((srcs) => {
        if (!cancelled) setLoaded({ groupKey, srcs });
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorToString(err));
      });

    return () => {
      cancelled = true;
    };
  }, [getPageDataUrl, groupKey, loadAttempt]);

  // 「前へ」「最後へ」で着いた組の最後のページ（それ以外の移動では null）
  const backAnchorRef = useRef<number | null>(null);
  // 表示モードや並ぶ枚数が変わったら忘れる（切り替えたあとは、いまの位置をそのまま保つ）
  // biome-ignore lint/correctness/useExhaustiveDependencies: viewMode と fitPageCount の変化を合図にする
  useEffect(() => {
    backAnchorRef.current = null;
  }, [viewMode, fitPageCount]);

  const navigate = useCallback(
    (action: NavigationAction) => {
      const target =
        action === "next"
          ? groups[groupIndex + 1]
          : action === "prev"
            ? groups[groupIndex - 1]
            : action === "first"
              ? groups[0]
              : groups[groups.length - 1];
      if (!target) return false;
      setCurrentPage(target[0]);
      // 後ろから来たときは、移動先の組の最後のページを覚えておく。読み込んでから横長と分かって
      // 組み直しても、そのページを含む組を出せば、手前のページへ飛ばない
      backAnchorRef.current =
        action === "prev" || action === "last" ? target[target.length - 1] : null;
      return true;
    },
    [groups, groupIndex],
  );

  const goNext = useCallback(() => navigate("next"), [navigate]);
  const goPrev = useCallback(() => navigate("prev"), [navigate]);

  // 本の端（最後の組で次へ・最初の組で前へ）で送ったときの案内。もう一度送ると前後のファイルを開く
  const [edge, setEdgeState] = useState<"end" | "start" | null>(null);
  const edgeRef = useRef(edge);
  const setEdge = useCallback((next: "end" | "start" | null) => {
    edgeRef.current = next;
    setEdgeState(next);
  }, []);
  // 別の組へ移ったら案内を消す
  // biome-ignore lint/correctness/useExhaustiveDependencies: groupIndex の変化を合図にする
  useEffect(() => {
    setEdge(null);
  }, [groupIndex, setEdge]);
  // 少しすると消える（消えたあとに端で送っても、すぐには開かず、もう一度案内する）
  useEffect(() => {
    if (edge === null) return;
    const timer = setTimeout(() => setEdge(null), EDGE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [edge, setEdge]);

  const openAcrossEdge = useCallback(
    (kind: "end" | "start") => {
      if (!siblingNav) return;
      if (kind === "end" ? !siblingNav.hasNext : !siblingNav.hasPrev) return;
      setEdge(null);
      if (kind === "end") siblingNav.goNext();
      else siblingNav.goPrev();
    },
    [siblingNav, setEdge],
  );

  /**
   * ページを送る。端で送れなかったときは案内を出し、案内が出ているあいだにもう一度送ると前後のファイルを開く
   * （allowOpen が false のとき（ホイール）は案内だけ。トラックパッドの慣性で次の本へ飛ばないように）
   */
  const turnPage = useCallback(
    (action: NavigationAction, allowOpen: boolean) => {
      if (navigate(action)) return true;
      const kind = action === "next" ? "end" : action === "prev" ? "start" : null;
      if (kind === null) return false;
      if (allowOpen && edgeRef.current === kind) openAcrossEdge(kind);
      else setEdge(kind);
      return false;
    },
    [navigate, openAcrossEdge, setEdge],
  );

  // Keyboard navigation (direction-aware)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // 確認ダイアログが開いているあいだは、その中のキー操作に任せる
      if (document.querySelector("dialog[open]")) return;
      const action = actionForEvent(e, keyBindings);
      if (!action || action === "nextFile" || action === "prevFile") {
        // ページ送りに当たらない Space（修飾キーつきなど）で、フォーカスのあるボタンが押されてしまわないようにする
        if (e.key === " ") e.preventDefault();
        return;
      }
      e.preventDefault();
      turnPage(pageMoveFor(action, isRtl), true);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [turnPage, isRtl, keyBindings]);

  // Mouse wheel navigation
  // 最後にホイールでページを送った時刻。ページを送るたびに effect が作り直されるので ref に持つ
  const lastWheelTimeRef = useRef(0);
  useEffect(() => {
    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      if (document.querySelector("dialog[open]")) return;
      const action = navigationForWheel(e);
      if (!action) return;
      const now = Date.now();
      if (now - lastWheelTimeRef.current < wheelIntervalMs) return;
      // 端で送れなかったときは、次のホイールを待たせない
      if (turnPage(action, false)) lastWheelTimeRef.current = now;
    }

    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [turnPage, wheelIntervalMs]);

  const isFirst = groupIndex === 0;
  const isLast = groupIndex >= groups.length - 1;
  const progressPercent = groups.length > 1 ? (groupIndex / (groups.length - 1)) * 100 : 100;

  const handleProgressClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const ratio = progressRatio(e.clientX, e.currentTarget.getBoundingClientRect(), isRtl);
      const index = groupIndexFromRatio(ratio, groups.length);
      const group = groups[index];
      if (!group) return;
      setCurrentPage(group[0]);
      // 端をクリックして最後の組へ飛んだときは、End と同じく最後のページを覚える
      backAnchorRef.current = index === groups.length - 1 ? group[group.length - 1] : null;
    },
    [groups, isRtl],
  );

  // Page-turn by clicking the left/right half of the pages area
  const handlePagesClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const isLeftHalf = e.clientX < window.innerWidth / 2;
      turnPage(navigationForClick(isLeftHalf, isRtl), true);
    },
    [isRtl, turnPage],
  );

  // Measure the real page aspect for the fit mode and detect wide (landscape) pages
  const handleImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>, pageIndex: number) => {
      const img = e.currentTarget;
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
      const aspect = img.naturalWidth / img.naturalHeight;
      if (isWidePage(aspect)) {
        if (widePagesRef.current.has(pageIndex)) return;
        const wide = new Set(widePagesRef.current).add(pageIndex);
        widePagesRef.current = wide;
        setWidePages(wide);
        // 後ろから来て組み直しになるときは、覚えておいたページを含む組へ寄せる
        const anchor = backAnchorRef.current;
        if (anchor !== null) {
          const regrouped = buildPageGroups(pageCount, viewMode, fitPageCount, wide);
          const group = regrouped[groupIndexForPage(regrouped, anchor)];
          if (group) setCurrentPage(group[0]);
        }
        return;
      }
      // Latch the first measured portrait page aspect (spec: measure the first displayed page).
      // Updating on every load can oscillate fitPageCount on mixed-aspect archives.
      setPageAspect((prev) => prev ?? aspect);
    },
    [pageCount, viewMode, fitPageCount],
  );

  // いまの組のために読み込んだ画像だけを出す（読み込み中は空のまま）
  const srcs: (string | null)[] =
    loaded.groupKey === groupKey ? loaded.srcs : currentGroup.map(() => null);
  const loading = loaded.groupKey !== groupKey && loadError === null && currentGroup.length > 0;
  const displayPages = isRtl ? [...currentGroup].reverse() : currentGroup;
  const displaySrcs = isRtl ? [...srcs].reverse() : srcs;
  const isPair = displayPages.length === 2;

  const edgeTarget =
    edge === "end"
      ? (siblingNav?.nextName ?? null)
      : edge === "start"
        ? (siblingNav?.prevName ?? null)
        : null;

  return (
    <div className="spread-viewer">
      {edge && (
        // output は role="status" を持つ
        <output className="edge-notice">
          <span>{edgeMessage(edge, edgeTarget, siblingNav !== undefined)}</span>
          {edgeTarget !== null && (
            <button
              type="button"
              className="edge-notice__open"
              onClick={() => openAcrossEdge(edge)}
            >
              開く
            </button>
          )}
        </output>
      )}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: keyboard nav handled at window level */}
      <div
        className={`spread-viewer__pages${isPair ? " spread-viewer__pages--pair" : ""}`}
        ref={pagesRef}
        aria-busy={loading}
        onClick={handlePagesClick}
        draggable={movePanel?.open ?? false}
        onDragStart={(e) => {
          if (!movePanel?.open) {
            e.preventDefault();
            return;
          }
          e.dataTransfer.setData(FILE_DRAG_MIME, movePanel.dragData);
          e.dataTransfer.effectAllowed = "move";
        }}
      >
        {displayPages.map((pageIndex, i) => (
          <div className="spread-viewer__cell" key={pageIndex}>
            <PageImage
              src={displaySrcs[i] ?? null}
              alt={pageNames[pageIndex] ?? ""}
              onLoad={(e) => handleImageLoad(e, pageIndex)}
            />
          </div>
        ))}
        {/* 300ms たってから見えるようにする（CSS）。速く読み込めたときにちらつかないように */}
        {loading && <span className="spread-viewer__spinner" aria-hidden="true" />}
        {loadError && (
          <div className="spread-viewer__error" role="alert">
            <p>画像を読み込めませんでした: {loadError}</p>
            <button
              type="button"
              className="spread-viewer__retry"
              onClick={(e) => {
                // ページ領域のクリック（ページ送り）にしない
                e.stopPropagation();
                setLoadAttempt((n) => n + 1);
              }}
            >
              再読み込み
            </button>
          </div>
        )}
      </div>
      <div className="spread-viewer__footer">
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard page navigation is handled at window level */}
        <div
          className="spread-viewer__progress"
          onClick={handleProgressClick}
          role="progressbar"
          aria-label="読み進めた位置"
          aria-valuemin={1}
          aria-valuemax={pageCount}
          aria-valuenow={firstPage + 1}
          aria-valuetext={`${positionLabel} ページ`}
        >
          <div
            className="spread-viewer__progress-fill"
            style={
              isRtl
                ? { width: `${progressPercent}%`, right: 0, left: "auto" }
                : { width: `${progressPercent}%`, left: 0, right: "auto" }
            }
          />
          <div
            className="spread-viewer__progress-thumb"
            style={
              isRtl
                ? { right: `${progressPercent}%`, left: "auto", transform: "translate(50%, -50%)" }
                : { left: `${progressPercent}%`, right: "auto", transform: "translate(-50%, -50%)" }
            }
          />
        </div>
        <div className="spread-viewer__nav">
          <div className="spread-viewer__nav-side">
            {onBack && (
              <button
                type="button"
                className="spread-viewer__back"
                onClick={onBack}
                title="アーカイブ一覧に戻る"
                aria-label="アーカイブ一覧に戻る"
              >
                ≡
              </button>
            )}
          </div>
          <div className="spread-viewer__pager">
            <button
              type="button"
              disabled={isRtl ? isLast : isFirst}
              onClick={isRtl ? goNext : goPrev}
              aria-label={isRtl ? "次の見開き" : "前の見開き"}
            >
              ←
            </button>
            <span className="spread-viewer__info">{positionLabel}</span>
            <button
              type="button"
              disabled={isRtl ? isFirst : isLast}
              onClick={isRtl ? goPrev : goNext}
              aria-label={isRtl ? "前の見開き" : "次の見開き"}
            >
              →
            </button>
          </div>
          <div className="spread-viewer__toggles">
            {siblingNav && (
              <>
                <button
                  type="button"
                  className="spread-viewer__mode-toggle"
                  onClick={siblingNav.goPrev}
                  disabled={!siblingNav.hasPrev}
                  title="前のファイル (Alt+↑)"
                  aria-label="前のファイル"
                >
                  <ChevronUp size={16} />
                </button>
                <button
                  type="button"
                  className="spread-viewer__mode-toggle"
                  onClick={siblingNav.goNext}
                  disabled={!siblingNav.hasNext}
                  title="次のファイル (Alt+↓)"
                  aria-label="次のファイル"
                >
                  <ChevronDown size={16} />
                </button>
                <span className="spread-viewer__toggles-separator" />
              </>
            )}
            <button
              type="button"
              className={`spread-viewer__mode-toggle${viewMode === "single" ? " spread-viewer__mode-toggle--active" : ""}`}
              onClick={() => setViewMode("single")}
              title={VIEW_MODE_LABELS.single}
              aria-label={VIEW_MODE_LABELS.single}
              aria-pressed={viewMode === "single"}
            >
              <SinglePageIcon size={16} />
            </button>
            <button
              type="button"
              className={`spread-viewer__mode-toggle${viewMode === "spread" ? " spread-viewer__mode-toggle--active" : ""}`}
              onClick={() => setViewMode("spread")}
              title={VIEW_MODE_LABELS.spread}
              aria-label={VIEW_MODE_LABELS.spread}
              aria-pressed={viewMode === "spread"}
            >
              <SpreadViewIcon size={16} />
            </button>
            <button
              type="button"
              className={`spread-viewer__mode-toggle${viewMode === "triple" ? " spread-viewer__mode-toggle--active" : ""}`}
              onClick={() => setViewMode("triple")}
              title={VIEW_MODE_LABELS.triple}
              aria-label={VIEW_MODE_LABELS.triple}
              aria-pressed={viewMode === "triple"}
            >
              <TriplePageIcon size={16} />
            </button>
            <button
              type="button"
              className={`spread-viewer__mode-toggle${viewMode === "fit" ? " spread-viewer__mode-toggle--active" : ""}`}
              onClick={() => setViewMode("fit")}
              title={VIEW_MODE_LABELS.fit}
              aria-label={VIEW_MODE_LABELS.fit}
              aria-pressed={viewMode === "fit"}
            >
              <FitWindowIcon size={16} />
            </button>
            <span className="spread-viewer__toggles-separator" />
            <button
              type="button"
              className="spread-viewer__mode-toggle"
              onClick={toggleReadingDirection}
              title={isRtl ? "右→左 (RTL)" : "左→右 (LTR)"}
              aria-label={
                isRtl
                  ? "読み方向: 右から左。クリックで左から右に切替"
                  : "読み方向: 左から右。クリックで右から左に切替"
              }
            >
              {isRtl ? <RtlIcon size={16} /> : <LtrIcon size={16} />}
            </button>
            {movePanel && (
              <button
                type="button"
                className={`spread-viewer__mode-toggle${movePanel.open ? " spread-viewer__mode-toggle--active" : ""}`}
                onClick={movePanel.onToggle}
                title="ファイルを移動"
                aria-label="ファイルを移動"
                aria-pressed={movePanel.open}
              >
                <MoveFolderIcon size={16} />
              </button>
            )}
            {favorite && (
              <button
                type="button"
                className="spread-viewer__mode-toggle"
                onClick={favorite.onToggle}
                title={favorite.active ? "本棚から出す（読んだ位置も消えます）" : "本棚に入れる"}
                aria-label={
                  favorite.active ? "本棚から出す（読んだ位置も消えます）" : "本棚に入れる"
                }
              >
                <StarIcon size={16} filled={favorite.active} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
