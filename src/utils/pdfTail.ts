/** ファイルの終わりから読む大きさ（バイト）。pdf.js が最初に目印を探す範囲に合わせる */
export const PDF_TAIL_BYTES = 1024;

/**
 * ファイルの終わりの部分（tail）に、PDF の終わりの目印（startxref）があるか。pdf.js は、ファイルの
 * 終わりからこれを探して、中身の場所を知る。
 * 無い PDF（途中で切れている、PDF でない）を範囲で読むと、pdf.js が目印を探してファイルの先頭まで
 * 少しずつさかのぼり、開けないと分かるまでの時間が大きさの 2 乗で伸びる。
 */
export function endsLikePdf(tail: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(tail).includes("startxref");
}
