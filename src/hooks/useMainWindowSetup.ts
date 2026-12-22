import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useCallback, useEffect, useState } from "react";
import { wasOpenedViaFile } from "../api/launch";
import { seedLastOpened } from "../api/seedLastOpened";
import { getMainWindowSize, getTreeColumnWidth, saveMainWindowSize } from "../api/settings";
import { windowRoom } from "../api/windowRoom";
import { MAIN_MIN_HEIGHT, MAIN_MIN_WIDTH } from "../utils/constants";
import { fitWindowSize } from "../utils/windowFit";
import { useWindowResize } from "./useWindowResize";

/**
 * メインウィンドウの起動時処理。保存済みのウィンドウサイズとカラム幅を復元し、
 * Finder のファイルオープン起動でなければウィンドウを表示する。
 * 保存済みのサイズがいまの画面の作業領域に収まらなければ（大きな外部ディスプレイで保存したあと、
 * 小さい画面で開いたとき）、収まる大きさに縮めて画面の中央に置く。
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
        const [saved, treeColumnWidth, room] = await Promise.all([
          getMainWindowSize(),
          getTreeColumnWidth(),
          windowRoom(),
        ]);
        onTreeColumnWidth(treeColumnWidth);
        const { size, shrunk } = fitWindowSize(saved, room, {
          width: MAIN_MIN_WIDTH,
          height: MAIN_MIN_HEIGHT,
        });
        await win.setSize(new LogicalSize(size.width, size.height));
        // 左上の位置は変わらないので、縮めただけでは右や下が画面の外に残ることがある
        if (shrunk) await win.center();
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
