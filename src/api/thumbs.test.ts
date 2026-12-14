import { describe, expect, it } from "vitest";
import { thumbKey } from "./thumbs";

describe("thumbKey", () => {
  it("is 64 lowercase hex and changes with size or modified time", async () => {
    const a = await thumbKey("/m/a.zip", 10, 1000);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await thumbKey("/m/a.zip", 10, 1000)).toBe(a);
    expect(await thumbKey("/m/a.zip", 11, 1000)).not.toBe(a);
    expect(await thumbKey("/m/a.zip", 10, 1001)).not.toBe(a);
    expect(await thumbKey("/m/b.zip", 10, 1000)).not.toBe(a);
  });

  it("treats a missing size or modified time as an empty field", async () => {
    const a = await thumbKey("/m/a.zip", null, null);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(await thumbKey("/m/a.zip", 0, 0));
  });
});
