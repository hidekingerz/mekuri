// スクリーンショットの見本に使う、架空の本の表紙とページ。図形と文字だけで描いた SVG を data URL で返す。
// 書名はすべて架空のもの。

export const PAGE_WIDTH = 700;
export const PAGE_HEIGHT = 1000;

const MINCHO = "'Hiragino Mincho ProN', 'Yu Mincho', serif";
const GOTHIC = "'Hiragino Sans', 'Yu Gothic', sans-serif";

/** 表紙の模様 */
export type Motif = "lighthouse" | "bread" | "train" | "stars" | "tower" | "books" | "plane";

export type CoverSpec = {
  title: string;
  /** 巻数などの添え書き（無ければ出さない） */
  volume?: string;
  /** 地の色・模様の色・文字の色 */
  colors: [string, string, string];
  motif: Motif;
};

const toDataUrl = (svg: string) =>
  `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function motifShapes(motif: Motif, color: string): string {
  switch (motif) {
    case "lighthouse":
      return `<circle cx="250" cy="330" r="150" fill="${color}" opacity="0.35"/>
        <polygon points="200,860 300,860 280,420 220,420" fill="${color}"/>
        <rect x="205" y="370" width="90" height="50" fill="${color}"/>
        <polygon points="195,370 305,370 250,320" fill="${color}"/>
        <path d="M0 880 Q120 840 240 880 T480 880 T720 880 V1000 H0 Z" fill="${color}" opacity="0.6"/>`;
    case "bread":
      return `<ellipse cx="260" cy="620" rx="190" ry="120" fill="${color}"/>
        <path d="M150 590 q30 -40 60 0 M240 570 q30 -40 60 0 M330 590 q30 -40 60 0" stroke="#fff" stroke-width="14" fill="none"/>
        <g stroke="${color}" stroke-width="6" opacity="0.6">
          <line x1="80" y1="120" x2="60" y2="220"/><line x1="200" y1="90" x2="180" y2="190"/>
          <line x1="320" y1="130" x2="300" y2="230"/><line x1="440" y1="100" x2="420" y2="200"/>
        </g>`;
    case "train":
      return `<circle cx="470" cy="220" r="90" fill="${color}" opacity="0.4"/>
        <rect x="40" y="620" width="420" height="140" rx="30" fill="${color}"/>
        <g fill="#fff" opacity="0.85"><rect x="80" y="650" width="70" height="50"/><rect x="180" y="650" width="70" height="50"/><rect x="280" y="650" width="70" height="50"/></g>
        <line x1="0" y1="790" x2="700" y2="790" stroke="${color}" stroke-width="10"/>
        <path d="M120 600 l20 -40 l20 40 z" fill="${color}"/>`;
    case "stars":
      return `<circle cx="240" cy="560" r="200" fill="none" stroke="${color}" stroke-width="6"/>
        <circle cx="240" cy="560" r="120" fill="none" stroke="${color}" stroke-width="3" opacity="0.6"/>
        <g fill="${color}"><circle cx="100" cy="180" r="10"/><circle cx="380" cy="240" r="14"/><circle cx="200" cy="320" r="7"/><circle cx="460" cy="130" r="8"/><circle cx="300" cy="120" r="5"/></g>
        <line x1="100" y1="180" x2="200" y2="320" stroke="${color}" stroke-width="2"/><line x1="200" y1="320" x2="380" y2="240" stroke="${color}" stroke-width="2"/>`;
    case "tower":
      return `<polygon points="240,180 120,900 360,900" fill="none" stroke="${color}" stroke-width="12"/>
        <path d="M150 700 L330 700 M170 560 L310 560 M195 420 L285 420 M150 700 L310 560 L195 420 M330 700 L170 560 L285 420" stroke="${color}" stroke-width="6"/>
        <rect x="0" y="900" width="700" height="100" fill="${color}"/>`;
    case "books":
      return `<g fill="${color}">
          <rect x="70" y="520" width="70" height="360"/><rect x="150" y="480" width="60" height="400" opacity="0.7"/>
          <rect x="220" y="540" width="80" height="340"/><rect x="310" y="500" width="55" height="380" opacity="0.7"/>
          <rect x="375" y="560" width="75" height="320"/>
        </g>
        <path d="M0 300 Q350 200 700 300" stroke="${color}" stroke-width="4" fill="none" opacity="0.5"/>`;
    case "plane":
      return `<polygon points="120,560 470,420 300,620" fill="${color}"/>
        <polygon points="300,620 470,420 320,700" fill="${color}" opacity="0.6"/>
        <path d="M80 760 q120 -60 240 0 t240 0" stroke="${color}" stroke-width="5" fill="none" stroke-dasharray="14 12"/>`;
  }
}

/** 架空の本の表紙（縦長 700x1000） */
export function cover({ title, volume, colors, motif }: CoverSpec): string {
  const [ground, accent, ink] = colors;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_WIDTH}" height="${PAGE_HEIGHT}" viewBox="0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}">
  <rect width="100%" height="100%" fill="${ground}"/>
  ${motifShapes(motif, accent)}
  <rect x="540" y="0" width="160" height="${PAGE_HEIGHT}" fill="${ink}" opacity="0.08"/>
  <text x="620" y="70" font-family="${MINCHO}" font-size="78" font-weight="600" fill="${ink}" writing-mode="vertical-rl" letter-spacing="6">${escapeXml(title)}</text>
  ${volume ? `<text x="600" y="950" text-anchor="end" font-family="${GOTHIC}" font-size="64" font-weight="700" fill="${ink}">${escapeXml(volume)}</text>` : ""}
</svg>`;
  return toDataUrl(svg);
}

