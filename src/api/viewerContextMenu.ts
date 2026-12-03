import { getCurrentWindow } from "@tauri-apps/api/window";
import type { SiblingNavigation } from "../types";
import type { ReadingDirection, ViewMode } from "../utils/spreadLayout";

export type ViewerMenuState = {
  viewMode: ViewMode;
  readingDirection: ReadingDirection;
  setViewMode: (mode: ViewMode) => void;
  toggleReadingDirection: () => void;
};

const VIEW_MODE_ITEMS: ReadonlyArray<readonly [ViewMode, string]> = [
  ["single", "単ページ表示"],
  ["spread", "見開き表示"],
  ["triple", "3ページ表示"],
  ["fit", "ウィンドウ追従表示"],
];

/** お気に入りの本の登録の状態と、登録・解除の切り替え */
export type ViewerMenuFavorite = { active: boolean; onToggle: () => void };

/**
 * ビューワーのネイティブコンテキストメニューを表示する
 * (表示モード・前後ファイル・読み方向・お気に入りの本・ゴミ箱・閉じる)。
 * favorite が null（登録を調べ終えていない）なら、お気に入りの本の項目は出さない。
 */
export async function showViewerContextMenu(
  state: ViewerMenuState | null,
  siblingNav: SiblingNavigation,
  onTrash: () => void,
  favorite: ViewerMenuFavorite | null,
): Promise<void> {
  const { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem } = await import(
    "@tauri-apps/api/menu"
  );

  const modeItems = await Promise.all(
    VIEW_MODE_ITEMS.map(([mode, text]) =>
      CheckMenuItem.new({
        text,
        checked: state?.viewMode === mode,
        // ページを表示していない画面（開けない・空・ネストの選択）では選べない
        enabled: state !== null,
        action: () => state?.setViewMode(mode),
      }),
    ),
  );

  const nextFileItem = await MenuItem.new({
    text: "次のファイル",
    enabled: siblingNav.hasNext,
    action: siblingNav.goNext,
  });
  const prevFileItem = await MenuItem.new({
    text: "前のファイル",
    enabled: siblingNav.hasPrev,
    action: siblingNav.goPrev,
  });

  const directionItem = await MenuItem.new({
    text: state?.readingDirection === "ltr" ? "右→左 (RTL) に切替" : "左→右 (LTR) に切替",
    enabled: state !== null,
    action: () => state?.toggleReadingDirection(),
  });

  const separator = () => PredefinedMenuItem.new({ item: "Separator" });

  const favoriteItems = favorite
    ? [
        await MenuItem.new({
          text: favorite.active
            ? "お気に入りの本から外す（読んだ位置も消えます）"
            : "お気に入りの本に登録",
          action: favorite.onToggle,
        }),
        await separator(),
      ]
    : [];

  const trashItem = await MenuItem.new({ text: "ゴミ箱に移動", action: onTrash });
  const closeItem = await MenuItem.new({
    text: "ウィンドウを閉じる",
    action: () => getCurrentWindow().close(),
  });

  const menu = await Menu.new({
    items: [
      ...modeItems,
      await separator(),
      nextFileItem,
      prevFileItem,
      await separator(),
      directionItem,
      await separator(),
      ...favoriteItems,
      trashItem,
      await separator(),
      closeItem,
    ],
  });
  await menu.popup();
}
