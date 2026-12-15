// スクリーンショットの見本に使う、架空の楽譜の表紙とページ。図形と文字だけで描いた SVG を data URL で返す。
// 曲名は一般的な形式名と番号だけにし、作曲家名や実在の出版譜の表紙は使わない。

export const PAGE_WIDTH = 700;
export const PAGE_HEIGHT = 1000;

const SERIF = "Georgia, 'Times New Roman', serif";

/** 表紙の飾り */
export type Motif = "frame" | "staff" | "arc" | "diamond";

export type CoverSpec = {
  /** 形式名（例: Sonata） */
  form: string;
  /** 番号（例: No.1、Op.9） */
  number?: string;
  /** 楽器（例: for Piano） */
  instrument: string;
  /** 地の色・飾りの色・文字の色 */
  colors: [string, string, string];
  motif: Motif;
};

const toDataUrl = (svg: string) =>
  `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const svgPage = (body: string, ground: string) =>
  toDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_WIDTH}" height="${PAGE_HEIGHT}" viewBox="0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}">
  <rect width="100%" height="100%" fill="${ground}"/>
  ${body}
</svg>`);

function motifShapes(motif: Motif, color: string): string {
  switch (motif) {
    case "frame":
      return `<rect x="40" y="40" width="620" height="920" fill="none" stroke="${color}" stroke-width="6"/>
        <rect x="58" y="58" width="584" height="884" fill="none" stroke="${color}" stroke-width="2"/>`;
    case "staff":
      return Array.from(
        { length: 5 },
        (_, i) =>
          `<line x1="0" y1="${700 + i * 22}" x2="700" y2="${700 + i * 22}" stroke="${color}" stroke-width="4"/>`,
      ).join("");
    case "arc":
      return `<circle cx="350" cy="620" r="170" fill="none" stroke="${color}" stroke-width="8"/>
        <circle cx="350" cy="620" r="120" fill="${color}" opacity="0.25"/>`;
    case "diamond":
      return `<polygon points="350,470 470,620 350,770 230,620" fill="none" stroke="${color}" stroke-width="6"/>
        <polygon points="350,530 420,620 350,710 280,620" fill="${color}" opacity="0.4"/>
        <line x1="80" y1="880" x2="620" y2="880" stroke="${color}" stroke-width="3"/>`;
  }
}

/** 架空の楽譜の表紙（縦長 700x1000） */
export function cover({ form, number, instrument, colors, motif }: CoverSpec): string {
  const [ground, accent, ink] = colors;
  // 長い形式名（STRING QUARTET など）も表紙の幅に収める
  const formSize = Math.min(92, Math.floor(760 / form.length));
  const body = `${motifShapes(motif, accent)}
  <text x="350" y="250" text-anchor="middle" font-family="${SERIF}" font-size="${formSize}" fill="${ink}" letter-spacing="4">${escapeXml(form.toUpperCase())}</text>
  ${number ? `<text x="350" y="350" text-anchor="middle" font-family="${SERIF}" font-size="64" font-style="italic" fill="${ink}">${escapeXml(number)}</text>` : ""}
  <text x="350" y="430" text-anchor="middle" font-family="${SERIF}" font-size="40" fill="${ink}" opacity="0.8">${escapeXml(instrument)}</text>`;
  return svgPage(body, ground);
}

