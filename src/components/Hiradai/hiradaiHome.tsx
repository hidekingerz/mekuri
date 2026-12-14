import type { ReactNode } from "react";
import { Hiradai } from "./Hiradai";

type HiradaiProps = Parameters<typeof Hiradai>[0];

/**
 * ホーム（FileList の home）に渡す平台。全部見るあいだは、本棚・最近の代わりに出す。
 * top と replacement で同じ key にして、切り替えても作り直さない（押したボタンのフォーカスと、全部見るときの並び順を保つ）
 */
export function hiradaiHome(props: HiradaiProps): {
  top: ReactNode;
  replacement: ReactNode | null;
} {
  const hiradai = <Hiradai key="hiradai" {...props} />;
  return props.showingAll
    ? { top: null, replacement: hiradai }
    : { top: hiradai, replacement: null };
}
