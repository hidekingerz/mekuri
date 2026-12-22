import { describe, expect, it } from "vitest";
import { fitWindowSize } from "./windowFit";

const min = { width: 600, height: 400 };
const room = { width: 1440, height: 847 };

describe("fitWindowSize", () => {
  it("keeps a size that fits the room", () => {
    expect(fitWindowSize({ width: 1200, height: 800 }, room, min)).toEqual({
      size: { width: 1200, height: 800 },
      shrunk: false,
    });
  });

  it("keeps a size exactly as large as the room", () => {
    expect(fitWindowSize(room, room, min)).toEqual({ size: room, shrunk: false });
    const fractional = { width: 1279.5, height: 719.5 };
    expect(fitWindowSize(fractional, fractional, min)).toEqual({ size: fractional, shrunk: false });
  });

  it("shrinks both sides of a size larger than the room", () => {
    expect(fitWindowSize({ width: 2400, height: 1300 }, room, min)).toEqual({
      size: room,
      shrunk: true,
    });
  });

  it("shrinks only the side that does not fit", () => {
    expect(fitWindowSize({ width: 1200, height: 1300 }, room, min)).toEqual({
      size: { width: 1200, height: 847 },
      shrunk: true,
    });
    expect(fitWindowSize({ width: 2400, height: 800 }, room, min)).toEqual({
      size: { width: 1440, height: 800 },
      shrunk: true,
    });
  });

  it("rounds a fractional room down", () => {
    expect(
      fitWindowSize({ width: 2400, height: 1300 }, { width: 1279.5, height: 719.9 }, min),
    ).toEqual({ size: { width: 1279, height: 719 }, shrunk: true });
  });

  it("does not shrink below the minimum size of the window", () => {
    expect(fitWindowSize({ width: 1200, height: 800 }, { width: 500, height: 300 }, min)).toEqual({
      size: min,
      shrunk: true,
    });
  });

  it("keeps a saved size smaller than the minimum (the window system enforces the minimum)", () => {
    expect(fitWindowSize({ width: 300, height: 200 }, room, min)).toEqual({
      size: { width: 300, height: 200 },
      shrunk: false,
    });
  });

  it("keeps the size when the room is unknown", () => {
    expect(fitWindowSize({ width: 2400, height: 1300 }, null, min)).toEqual({
      size: { width: 2400, height: 1300 },
      shrunk: false,
    });
  });
});
