import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useCallback, useEffect, useState } from "react";
import { wasOpenedViaFile } from "../api/launch";
import { seedLastOpened } from "../api/seedLastOpened";
import { getMainWindowSize, getTreeColumnWidth, saveMainWindowSize } from "../api/settings";
import { useWindowResize } from "./useWindowResize";

/**
 * メインウィンドウの起動時処理。保存済みのウィンドウサイズとカラム幅を復元し、
 * Finder のファイルオープン起動でなければウィンドウを表示する。
 * 復元後はリサイズのたびにサイズを保存する。
 * 開いた日時の記録を、既存の読んだ位置から 1 回だけ補う（初回の起動のみ）。
 */
export function useMainWindowSetup(onTreeColumnWidth: (width: number) => void) {
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  useEffect(() => {
    async function loadSettings() {
      const win = getCurrentWindow();
      let openedViaFile = false;
      try {
        openedViaFile = await wasOpenedViaFile();
      } catch (err) {
        console.error("Failed to query launch state:", err);
      }
      try {
        const [size, treeColumnWidth] = await Promise.all([
          getMainWindowSize(),
          getTreeColumnWidth(),
        ]);
        onTreeColumnWidth(treeColumnWidth);
        await win.setSize(new LogicalSize(size.width, size.height));
      } catch (err) {
        console.error("Failed to load settings:", err);
      } finally {
        if (!openedViaFile) {
          await win.show();
        }
        setSettingsLoaded(true);
      }
    }
    loadSettings();
  }, [onTreeColumnWidth]);

  useEffect(() => {
    // ウィンドウの表示を待たせない。失敗したら印を付けないので、次の起動でやり直す
    void seedLastOpened().catch((err) => console.error("Failed to seed last-opened records:", err));
  }, []);

  const handleWindowResize = useCallback(async (size: { width: number; height: number }) => {
    await saveMainWindowSize(size);
  }, []);
  useWindowResize(handleWindowResize, settingsLoaded);
}
