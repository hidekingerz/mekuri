// テストの中で小さな本物の PDF を作る。xref のオフセットまで正しく書く。
import { gzipSync } from "node:zlib";

type PageSpec = {
  /** ポイント単位の大きさ */
  width: number;
  height: number;
  /** Helvetica（標準 14 フォント、埋め込みなし）で書く文字 */
  text?: string;
  /** 日本語（UniJIS-UCS2-H の CMap を使う、埋め込みなしの HeiseiMin-W3）で書く文字 */
  japanese?: string;
  /** ページの中身に足す、描画されないコメントのバイト数（大きなファイルを作る） */
  padding?: number;
};

type PdfSpec = {
  pages: PageSpec[];
  /** 標準セキュリティハンドラの暗号化辞書を付ける（U が合わないので、パスワードを求められる） */
  encrypted?: boolean;
};

function utf16beHex(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    out += code.toString(16).padStart(4, "0");
  }
  return out;
}

export function makePdf(spec: PdfSpec): string {
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  // 1: catalog, 2: pages（あとで埋める）
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("PLACEHOLDER");
  const helv = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const cid = add(
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor << /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >> >>",
  );
  const jp = add(
    `<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3-UniJIS-UCS2-H /Encoding /UniJIS-UCS2-H /DescendantFonts [${cid} 0 R] >>`,
  );
  const kids: number[] = [];
  for (const page of spec.pages) {
    let content = `0.9 0.9 0.6 rg 10 10 ${page.width - 20} ${page.height - 20} re f 0 0 0 rg`;
    if (page.text) content += ` BT /F1 36 Tf 30 ${page.height / 2} Td (${page.text}) Tj ET`;
    if (page.japanese)
      content += ` BT /F2 36 Tf 30 ${page.height / 2 - 60} Td <${utf16beHex(page.japanese)}> Tj ET`;
    if (page.padding) content += `\n%${"x".repeat(page.padding)}\n`;
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /Font << /F1 ${helv} 0 R /F2 ${jp} 0 R >> >> /Contents ${stream} 0 R >>`,
      ),
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let encrypt = "";
  if (spec.encrypted) {
    const e = add(
      `<< /Filter /Standard /V 1 /R 2 /O <${"ab".repeat(32)}> /U <${"cd".repeat(32)}> /P -4 >>`,
    );
    encrypt = ` /Encrypt ${e} 0 R /ID [<${"01".repeat(16)}> <${"01".repeat(16)}>]`;
  }

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${encrypt} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1").toString("base64");
}

export const PORTRAIT_PT = { width: 300, height: 420 };
export const LANDSCAPE_PT = { width: 600, height: 420 };

export function pdfOf(sizes: { width: number; height: number }[]): string {
  return makePdf({ pages: sizes.map((s, i) => ({ ...s, text: `P${i + 1}` })) });
}

/** base64 の PDF を gzip して base64 にする（モックの pdfsGz に渡す） */
export function gzipBase64(base64: string): string {
  return gzipSync(Buffer.from(base64, "base64")).toString("base64");
}
