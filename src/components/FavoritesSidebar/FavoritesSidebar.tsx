import { useCallback, useEffect, useRef, useState } from "react";
import { getFavorites, removeFavorite } from "../../api/favorites";
import { readDroppedPaths } from "../../api/fileDrop";
import { useContextMenu } from "../../hooks/useContextMenu";
import { errorToString } from "../../utils/errorToString";
import { dragSource } from "../../utils/fileDrag";
import { fileNameFromPath } from "../../utils/windowLabel";
import { ContextMenu, ContextMenuItem } from "../ContextMenu/ContextMenu";
import { FolderIcon } from "../Icons/Icons";

type FavoritesSidebarProps = {
  selectedPath: string | null;
  onSelect: (path: string) => void;
  refreshTrigger?: number;
  onFileDrop?: (srcPaths: string[], destDir: string) => void;
  /** 空状態の「フォルダを追加」ボタンから呼ぶ */
  onAddFolder?: () => void;
  /** お気に入りを外したときに、外したパスを渡して呼ぶ */
  onFavoriteRemoved?: (path: string) => void;
  /** お気に入りの保存の失敗を知らせる（null は、前の失敗の表示を消す） */
  onFavoriteError?: (message: string | null) => void;
  /** お気に入りを読み込んだとき（件数）。何も選んでいない画面の案内を変えるのに使う */
  onFavoritesLoaded?: (count: number) => void;
  /** 右クリックしたお気に入りを平台の対象にする */
  onSetHiradaiTarget?: (path: string) => void;
  /** 右クリックしたお気に入りを平台の候補から外す */
  onRemoveHiradaiTarget?: (path: string) => void;
  /** 平台の候補のフォルダ。ここにあるお気に入りのメニューは「平台の対象から外す」にする */
  hiradaiFolders?: readonly string[];
};

export function FavoritesSidebar({
  selectedPath,
  onSelect,
  refreshTrigger,
  onFileDrop,
  onAddFolder,
  onFavoriteRemoved,
  onFavoriteError,
  onFavoritesLoaded,
  onSetHiradaiTarget,
  onRemoveHiradaiTarget,
  hiradaiFolders = [],
}: FavoritesSidebarProps) {
  const [favorites, setFavorites] = useState<string[]>([]);
  // 読み込めなかった理由。空（まだ登録していない）とは分けて知らせる
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);
  const { contextMenu, openContextMenu, openContextMenuFromKey, closeContextMenu } =
    useContextMenu();

  // 読み込みのたびに最新の呼び先へ知らせる（読み込みの関数を作り直さないよう ref に持つ）
  const onFavoritesLoadedRef = useRef(onFavoritesLoaded);
  onFavoritesLoadedRef.current = onFavoritesLoaded;

  const loadFavorites = useCallback(async () => {
    try {
      const loaded = await getFavorites();
      setFavorites(loaded);
      setLoadError(null);
      onFavoritesLoadedRef.current?.(loaded.length);
    } catch (err) {
      console.error("Failed to load favorites:", err);
      setLoadError(errorToString(err));
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshTrigger is intentionally used to force re-fetch
  useEffect(() => {
    loadFavorites();
  }, [loadFavorites, refreshTrigger]);

  const handleRemove = useCallback(async () => {
    if (!contextMenu) return;
    const path = contextMenu.path;
    closeContextMenu();
    onFavoriteError?.(null);
    try {
      await removeFavorite(path);
    } catch (err) {
      onFavoriteError?.(errorToString(err));
      return;
    }
    loadFavorites();
    onFavoriteRemoved?.(path);
  }, [contextMenu, closeContextMenu, loadFavorites, onFavoriteRemoved, onFavoriteError]);

  const handleHiradai = useCallback(
    (action?: (path: string) => void) => {
      if (!contextMenu) return;
      const path = contextMenu.path;
      closeContextMenu();
      action?.(path);
    },
    [contextMenu, closeContextMenu],
  );

  return (
    <nav className="favorites-sidebar" aria-label="お気に入り">
      <div className="favorites-sidebar__header">お気に入り</div>
      <div className="favorites-sidebar__list">
        {loadError !== null && favorites.length === 0 ? (
          <div className="favorites-sidebar__error" role="alert">
            <p>お気に入りを読み込めませんでした: {loadError}</p>
            <button type="button" className="toolbar__btn" onClick={() => void loadFavorites()}>
              再読み込み
            </button>
          </div>
        ) : favorites.length === 0 ? (
          <div className="favorites-sidebar__empty">
            <p>お気に入りはまだありません</p>
            <p className="favorites-sidebar__empty-hint">
              よく使うフォルダを登録すると、ここから開けます
            </p>
            {onAddFolder && (
              <button type="button" className="toolbar__btn" onClick={onAddFolder}>
                フォルダを追加
              </button>
            )}
          </div>
        ) : (
          favorites.map((path) => (
            <button
              key={path}
              type="button"
              className={`favorites-sidebar__item ${selectedPath === path ? "favorites-sidebar__item--selected" : ""}${dragOverPath === path ? " favorites-sidebar__item--drop-target" : ""}`}
              aria-current={selectedPath === path ? "true" : undefined}
              onClick={() => onSelect(path)}
              onContextMenu={(e) => openContextMenu(e, path)}
              onKeyDown={(e) => openContextMenuFromKey(e, path)}
              onDragOver={(e) => {
                if (onFileDrop && dragSource(e.dataTransfer.types)) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setDragOverPath(path);
                }
              }}
              onDragLeave={() => setDragOverPath(null)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOverPath(null);
                const srcPaths = await readDroppedPaths(e.dataTransfer);
                if (srcPaths.length > 0 && onFileDrop) {
                  onFileDrop(srcPaths, path);
                }
              }}
              title={path}
            >
              <FolderIcon size={14} />
              <span className="favorites-sidebar__name">{fileNameFromPath(path)}</span>
            </button>
          ))
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          anchor={contextMenu.anchor}
          onClose={closeContextMenu}
        >
          {hiradaiFolders.includes(contextMenu.path)
            ? onRemoveHiradaiTarget && (
                <ContextMenuItem onSelect={() => handleHiradai(onRemoveHiradaiTarget)}>
                  平台の対象から外す
                </ContextMenuItem>
              )
            : onSetHiradaiTarget && (
                <ContextMenuItem onSelect={() => handleHiradai(onSetHiradaiTarget)}>
                  平台の対象にする
                </ContextMenuItem>
              )}
          <ContextMenuItem onSelect={handleRemove}>お気に入りから削除</ContextMenuItem>
        </ContextMenu>
      )}
    </nav>
  );
}
