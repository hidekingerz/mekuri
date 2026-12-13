import { describe, expect, it } from "vitest";
import { formatFileSize, formatModified, sortValueLabel } from "./fileMeta";

describe("formatFileSize", () => {
  it("shows bytes, KB, MB and GB in 1024 steps", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(1023)).toBe("1023 B");
    expect(formatFileSize(1024)).toBe("1.0 KB");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(12.34 * 1024 * 1024)).toBe("12 MB");
    expect(formatFileSize(1.25 * 1024 * 1024 * 1024)).toBe("1.3 GB");
  });

  it("shows one decimal below 10 and none from 10", () => {
    expect(formatFileSize(9.94 * 1024)).toBe("9.9 KB");
    expect(formatFileSize(10 * 1024)).toBe("10 KB");
  });
});

describe("formatModified", () => {
  it("shows the local date as YYYY/MM/DD", () => {
    expect(formatModified(new Date(2026, 11, 8, 23, 59).getTime())).toBe("2026/12/08");
    expect(formatModified(new Date(2025, 0, 2).getTime())).toBe("2025/01/02");
  });
});

describe("sortValueLabel", () => {
  const entry = { modified_ms: new Date(2026, 4, 3).getTime(), size: 2048 };

  it("shows the value the list is sorted by", () => {
    expect(sortValueLabel(entry, "modified")).toBe("2026/05/03");
    expect(sortValueLabel(entry, "size")).toBe("2.0 KB");
  });

  it("shows nothing when sorted by name or when the value is unknown", () => {
    expect(sortValueLabel(entry, "name")).toBeNull();
    expect(sortValueLabel({ modified_ms: null, size: undefined }, "modified")).toBeNull();
    expect(sortValueLabel({ modified_ms: null, size: undefined }, "size")).toBeNull();
  });
});
