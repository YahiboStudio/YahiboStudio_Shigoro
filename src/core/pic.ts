// 映像に合わせて作曲するための計算：カットの並び・マーカー・テンポ合わせ
/** 時刻 s〜e（秒）に出す素材。t は [時刻, 素材の秒] の組（速さを変えた所は折れ線）。g は音量（倍率。0 なら鳴らさない） */
export interface Cut { m: string; k: 'v' | 'a' | 'i'; s: number; e: number; t: [number, number][]; g: number }
export interface Pic {
  /** Matsuko Editor のプロジェクト（ブラウザ版はデータベースの名前、デスクトップ版は場所）。手元のファイルなら空 */
  pj: string; name: string; d: number;
  /** 曲の頭の、映像の時刻（秒） */
  at: number;
  /** 前にあるものほど手前 */
  cuts: Cut[]; marks: { t: number; name: string }[];
  /** 素材の ID → デスクトップ版の場所 */
  files?: Record<string, string>;
}
const num = (x: unknown, d = 0): number => (typeof x === 'number' && isFinite(x) ? x : d);
/** 受け取ったものを確かめる。使えなければ null */
export function parsePic(x: unknown): Pic | null {
  const o = x as Partial<Pic> | null; if (!o || typeof o !== 'object' || !Array.isArray(o.cuts)) return null;
  const cuts = o.cuts.filter((c) => c && typeof c.m === 'string' && 'vai'.includes(c.k) && num(c.e) > num(c.s) && Array.isArray(c.t) && c.t.length > 0).map((c) => ({ m: c.m, k: c.k, s: num(c.s), e: num(c.e), t: c.t.map((p) => [num(p[0]), num(p[1])] as [number, number]), g: Math.max(0, num(c.g)) }));
  const d = Math.max(num(o.d), ...cuts.map((c) => c.e)); if (!(d > 0)) return null;
  const f = o.files && typeof o.files === 'object' ? Object.fromEntries(Object.entries(o.files).filter(([, v]) => typeof v === 'string')) : undefined;
  return { pj: String(o.pj || ''), name: String(o.name || '映像'), d, at: num(o.at), cuts, marks: (Array.isArray(o.marks) ? o.marks : []).filter((m) => m && isFinite(m.t)).map((m) => ({ t: m.t, name: String(m.name || '') })).sort((a, b) => a.t - b.t), ...(f ? { files: f } : {}) };
}
/** 時刻 t の、素材の中の秒 */
export function srcAt(c: Cut, t: number): number {
  const P = c.t; if (P.length < 2) return P[0][1] + t - P[0][0];
  let i = 1; while (i < P.length - 1 && t > P[i][0]) i++;
  const [a, x] = P[i - 1], [b, y] = P[i]; return b > a ? x + ((y - x) * (t - a)) / (b - a) : y;
}
/** 時刻 t の速さ（倍） */
export const rateAt = (c: Cut, t: number): number => (srcAt(c, t + 0.05) - srcAt(c, t - 0.05)) / 0.1;
/** 時刻 t に見えているカット */
export const seenAt = (L: Cut[], t: number): Cut | null => L.find((c) => c.k !== 'a' && t >= c.s && t < c.e) || null;
/** カットの変わり目の時刻 */
export function edges(L: Cut[]): number[] {
  const v = L.filter((c) => c.k !== 'a'), T = [...new Set(v.flatMap((c) => [c.s, c.e]).map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  return T.filter((t) => seenAt(v, t + 1e-4) !== seenAt(v, t - 1e-3));
}
/** sec 秒がちょうど n 小節になるテンポを、今のテンポに近い順に返す */
export function fitTempo(sec: number, bpm: number, bar: number): { bars: number; bpm: number }[] {
  if (!(sec > 0)) return []; const near = (sec * bpm) / 60 / bar, out: { bars: number; bpm: number }[] = [];
  for (let n = Math.max(1, Math.floor(near) - 8); n <= near + 9; n++) { const q = (n * bar * 60) / sec; if (q >= 20 && q <= 400) out.push({ bars: n, bpm: Math.round(q * 100) / 100 }); }
  return out.sort((a, b) => Math.abs(Math.log(a.bpm / bpm)) - Math.abs(Math.log(b.bpm / bpm))).slice(0, 6);
}
