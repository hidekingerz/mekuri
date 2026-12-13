import { useState } from "react";
import { readDroppedPaths } from "../../api/fileDrop";
import type { TreeNodeData } from "../../types";
import { dragSource } from "../../utils/fileDrag";
import { ChevronDown, ChevronRight, FolderIcon, FolderOpenIcon } from "../Icons/Icons";

type TreeNodeProps = {
  node: TreeNodeData;
  depth: number;
  selectedPath: string | null;
  /** 直下を読み込んでいるフォルダ */
  loadingPaths: ReadonlySet<string>;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  onContextMenu: (e: React.MouseEvent, path: string) => void;
  /** キー（メニューキー、Shift+F10）でメニューを開く。開いたら true */
  onContextMenuKey: (e: React.KeyboardEvent<HTMLElement>, path: string) => boolean;
  onFileDrop: (srcPaths: string[], destDir: string) => void;
};

export function TreeNode({
  node,
  depth,
  selectedPath,
  loadingPaths,
  onToggle,
  onSelect,
  onContextMenu,
  onContextMenuKey,
  onFileDrop,
}: TreeNodeProps) {
  const isLoading = loadingPaths.has(node.entry.path);
  const { entry } = node;
  const isSelected = entry.path === selectedPath;
  const [isDragOver, setIsDragOver] = useState(false);
  // Hide chevron if the folder has no subfolders
  const hasChildren = entry.has_subfolders;

  const handleClick = () => {
    onSelect(entry.path);
  };

  const handleDoubleClick = () => {
    onToggle(entry.path);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    onContextMenu(e, entry.path);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (dragSource(e.dataTransfer.types)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setIsDragOver(true);
    }
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const srcPaths = await readDroppedPaths(e.dataTransfer);
    if (srcPaths.length > 0) {
      onFileDrop(srcPaths, entry.path);
    }
  };

  return (
    <>
      <div
        className={`tree-node tree-node--folder ${isSelected ? "tree-node--selected" : ""}${isDragOver ? " tree-node--drop-target" : ""}`}
        style={{ paddingLeft: `${depth * 20 + 8}px` }}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onKeyDown={(e) => {
          if (onContextMenuKey(e, entry.path)) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleClick();
          }
          if (e.key === "ArrowRight" && !node.isOpen) {
            e.preventDefault();
            onToggle(entry.path);
          }
          if (e.key === "ArrowLeft" && node.isOpen) {
            e.preventDefault();
            onToggle(entry.path);
          }
        }}
        role="treeitem"
        data-path={entry.path}
        aria-selected={isSelected}
        aria-expanded={hasChildren ? node.isOpen : undefined}
        aria-level={depth + 1}
        aria-busy={isLoading || undefined}
        tabIndex={0}
      >
        {depth > 0 && (
          <div className="tree-node__guides">
            {Array.from({ length: depth }).map((_, i) => (
              <span
                key={`guide-${entry.path}-${i}`}
                className="tree-node__guide"
                style={{ left: `${i * 20 + 16}px` }}
              />
            ))}
          </div>
        )}
        {hasChildren && isLoading ? (
          // 読み込みが少し続いたときだけ見える（すぐ届くときにちらつかせない。CSS で遅らせる）
          <span className="tree-node__spinner" aria-hidden="true" />
        ) : hasChildren ? (
          <button
            type="button"
            className="tree-node__chevron"
            onClick={(e) => {
              e.stopPropagation();
              onToggle(entry.path);
            }}
            tabIndex={-1}
            aria-label={node.isOpen ? "折りたたむ" : "展開する"}
          >
            {node.isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="tree-node__chevron-placeholder" />
        )}
        <span className="tree-node__icon">
          {node.isOpen ? <FolderOpenIcon size={16} /> : <FolderIcon size={16} />}
        </span>
        <span className="tree-node__name">{entry.name}</span>
      </div>
      {node.isOpen &&
        node.children?.map((child) => (
          <TreeNode
            key={child.entry.path}
            node={child}
            depth={depth + 1}
            selectedPath={selectedPath}
            loadingPaths={loadingPaths}
            onToggle={onToggle}
            onSelect={onSelect}
            onContextMenu={onContextMenu}
            onContextMenuKey={onContextMenuKey}
            onFileDrop={onFileDrop}
          />
        ))}
    </>
  );
}
