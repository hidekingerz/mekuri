import { describe, expect, it } from "vitest";
import { appTitle, fileNameFromPath } from "./windowLabel";

describe("fileNameFromPath", () => {
  it("extracts file name from Unix path", () => {
    expect(fileNameFromPath("/home/user/comics/vol1.cbz")).toBe("vol1.cbz");
  });

  it("extracts file name from Windows path", () => {
    expect(fileNameFromPath("C:\\Users\\test\\comics\\vol1.cbz")).toBe("vol1.cbz");
  });

  it("returns the string itself if no separator", () => {
    expect(fileNameFromPath("file.zip")).toBe("file.zip");
  });

  it("returns 'Viewer' for empty string", () => {
    expect(fileNameFromPath("")).toBe("Viewer");
  });
});

describe("appTitle", () => {
  it("returns the bare app name without a prefix", () => {
    expect(appTitle()).toBe("mekuri");
  });

  it("prefixes the app name with the given title", () => {
    expect(appTitle("Comics")).toBe("Comics - mekuri");
  });

  it("treats an empty or null prefix as no prefix", () => {
    expect(appTitle("")).toBe("mekuri");
    expect(appTitle(null)).toBe("mekuri");
  });
});
