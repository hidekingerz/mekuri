/** 平台に出す本の絞り込み条件。 */
export type HiradaiCondition = { kind: "unopened" } | { kind: "stale"; months: 1 | 3 | 6 | 12 };

export const DEFAULT_CONDITION: HiradaiCondition = { kind: "stale", months: 3 };

/** 平台に出す 1 冊。modifiedMs と size は取得できなければ null。 */
export type HiradaiBook = {
  path: string;
  name: string;
  size: number | null;
  modifiedMs: number | null;
  lastOpened: number | null;
};
