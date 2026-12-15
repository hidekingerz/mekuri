import { useCallback, useEffect, useRef, useState } from "react";
import { readDirectoryFolders } from "../../api/directory";
import { addFavorite } from "../../api/favorites";
import { useContextMenu } from "../../hooks/useContextMenu";
import { useFolderDropTarget } from "../../hooks/useFolderDropTarget";
import type { DirectoryEntry, TreeNodeData } from "../../types";
import { errorToString } from "../../utils/errorToString";
import {
  findNode,
  getAncestorPaths,
  loadedPaths,
  mergeNodes,
  relativeParent,
  removeNode,
  replaceChildren,
  setNodeOpen,
} from "../../utils/folderTree";
import { moveListIndex } from "../../utils/listKeyboard";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "../ContextMenu/ContextMenu";
import { FolderIcon } from "../Icons/Icons";
import { TreeNode } from "./TreeNode";

type FolderTreeProps = {
  rootPath: string;
  selectedPath: string | null;
  onFolderSelect: (path: string) => void;
  onFavoriteAdded?: () => void;
  /** お気に入りの保存の失敗を知らせる（null は、前の失敗の表示を消す） */
  onFavoriteError?: (message: string | null) => void;
  searchFolders: DirectoryEntry[] | null;
  /** 検索の失敗。検索していないか、成功していれば null */
  searchError?: string | null;
  revealPath: string | null;
  onRevealComplete: () => void;
  onFileDrop: (srcPaths: string[], destDir: string) => void;
  /** フォルダをゴミ箱に移す。確認して移したときだけ true を返す */
  onTrashFolder: (path: string) => Promise<boolean>;
  /** 右クリックしたフォルダを平台の対象にする */
  onSetHiradaiTarget?: (path: string) => void;
  /** 右クリックしたフォルダを平台の候補から外す */
  onRemoveHiradaiTarget?: (path: string) => void;
  /** 平台の候補のフォルダ。ここにあるフォルダのメニューは「平台の対象から外す」にする */
  hiradaiFolders?: readonly string[];
  reloadTrigger?: number;
};

