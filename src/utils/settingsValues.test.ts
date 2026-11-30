import { describe, expect, it } from "vitest";
import {
  fieldOf,
  isReadingDirection,
  parseFavorites,
  parseWheelInterval,
  parseWidth,
  parseWindowSize,
  readWheelInterval,
} from "./settingsValues";

describe("parseWindowSize", () => {
  it("accepts positive numbers for both sides", () => {
    expect(parseWindowSize({ width: 1200, height: 900.5 })).toEqual({ width: 1200, height: 900.5 });
  });

  it("drops other keys a previous version stored next to the size", () => {
    expect(parseWindowSize({ width: 1200, height: 900, viewMode: "single" })).toEqual({
      width: 1200,
      height: 900,
    });
  });

  it.each([
    ["a string width", { width: "wide", height: 900 }],
    ["a missing height", { width: 1200 }],
    ["zero", { width: 0, height: 900 }],
    ["a negative side", { width: 1200, height: -1 }],
    ["NaN", { width: Number.NaN, height: 900 }],
    ["Infinity", { width: Number.POSITIVE_INFINITY, height: 900 }],
    ["a string", "1200x900"],
    ["null", null],
    ["an array", [1200, 900]],
  ])("rejects %s", (_, value) => {
    expect(parseWindowSize(value)).toBeNull();
  });
});

describe("parseWidth", () => {
  it("accepts a positive number", () => {
    expect(parseWidth(420)).toBe(420);
  });

  it.each([["wide"], [0], [-5], [Number.NaN], [null], [undefined]])("rejects %s", (value) => {
    expect(parseWidth(value)).toBeNull();
  });
});

describe("isReadingDirection", () => {
  it("accepts the two directions", () => {
    expect(isReadingDirection("rtl")).toBe(true);
    expect(isReadingDirection("ltr")).toBe(true);
  });

  it.each([["sideways"], ["RTL"], [1], [true], [null], [{}]])("rejects %s", (value) => {
    expect(isReadingDirection(value)).toBe(false);
  });
});

describe("parseFavorites", () => {
  it("keeps the non-empty strings of an array", () => {
    expect(parseFavorites(["/m/manga", 3, null, "", "/m/mag"])).toEqual(["/m/manga", "/m/mag"]);
  });

  it("treats anything but an array as no favorites", () => {
    expect(parseFavorites("oops")).toEqual([]);
    expect(parseFavorites({ 0: "/m/manga" })).toEqual([]);
    expect(parseFavorites(undefined)).toEqual([]);
  });
});

describe("fieldOf", () => {
  it("reads a key of an object and nothing from other values", () => {
    expect(fieldOf({ viewMode: "single" }, "viewMode")).toBe("single");
    expect(fieldOf("garbage", "viewMode")).toBeUndefined();
    expect(fieldOf(null, "viewMode")).toBeUndefined();
  });
});

describe("parseWheelInterval", () => {
  it("accepts finite numbers from 0 to 1000 and rounds them", () => {
    expect(parseWheelInterval(0)).toBe(0);
    expect(parseWheelInterval(200)).toBe(200);
    expect(parseWheelInterval(1000)).toBe(1000);
    expect(parseWheelInterval(150.4)).toBe(150);
  });

  it("rejects out-of-range and non-numeric values", () => {
    for (const v of [-1, 1001, Number.NaN, "200", undefined]) {
      expect(parseWheelInterval(v)).toBeNull();
    }
  });
});

describe("readWheelInterval", () => {
  it("uses the default without reporting when nothing is saved", () => {
    expect(readWheelInterval(undefined)).toEqual({ ms: 200, repaired: false });
  });

  it("keeps a valid value", () => {
    expect(readWheelInterval(350)).toEqual({ ms: 350, repaired: false });
    expect(readWheelInterval(0)).toEqual({ ms: 0, repaired: false });
  });

  it("restores the default and reports it for non-numeric or out-of-range values", () => {
    for (const v of ["fast", null, -1, 1001, Number.NaN]) {
      expect(readWheelInterval(v)).toEqual({ ms: 200, repaired: true });
    }
  });
});
