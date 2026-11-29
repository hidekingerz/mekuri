// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkForUpdate } from "../api/updater";
import { useUpdater } from "./useUpdater";

vi.mock("../api/updater", () => ({
  checkForUpdate: vi.fn(async () => null),
  downloadAndInstall: vi.fn(),
  relaunch: vi.fn(),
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
});
