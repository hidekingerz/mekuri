import { describe, expect, it } from "vitest";
import { endsLikePdf, PDF_TAIL_BYTES } from "./pdfTail";

describe("endsLikePdf", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it("finds the mark at the end of a PDF", () => {
    expect(endsLikePdf(bytes("trailer\n<< /Size 8 >>\nstartxref\n1234\n%%EOF\n"))).toBe(true);
  });

  it("finds the mark at the very start and at the very end of the part", () => {
    expect(endsLikePdf(bytes("startxref\n12\n%%EOF"))).toBe(true);
    expect(endsLikePdf(bytes("%%EOF startxref"))).toBe(true);
    expect(endsLikePdf(bytes("startxref"))).toBe(true);
  });

  it("does not take a file that was cut off, or that is not a PDF, for a PDF", () => {
    expect(endsLikePdf(bytes("stream\n\x00\x01\x02 binary image data"))).toBe(false);
    expect(endsLikePdf(bytes("startxre"))).toBe(false);
    expect(endsLikePdf(bytes("tartxref"))).toBe(false);
    expect(endsLikePdf(bytes("startxreF"))).toBe(false);
    expect(endsLikePdf(bytes("start xref"))).toBe(false);
    expect(endsLikePdf(new Uint8Array(0))).toBe(false);
    expect(endsLikePdf(new Uint8Array(1024))).toBe(false);
  });

  it("is given the last 1024 bytes of the file", () => {
    expect(PDF_TAIL_BYTES).toBe(1024);
  });
});
