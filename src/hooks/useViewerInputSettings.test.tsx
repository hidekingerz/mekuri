// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getKeyBindings,
  getWheelIntervalMs,
  onViewerInputChanged,
} from "../api/viewerInputSettings";
import { DEFAULT_KEY_BINDINGS } from "../utils/keyBindings";
import { useViewerInputSettings } from "./useViewerInputSettings";

vi.mock("../api/viewerInputSettings", () => ({
  getKeyBindings: vi.fn(),
  getWheelIntervalMs: vi.fn(),
  onViewerInputChanged: vi.fn(),
}));

const mockedWheel = vi.mocked(getWheelIntervalMs);
const mockedKeys = vi.mocked(getKeyBindings);
const mockedListen = vi.mocked(onViewerInputChanged);

afterEach(() => vi.clearAllMocks());

describe("useViewerInputSettings", () => {
  it("does not lose a save that happens before the listener is registered", async () => {
    let stored = 200;
    mockedKeys.mockResolvedValue(DEFAULT_KEY_BINDINGS);
    mockedWheel.mockImplementation(async () => stored);

    let listener: (() => void) | undefined;
    let registered: (fn: () => void) => void = () => {};
    mockedListen.mockImplementation(
      (fn) =>
        new Promise((resolve) => {
          registered = () => {
            listener = fn;
            resolve(() => {});
          };
        }),
    );

    const { result } = renderHook(() => useViewerInputSettings());
    // リスナー登録の完了前に、設定が保存される（イベントは誰にも届かない）
    stored = 350;
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => registered(() => {}));
    expect(listener).toBeDefined();
    await waitFor(() => expect(result.current.wheelIntervalMs).toBe(350));
  });

  it("keeps the second notification's value when the first load finishes later", async () => {
    mockedKeys.mockResolvedValue(DEFAULT_KEY_BINDINGS);
    // 読み込みごとに、終わらせる時を外から決める
    const pending: ((ms: number) => void)[] = [];
    mockedWheel.mockImplementation(() => new Promise<number>((r) => pending.push(r)));
    let listener: () => void = () => {};
    mockedListen.mockImplementation(async (fn) => {
      listener = fn;
      return () => {};
    });

    const { result } = renderHook(() => useViewerInputSettings());
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0](200));
    await waitFor(() => expect(result.current.wheelIntervalMs).toBe(200));

    // 通知が 2 回続く
    act(() => listener());
    act(() => listener());
    await waitFor(() => expect(pending).toHaveLength(3));
    // 2 回目の読み込みが先に終わり、1 回目があとで古い値を返す
    await act(async () => pending[2](500));
    await waitFor(() => expect(result.current.wheelIntervalMs).toBe(500));
    await act(async () => pending[1](350));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.wheelIntervalMs).toBe(500);
  });

  it("unregisters a listener that resolves after unmounting", async () => {
    mockedKeys.mockResolvedValue(DEFAULT_KEY_BINDINGS);
    mockedWheel.mockResolvedValue(200);
    const unlisten = vi.fn();
    let resolveListen: (fn: () => void) => void = () => {};
    mockedListen.mockImplementation(
      () =>
        new Promise((r) => {
          resolveListen = r;
        }),
    );

    const { unmount } = renderHook(() => useViewerInputSettings());
    unmount();
    await act(async () => resolveListen(unlisten));
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});
