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
