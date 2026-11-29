import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KEY_BINDINGS } from "../utils/keyBindings";
import {
  getKeyBindings,
  getWheelIntervalMs,
  onViewerInputChanged,
  saveKeyBindings,
  saveWheelIntervalMs,
} from "./viewerInputSettings";

let saved: Record<string, unknown> = {};
const set = vi.fn(async (key: string, value: unknown) => {
  saved[key] = value;
});
const get = vi.fn(async (key: string) => saved[key]);
vi.mock("./store", () => ({
  getStore: async () => ({ get, set }),
}));

const emit = vi.fn(async () => {});
const listen = vi.fn(async () => () => {});
vi.mock("@tauri-apps/api/event", () => ({
  emit: (...args: unknown[]) => emit(...(args as [])),
  listen: (...args: unknown[]) => listen(...(args as [])),
}));

beforeEach(() => {
  saved = {};
  set.mockClear();
  get.mockClear();
  emit.mockClear();
  listen.mockClear();
});

describe("getKeyBindings", () => {
  it("returns the defaults when nothing is saved", async () => {
    expect(await getKeyBindings()).toEqual(DEFAULT_KEY_BINDINGS);
  });
});

describe("getWheelIntervalMs", () => {
  it("returns 200 when nothing usable is saved", async () => {
    expect(await getWheelIntervalMs()).toBe(200);
    saved = { wheelIntervalMs: "fast" };
    expect(await getWheelIntervalMs()).toBe(200);
  });

  it("returns the saved value", async () => {
    saved = { wheelIntervalMs: 350 };
    expect(await getWheelIntervalMs()).toBe(350);
  });
});

describe("saving", () => {
  it("saveKeyBindings writes only viewerKeyBindings and emits once", async () => {
    await saveKeyBindings(DEFAULT_KEY_BINDINGS);
    expect(set.mock.calls.map((c) => c[0])).toEqual(["viewerKeyBindings"]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith("viewer-input-changed");
  });

  it("saveWheelIntervalMs writes only wheelIntervalMs and emits once", async () => {
    await saveWheelIntervalMs(300);
    expect(set.mock.calls.map((c) => c[0])).toEqual(["wheelIntervalMs"]);
    expect(saved.wheelIntervalMs).toBe(300);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith("viewer-input-changed");
  });
});

describe("onViewerInputChanged", () => {
  it("listens to viewer-input-changed", async () => {
    const fn = () => {};
    await onViewerInputChanged(fn);
    expect(listen).toHaveBeenCalledWith("viewer-input-changed", fn);
  });
});
