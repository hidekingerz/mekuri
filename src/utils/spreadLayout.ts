/**
 * PageGroup-based layout calculation for viewing modes.
 *
 * A PageGroup is a list of page indices shown together. Layout depends on view mode:
 * - "single": one page per group
 * - "spread": first page alone (cover), then pairs
 * - "triple": three pages per group, no cover
 * - "fit":   fitPageCount pages per group, no cover
 *
 * RTL/LTR reading direction is applied at render time.
 */

const VIEW_MODES = ["single", "spread", "triple", "fit"] as const;

export type ViewMode = (typeof VIEW_MODES)[number];

/** 保存された値などが、知っている表示モードかどうか。 */
export function isViewMode(value: unknown): value is ViewMode {
  return (VIEW_MODES as readonly unknown[]).includes(value);
}

export type ReadingDirection = "rtl" | "ltr";

/** Pages shown together, as page indices in reading order. RTL/LTR is applied at render time. */
export type PageGroup = number[];

const DEFAULT_FIT_PAGE_COUNT = 2;
const EMPTY_SET: ReadonlySet<number> = new Set();

/**
 * Build page groups for a view mode.
 * - "single": one page per group
 * - "spread": first page alone (cover), then pairs
 * - "triple": three pages per group, no cover
 * - "fit":   fitPageCount pages per group, no cover
 *
 * Pages listed in widePages (landscape scans that already contain a spread) are
 * always shown alone; grouping resumes after them.
 */
export function buildPageGroups(
  totalPages: number,
  mode: ViewMode = "spread",
  fitPageCount: number = DEFAULT_FIT_PAGE_COUNT,
  widePages: ReadonlySet<number> = EMPTY_SET,
): PageGroup[] {
  if (totalPages <= 0) return [];

  let groupSize: number;
  let coverAlone = false;
  switch (mode) {
    case "single":
      groupSize = 1;
      break;
    case "spread":
      groupSize = 2;
      coverAlone = true;
      break;
    case "triple":
      groupSize = 3;
      break;
    case "fit":
      groupSize = Number.isFinite(fitPageCount) ? Math.max(1, Math.floor(fitPageCount)) : 1;
      break;
    default:
      // 保存された設定が知らない値でも止まらないよう、見開きとして扱う
      groupSize = 2;
      coverAlone = true;
  }

  const groups: PageGroup[] = [];
  let i = 0;
  if (coverAlone) {
    groups.push([0]);
    i = 1;
  }
  while (i < totalPages) {
    if (widePages.has(i)) {
      groups.push([i]);
      i++;
      continue;
    }
    const group: PageGroup = [];
    for (let k = 0; k < groupSize && i < totalPages && !widePages.has(i); k++, i++) {
      group.push(i);
    }
    groups.push(group);
  }
  return groups;
}

/** Get the group index that contains a given page index (-1 if not found). */
export function groupIndexForPage(groups: PageGroup[], pageIndex: number): number {
  return groups.findIndex((g) => g.includes(pageIndex));
}

/** Get the current page index from a group (first page in reading order). */
export function currentPageFromGroup(group: PageGroup): number {
  return group[0] ?? 0;
}

/**
 * Number of pages that fit side-by-side when each page is rendered at full container height.
 * pageAspect is the page width/height ratio. Always at least 1.
 */
export function computeFitPageCount(
  containerWidth: number,
  containerHeight: number,
  pageAspect: number,
): number {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    !Number.isFinite(pageAspect)
  ) {
    return 1;
  }
  if (containerWidth <= 0 || containerHeight <= 0 || pageAspect <= 0) return 1;
  return Math.max(1, Math.floor(containerWidth / (containerHeight * pageAspect)));
}

/** 幅が高さより大きいページは、1 枚に見開きが入ったスキャンとみなす。 */
export function isWidePage(aspect: number): boolean {
  return Number.isFinite(aspect) && aspect > 1;
}

/**
 * 表示している組の位置を、ページ単位で示す（「2–3 / 10」、1 ページなら「1 / 10」）。
 * 本棚と続きの知らせもページ単位なので、見開きの番号ではなくページでそろえる
 */
export function pageRangeLabel(group: readonly number[], pageCount: number): string {
  if (group.length === 0) return `0 / ${pageCount}`;
  const first = Math.min(...group) + 1;
  const last = Math.max(...group) + 1;
  return first === last ? `${first} / ${pageCount}` : `${first}–${last} / ${pageCount}`;
}