/** 決まった種から 0 以上 1 未満の数を順に返す（同じページは毎回同じ音符になる） */
function sequence(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const LINE_GAP = 10;

/** 1 段の五線と、小節線と音符 */
function staff(top: number, left: number, right: number, next: () => number): string {
  const lines = Array.from(
    { length: 5 },
    (_, i) =>
      `<line x1="${left}" y1="${top + i * LINE_GAP}" x2="${right}" y2="${top + i * LINE_GAP}" stroke="#222" stroke-width="1.2"/>`,
  ).join("");
  const bars = 4;
  const barWidth = (right - left - 40) / bars;
  const parts = [lines];
  for (let b = 0; b <= bars; b++) {
    const x = left + 40 + b * barWidth;
    parts.push(
      `<line x1="${x}" y1="${top}" x2="${x}" y2="${top + 4 * LINE_GAP}" stroke="#222" stroke-width="${b === bars ? 3 : 1.2}"/>`,
    );
  }
  // 段の頭の拍子（4/4）
  parts.push(
    `<text x="${left + 14}" y="${top + 19}" font-family="${SERIF}" font-size="22" font-weight="700" fill="#222">4</text>`,
    `<text x="${left + 14}" y="${top + 39}" font-family="${SERIF}" font-size="22" font-weight="700" fill="#222">4</text>`,
  );
  for (let b = 0; b < bars; b++) {
    const x0 = left + 40 + b * barWidth;
    const beamed = next() < 0.5;
    const count = beamed ? 4 : 2 + Math.floor(next() * 2);
    const xs = Array.from({ length: count }, (_, n) => x0 + barWidth * ((n + 0.6) / (count + 0.4)));
    // 0 が一番上の線、8 が一番下の線
    const steps = xs.map(() => Math.floor(next() * 9));
    // 8 分音符は 2 つずつ連桁でつなぎ、組の符尾の向きと長さをそろえる
    const groups = beamed
      ? [
          [0, 1],
          [2, 3],
        ]
      : xs.map((_, n) => [n]);
    for (const group of groups) {
      const ys = group.map((n) => top + steps[n] * (LINE_GAP / 2));
      const up = group.reduce((sum, n) => sum + steps[n], 0) / group.length >= 4;
      const stemEnd = up ? Math.min(...ys) - 32 : Math.max(...ys) + 32;
      const stemXs = group.map((n) => (up ? xs[n] + 6 : xs[n] - 6));
      group.forEach((n, k) => {
        const y = ys[k];
        parts.push(
          `<ellipse cx="${xs[n]}" cy="${y}" rx="6.5" ry="4.6" transform="rotate(-20 ${xs[n]} ${y})" fill="#111"/>`,
          `<line x1="${stemXs[k]}" y1="${y}" x2="${stemXs[k]}" y2="${stemEnd}" stroke="#111" stroke-width="1.4"/>`,
        );
      });
      if (group.length === 2) {
        parts.push(
          `<line x1="${stemXs[0]}" y1="${stemEnd}" x2="${stemXs[1]}" y2="${stemEnd}" stroke="#111" stroke-width="5"/>`,
        );
      }
    }
  }
  return parts.join("");
}

/**
 * 架空の楽譜のページ（大譜表を並べ、下にページ番号）。
 * heading を渡すと、上に曲名とテンポ表記を置く（曲の 1 ページ目）
 */
export function page(n: number, heading?: { title: string; tempo: string }): string {
  const next = sequence(n * 7919 + 17);
  const left = 60;
  const right = 650;
  const parts: string[] = [];
  let top = 80;
  if (heading) {
    parts.push(
      `<text x="350" y="100" text-anchor="middle" font-family="${SERIF}" font-size="44" fill="#111">${escapeXml(heading.title)}</text>`,
      `<text x="${left}" y="190" font-family="${SERIF}" font-size="24" font-weight="700" font-style="italic" fill="#111">${escapeXml(heading.tempo)}</text>`,
    );
    top = 220;
  }
  const systemHeight = 170;
  while (top + 4 * LINE_GAP * 2 + 50 < 930) {
    // 右手と左手の 2 段を、左端の線でつなぐ
    parts.push(
      staff(top, left, right, next),
      staff(top + 70, left, right, next),
      `<line x1="${left}" y1="${top}" x2="${left}" y2="${top + 70 + 4 * LINE_GAP}" stroke="#222" stroke-width="3"/>`,
    );
    top += systemHeight;
  }
  parts.push(
    `<text x="350" y="975" text-anchor="middle" font-family="${SERIF}" font-size="20" fill="#555">${n + 1}</text>`,
  );
  return svgPage(parts.join("\n"), "#fdfcf7");
}
