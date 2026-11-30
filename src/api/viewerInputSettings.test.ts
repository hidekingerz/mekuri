import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KEY_BINDINGS } from "../utils/keyBindings";
import {
  getKeyBindings,
  getWheelIntervalMs,
  onViewerInputChanged,
  readKeyBindingsSetting,
  readWheelIntervalSetting,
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
  set.mockReset();
  set.mockImplementation(async (key: string, value: unknown) => {
    saved[key] = value;
  });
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

describe("reading for the settings window", () => {
  it("reports repaired values without changing what the viewer gets", async () => {
    saved = { viewerKeyBindings: { pageLeft: "ArrowLeft" }, wheelIntervalMs: "fast" };
    expect(await readKeyBindingsSetting()).toEqual({
      bindings: DEFAULT_KEY_BINDINGS,
      repaired: true,
      repairedActions: ["pageLeft"],
    });
    expect(await getKeyBindings()).toEqual(DEFAULT_KEY_BINDINGS);
    expect(await readWheelIntervalSetting()).toEqual({ ms: 200, repaired: true });
  });

  it("reports nothing when nothing is saved", async () => {
    expect((await readKeyBindingsSetting()).repaired).toBe(false);
    expect(await readWheelIntervalSetting()).toEqual({ ms: 200, repaired: false });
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

describe("overlapping saves", () => {
  it("writes in call order even when an earlier write is slower", async () => {
    const order: number[] = [];
    set.mockImplementationOnce(async (key: string, value: unknown) => {
      await new Promise((r) => setTimeout(r, 30));
      order.push(value as number);
      saved[key] = value;
    });
    set.mockImplementation(async (key: string, value: unknown) => {
      order.push(value as number);
      saved[key] = value;
    });
    await Promise.all([saveWheelIntervalMs(3), saveWheelIntervalMs(35), saveWheelIntervalMs(350)]);
    expect(order).toEqual([3, 35, 350]);
    expect(saved.wheelIntervalMs).toBe(350);
    expect(emit).toHaveBeenCalledTimes(3);
  });

  it("keeps the queue going after a failed save", async () => {
    set.mockRejectedValueOnce(new Error("disk full"));
    const failed = saveWheelIntervalMs(1);
    const next = saveWheelIntervalMs(2);
    await expect(failed).rejects.toThrow("disk full");
    await next;
    expect(saved.wheelIntervalMs).toBe(2);
  });
});

describe("onViewerInputChanged", () => {
  it("listens to viewer-input-changed", async () => {
    const fn = () => {};
    await onViewerInputChanged(fn);
    expect(listen).toHaveBeenCalledWith("viewer-input-changed", fn);
  });
});