const BALLOON_WORDS = [
  "……",
  "灯りが",
  "見えた",
  "おーい",
  "今夜は",
  "嵐だ",
  "大丈夫",
  "行こう",
  "船だ!",
  "急いで",
  "鐘を",
  "鳴らせ",
  "ミナト",
  "ほら",
];

/** 架空の漫画のページ（コマ割りと吹き出し、下にページ番号） */
export function page(n: number): string {
  const layouts: [number, number, number, number][][] = [
    [
      [40, 40, 620, 360],
      [40, 420, 300, 520],
      [360, 420, 300, 520],
    ],
    [
      [40, 40, 300, 440],
      [360, 40, 300, 440],
      [40, 500, 620, 440],
    ],
    [
      [40, 40, 620, 280],
      [40, 340, 620, 280],
      [40, 640, 620, 300],
    ],
  ];
  const panels = layouts[n % layouts.length];
  const body = panels
    .map(([x, y, w, h], i) => {
      const word = BALLOON_WORDS[(n * 3 + i) % BALLOON_WORDS.length];
      // 3 コマに 1 つは、夜の場面として地を灰色にする
      const ground = (n + i) % 3 === 0 ? "#cfd3d6" : "#fff";
      const cx = x + w * (i % 2 === 0 ? 0.68 : 0.32);
      const cy = y + h * 0.3;
      const figureX = x + w * (i % 2 === 0 ? 0.3 : 0.7);
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ground}" stroke="#1a1a1a" stroke-width="5"/>
        <circle cx="${figureX}" cy="${y + h * 0.62}" r="${Math.min(w, h) * 0.16}" fill="none" stroke="#1a1a1a" stroke-width="4"/>
        <path d="M${figureX - Math.min(w, h) * 0.25} ${y + h - 6} Q${figureX} ${y + h * 0.7} ${figureX + Math.min(w, h) * 0.25} ${y + h - 6}" fill="#d9d9d9" stroke="#1a1a1a" stroke-width="4"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${Math.min(w * 0.22, 90)}" ry="${Math.min(h * 0.18, 70)}" fill="#fff" stroke="#1a1a1a" stroke-width="3"/>
        <text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="middle" font-family="${GOTHIC}" font-size="30" fill="#1a1a1a">${word}</text>`;
    })
    .join("\n");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_WIDTH}" height="${PAGE_HEIGHT}" viewBox="0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}">
  <rect width="100%" height="100%" fill="#fbfaf6"/>
  ${body}
  <text x="350" y="978" text-anchor="middle" font-family="${GOTHIC}" font-size="22" fill="#555">${n + 1}</text>
</svg>`;
  return toDataUrl(svg);
}
