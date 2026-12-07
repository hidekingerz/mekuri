// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkForUpdate, onUpdateCheckRequested, takeUpdateCheckRequest } from "../api/updater";
import { useUpdater } from "./useUpdater";

vi.mock("../api/updater", () => ({
  checkForUpdate: vi.fn(async () => null),
  downloadAndInstall: vi.fn(),
  relaunch: vi.fn(),
  takeUpdateCheckRequest: vi.fn(async () => false),
  onUpdateCheckRequested: vi.fn(async () => () => {}),
}));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("useUpdater", () => {
  it("checks once, 3 seconds after mounting, even when StrictMode mounts twice", async () => {
    renderHook(() => useUpdater(), { wrapper: StrictMode });
    await vi.advanceTimersByTimeAsync(2900);
    expect(checkForUpdate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not check after unmounting before the 3 seconds are up", async () => {
    const { unmount } = renderHook(() => useUpdater());
    await vi.advanceTimersByTimeAsync(1000);
    unmount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(checkForUpdate).not.toHaveBeenCalled();
  });

  it("checks right away, as a manual check, when the app menu asked before the window opened", async () => {
    vi.mocked(takeUpdateCheckRequest).mockResolvedValueOnce(true);
    const { result } = renderHook(() => useUpdater(), { wrapper: StrictMode });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
    expect(result.current.state.status).toBe("upToDate");
    // 手動で確認したので、3 秒後の自動確認は走らない
    await vi.advanceTimersByTimeAsync(5000);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("checks when the app menu asks while the window is open, and not when the request was already taken", async () => {
    let notify: () => void = () => {};
    vi.mocked(onUpdateCheckRequested).mockImplementation(async (listener) => {
      notify = listener;
      return () => {};
    });
    renderHook(() => useUpdater());
    await vi.advanceTimersByTimeAsync(0);
    expect(checkForUpdate).not.toHaveBeenCalled();

    vi.mocked(takeUpdateCheckRequest).mockResolvedValueOnce(true);
    notify();
    await vi.advanceTimersByTimeAsync(0);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    notify();
    await vi.advanceTimersByTimeAsync(0);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });
});