export function FolderTree({
  rootPath,
  selectedPath,
  onFolderSelect,
  onFavoriteAdded,
  onFavoriteError,
  searchFolders,
  searchError = null,
  revealPath,
  onRevealComplete,
  onFileDrop,
  onTrashFolder,
  onSetHiradaiTarget,
  onRemoveHiradaiTarget,
  hiradaiFolders = [],
  reloadTrigger,
}: FolderTreeProps) {
  const [nodes, setNodes] = useState<TreeNodeData[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 直下を読み込んでいるフォルダ（▶ の代わりに読み込み中を出す）
  const [loadingPaths, setLoadingPaths] = useState<ReadonlySet<string>>(new Set());
  // 最後に開けなかったフォルダと、その理由（ツリーの上に「再試行」と出す）
  const [openFailure, setOpenFailure] = useState<{ path: string; message: string } | null>(null);
  // ルートの読み込みをやり直すための番号（失敗したあとの「再読み込み」で進める）
  const [rootLoadId, setRootLoadId] = useState(0);
  // 展開を終えたあとに、見える位置までスクロールする項目
  const [scrollToPath, setScrollToPath] = useState<string | null>(null);
  const { contextMenu, openContextMenu, openContextMenuFromKey, closeContextMenu } =
    useContextMenu();
  // いまのツリー。読み込みを待ったあとの処理は、待つ前のツリーではなくこれを見る
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const lastReloadRef = useRef(reloadTrigger);

  // ルート直下を読み込む。お気に入りごとに別のインスタンスになる（呼び出し側が key を付ける）ので、
  // 別のお気に入りの読み込み結果がここへ届くことはない
  // biome-ignore lint/correctness/useExhaustiveDependencies: rootLoadId is intentionally used to retry
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    readDirectoryFolders(rootPath)
      .then((entries) => {
        if (cancelled) return;
        setNodes((prev) => mergeNodes(prev, entries));
        setLoaded(true);
      })
      .catch((err) => {
        if (!cancelled) setError(errorToString(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rootPath, rootLoadId]);

  // Reload ボタン: ルートと、直下を読み込み済みのフォルダをすべて取り直し、展開の状態を保ってマージする。
  // ルートをまだ読めていなければ（失敗したあとなど）、ルートの読み込みからやり直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTrigger is intentionally used to force re-fetch
  useEffect(() => {
    // 押されたときだけ動かす（お気に入りの切り替えで作り直された直後には動かさない）
    if (reloadTrigger === lastReloadRef.current) return;
    lastReloadRef.current = reloadTrigger;
    if (!loaded) {
      setRootLoadId((n) => n + 1);
      return;
    }
    let cancelled = false;
    const paths = loadedPaths(nodesRef.current);
    // 外で消されたフォルダは読めない。そのフォルダは、親を取り直した結果からも消える
    const readOrSkip = (path: string) => readDirectoryFolders(path).catch(() => null);
    Promise.all([readDirectoryFolders(rootPath), ...paths.map(readOrSkip)])
      .then(([rootEntries, ...children]) => {
        if (cancelled) return;
        setNodes((prev) =>
          // 親から順に反映する。親の結果から消えたフォルダへの反映は、何も変えない
          paths.reduce(
            (next, path, i) => {
              const fresh = children[i];
              return fresh ? replaceChildren(next, path, fresh) : next;
            },
            mergeNodes(prev, rootEntries),
          ),
        );
      })
      .catch((err) => {
        console.error("Failed to reload folder tree:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTrigger]);

  // path の直下を、まだ読んでいないか、前に読んだときに空だったなら読み込んで開く
  // （空だと覚えたあとで、外からサブフォルダが増えていることがある）。読み込みの結果は、待っているあいだに
  // ほかの操作で変わったかもしれない最新のツリーへ入れる。読めなければ false
  const openNode = useCallback(async (path: string): Promise<boolean> => {
    if (!findNode(nodesRef.current, path)?.children?.length) {
      setLoadingPaths((prev) => new Set(prev).add(path));
      try {
        const entries = await readDirectoryFolders(path);
        setNodes((prev) => replaceChildren(prev, path, entries));
        setOpenFailure((prev) => (prev?.path === path ? null : prev));
      } catch (err) {
        // 開いた表示にしない。理由を出し、「再試行」か次に開こうとしたときに読み直す
        console.error("Failed to load folder:", err);
        setOpenFailure({ path, message: errorToString(err) });
        return false;
      } finally {
        setLoadingPaths((prev) => {
          const next = new Set(prev);
          next.delete(path);
          return next;
        });
      }
    }
    // 読んでみたらサブフォルダが無かった（隠しフォルダだけなど）なら、開いた表示にしない
    setNodes((prev) =>
      findNode(prev, path)?.children?.length ? setNodeOpen(prev, path, true) : prev,
    );
    return true;
  }, []);

  // revealPath が設定されたら、そこまでのフォルダを上から順に開く
  useEffect(() => {
    if (!revealPath || !loaded) return;
    let cancelled = false;
    void (async () => {
      for (const path of getAncestorPaths(rootPath, revealPath)) {
        if (cancelled || !(await openNode(path))) break;
      }
      if (cancelled) return;
      setScrollToPath(revealPath);
      onRevealComplete();
    })();
    return () => {
      cancelled = true;
    };
  }, [revealPath, loaded, rootPath, onRevealComplete, openNode]);

  const toggleNode = useCallback(
    (path: string) => {
      const node = findNode(nodesRef.current, path);
      if (!node) return;
      if (node.isOpen) setNodes((prev) => setNodeOpen(prev, path, false));
      // サブフォルダの無いフォルダは、開いても中に出すものが無い
      else if (node.entry.has_subfolders) void openNode(path);
    },
    [openNode],
  );

  const treeRef = useRef<HTMLDivElement>(null);

  // メニューは消えるので、閉じる前に項目へフォーカスを戻しておく（そのままキー操作を続けられるように）
  const focusTreeItem = useCallback((path: string) => {
    treeRef.current
      ?.querySelector<HTMLElement>(`[role="treeitem"][data-path="${CSS.escape(path)}"]`)
      ?.focus();
  }, []);

  // 展開のあと、項目が画面の外にあれば見える位置まで寄せる
  // biome-ignore lint/correctness/useExhaustiveDependencies: nodes の更新で項目が描かれてから探す
  useEffect(() => {
    if (!scrollToPath) return;
    const item = treeRef.current?.querySelector<HTMLElement>(
      `[role="treeitem"][data-path="${CSS.escape(scrollToPath)}"]`,
    );
    if (!item) return;
    item.scrollIntoView({ block: "nearest" });
    setScrollToPath(null);
  }, [scrollToPath, nodes]);

  const handleAddFavorite = useCallback(async () => {
    if (!contextMenu) return;
    const path = contextMenu.path;
    focusTreeItem(path);
    closeContextMenu();
    onFavoriteError?.(null);
    try {
      await addFavorite(path);
      onFavoriteAdded?.();
    } catch (err) {
      onFavoriteError?.(errorToString(err));
    }
  }, [contextMenu, focusTreeItem, closeContextMenu, onFavoriteAdded, onFavoriteError]);

  const handleSetHiradaiTarget = useCallback(() => {
    if (!contextMenu) return;
    const path = contextMenu.path;
    focusTreeItem(path);
    closeContextMenu();
    onSetHiradaiTarget?.(path);
  }, [contextMenu, focusTreeItem, closeContextMenu, onSetHiradaiTarget]);

  const handleRemoveHiradaiTarget = useCallback(() => {
    if (!contextMenu) return;
    const path = contextMenu.path;
    focusTreeItem(path);
    closeContextMenu();
    onRemoveHiradaiTarget?.(path);
  }, [contextMenu, focusTreeItem, closeContextMenu, onRemoveHiradaiTarget]);

  const handleTrashFolder = useCallback(async () => {
    if (!contextMenu) return;
    const path = contextMenu.path;
    // 確認をキャンセルしたときに、この項目からキー操作を続けられるようにする
    focusTreeItem(path);
    closeContextMenu();
    if (await onTrashFolder(path)) {
      setNodes((prev) => removeNode(prev, path));
    }
  }, [contextMenu, focusTreeItem, closeContextMenu, onTrashFolder]);

  // 検索に一致したフォルダの行も、ファイルの落とし先にする
  const { dragOverPath, dropProps } = useFolderDropTarget(onFileDrop);

  // ↑↓ / Home / End で表示中の項目間を移動する（開閉と選択は各項目が処理する）
  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = moveListIndex(items.length, current, e.key);
    if (next === null) return;
    e.preventDefault();
    items[next]?.focus();
    items[next]?.scrollIntoView({ block: "nearest" });
  };

  // 検索中はフラットリストで表示
  if (searchFolders !== null) {
    const header = (
      <div className="folder-tree__search-header">
        一致したフォルダ{" "}
        <span className="folder-tree__search-count">{searchFolders.length} 件</span>
      </div>
    );
    if (searchFolders.length === 0) {
      return (
        <>
          {header}
          <div className="folder-tree-loading">
            {searchError ? "検索できませんでした" : "一致するフォルダがありません"}
          </div>
        </>
      );
    }
    return (
      <div
        className="folder-tree"
        role="tree"
        aria-label="検索に一致したフォルダ"
        onKeyDown={handleTreeKeyDown}
      >
        {header}
        {searchFolders.map((folder) => (
          <div
            key={folder.path}
            className={`tree-node tree-node--folder ${folder.path === selectedPath ? "tree-node--selected" : ""}${dragOverPath === folder.path ? " tree-node--drop-target" : ""}`}
            style={{ paddingLeft: "8px" }}
            onClick={() => onFolderSelect(folder.path)}
            {...dropProps(folder.path)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onFolderSelect(folder.path);
              }
            }}
            role="treeitem"
            aria-selected={folder.path === selectedPath}
            tabIndex={0}
          >
            <span className="tree-node__icon">
              <FolderIcon size={16} />
            </span>
            <span className="tree-node__name">
              {folder.name}
              {relativeParent(rootPath, folder.path) && (
                <span className="tree-node__location">{relativeParent(rootPath, folder.path)}</span>
              )}
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (loading && nodes.length === 0) {
    return <div className="folder-tree-loading">読み込み中...</div>;
  }

  if (error) {
    return (
      <div className="folder-tree-error">
        <p>フォルダを読み込めませんでした</p>
        <p className="folder-tree-error__detail">{error}</p>
        <button
          type="button"
          className="folder-tree-error__retry"
          onClick={() => setRootLoadId((n) => n + 1)}
        >
          再読み込み
        </button>
      </div>
    );
  }

  const failedNode = openFailure ? findNode(nodes, openFailure.path) : null;

  return (
    <>
      {/* ツリー（role="tree"）の中にはツリーの項目しか置けないので、開けなかった知らせはツリーの上に出す */}
      {openFailure && failedNode && (
        <div className="folder-tree-alert" role="alert">
          <span title={openFailure.message}>
            「{failedNode.entry.name}」を開けませんでした: {openFailure.message}
          </span>
          <button
            type="button"
            className="folder-tree-alert__btn"
            onClick={() => void openNode(openFailure.path)}
          >
            再試行
          </button>
          <button
            type="button"
            className="folder-tree-alert__close"
            aria-label="閉じる"
            onClick={() => setOpenFailure(null)}
          >
            ×
          </button>
        </div>
      )}
      <div
        className="folder-tree"
        role="tree"
        aria-label="フォルダツリー"
        ref={treeRef}
        onKeyDown={handleTreeKeyDown}
      >
        {nodes.map((node) => (
          <TreeNode
            key={node.entry.path}
            node={node}
            depth={0}
            selectedPath={selectedPath}
            loadingPaths={loadingPaths}
            onToggle={toggleNode}
            onSelect={onFolderSelect}
            onContextMenu={openContextMenu}
            onContextMenuKey={openContextMenuFromKey}
            onFileDrop={onFileDrop}
          />
        ))}
      </div>

      {/* メニューはツリー（role="tree"）の外に置く。中に置くと、ツリーの子として許されない要素になる */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          anchor={contextMenu.anchor}
          onClose={closeContextMenu}
        >
          <ContextMenuItem onSelect={handleAddFavorite}>お気に入りに追加</ContextMenuItem>
          {hiradaiFolders.includes(contextMenu.path)
            ? onRemoveHiradaiTarget && (
                <ContextMenuItem onSelect={handleRemoveHiradaiTarget}>
                  平台の対象から外す
                </ContextMenuItem>
              )
            : onSetHiradaiTarget && (
                <ContextMenuItem onSelect={handleSetHiradaiTarget}>
                  平台の対象にする
                </ContextMenuItem>
              )}
          <ContextMenuSeparator />
          <ContextMenuItem danger onSelect={handleTrashFolder}>
            ゴミ箱に移動
          </ContextMenuItem>
        </ContextMenu>
      )}
    </>
  );
}
