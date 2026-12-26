// 役割：さいころ＝コードとベース・ルーレット＝ドラム・スロット＝メロディー・ポーカー＝構成。どれも普通のノートと区間を作る。
// 乱数は番号（seed）から決まり、同じ番号・同じ設定なら、いつも同じ結果になる
import { COLORS, clamp, newFx, newTrack, r5, uid, type Clip, type Fx, type Note, type Song, type Track } from './model';
import { carve, sortNotes } from './edit';
import { withScale } from './scale';
import { isDrum, type Inst } from './inst';
import { kitInst, synInst } from './presets';
import { bassPitch, chordOf, mod, scale, shift, stepAt, tones, voicing, type Chord, type Key, type Step } from './theory';

export type Role = 'drums' | 'bass' | 'chord' | 'mel';
/** 曲に入れるひとまとまり：at・len は拍（入れる位置から） */
export interface Part { role: Role; at: number; len: number; notes: Note[]; tr?: string }
export const ROLE: Record<Role, string> = { drums: 'ドラム', bass: 'ベース', chord: 'コード', mel: 'メロディー' };

/* ---------- 乱数 ---------- */
export const SEEDS = 1e7;
export function rng(seed: number, ...salt: number[]): () => number {
  let a = seed | 0; for (const x of salt) a = Math.imul(a ^ (x + 0x9e3779b9), 0x85ebca6b) ^ (a >>> 13);
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** 重みに合わせて 1 つ選ぶ（番号） */
export function pick(w: number[], x: number): number { let s = w.reduce((a, b) => a + b, 0) * x; for (let i = 0; i < w.length; i++) { s -= w[i]; if (s < 0) return i; } return w.length - 1; }
export const seedText = (n: number): string => { const s = String(n).padStart(7, '0'); return s.slice(0, 4) + ' ' + s.slice(4); };

/* ---------- ノリ・ばらつき・強弱 ---------- */
export interface Feel { swing: number; hum: number; acc: number }
/** 16 分の裏を後ろにずらし、強さとタイミングを少し散らす */
export function feel(L: Note[], f: Feel, seed: number, len: number): Note[] {
  const r = rng(seed, 77);
  return sortNotes(L.map((n) => {
    const s = n.t / 0.25, odd = Math.abs(s - Math.round(s)) < 1e-3 && Math.round(s) % 2 === 1, beat = mod(n.t, 1) < 1e-3, a = r() - 0.5, b = r() - 0.5, k = f.hum / 100, ac = f.acc / 100;
    return { ...n, t: r5(clamp(n.t + (odd ? (f.swing / 100 - 0.5) * 0.5 : 0) + (n.t > 0 ? a * 0.08 * k : 0), 0, len - 0.01)), v: Math.round(clamp(n.v * (1 + (beat ? 0.12 : odd ? -0.45 : -0.15) * ac) + b * 34 * k, 1, 127)) };
  }));
}

/* ---------- 伴奏 ---------- */
/** 型（16 分ごとの文字）を len 拍まで並べる。拍子が違うときは、小節ごとに頭から */
function each16(len: number, bar: number, f: (t: number, i: number, b: number) => void): void { const n = Math.max(1, Math.round(bar * 4)); for (let b = 0; b * bar < len - 1e-6; b++) for (let i = 0; i < n; i++) { const t = b * bar + i * 0.25; if (t < len - 1e-6) f(t, i, b); } }
/** 弾き始めから次の文字までの長さ（- は伸ばす） */
function hold(pat: string, i: number, n: number): number { let d = 1; while (i + d < n && pat[(i + d) % 16] === '-') d++; return d * 0.25; }
/** X 弾く・x 弱く弾く・0〜4 分けて弾く・- 伸ばす・. 休み */
export function comp(P: Step[], pat: string, len: number, bar: number, v = 88): Note[] {
  const V = new Map<Step, number[]>(); let pv: number[] | null = null; for (const s of P) { pv = voicing(s.c, pv); V.set(s, pv); }
  const out: Note[] = [], n = Math.max(1, Math.round(bar * 4));
  const put = (t: number, d: number, ch: string, first: boolean) => { const s = stepAt(P, t), vo = V.get(s) as number[], e = s.at + s.len, dd = Math.min(d, e - t, len - t), L = /\d/.test(ch) ? [vo[+ch % vo.length] + (+ch >= vo.length ? 12 : 0)] : vo; for (const p of L) out.push({ p, t: r5(t), d: r5(Math.max(0.05, dd * (dd > 0.5 ? 0.97 : 0.9))), v: Math.round(ch === 'x' ? v * 0.72 : first ? v : v * 0.94) }); if (d > dd + 1e-6 && t + dd < len - 1e-6) put(t + dd, d - dd, ch, false); };
  each16(len, bar, (t, i) => { const c = pat[i % 16]; if (c !== '.' && c !== '-') put(t, hold(pat, i, n), c, i === 0); });
  return out;
}
/** 0 根音・3 三度・5 五度・8 オクターブ上・a 次のコードへの近づき */
export function bassLine(P: Step[], pat: string, len: number, bar: number, busy = 0, seed = 0, pedal = -1): Note[] {
  const out: Note[] = [], n = Math.max(1, Math.round(bar * 4)), r = rng(seed, 5);
  const put = (t: number, d: number, ch: string) => {
    const s = stepAt(P, t), e = s.at + s.len, dd = Math.min(d, e - t, len - t), root = bassPitch(pedal >= 0 ? pedal : s.c.root); let p = root;
    if (pedal < 0) { if (ch === '3') p += s.c.iv[1]; else if (ch === '5') p += s.c.iv[2]; else if (ch === 'a') { const q = bassPitch(stepAt(P, e >= len - 1e-6 ? 0 : e).c.root); p = q > root ? q - 1 : q + 1; if (Math.abs(p - root) < 1) p = root + 7; } }
    if (ch === '8') p += 12;
    out.push({ p, t: r5(t), d: r5(Math.max(0.05, dd * 0.92)), v: ch === '0' ? 104 : 92 }); if (d > dd + 1e-6 && t + dd < len - 1e-6) put(t + dd, d - dd, '0');
  };
  each16(len, bar, (t, i) => { const c = pat[i % 16], x = r(); if (c === '.') { if (i % 2 === 1 && x < busy * 0.35 && pat[(i + 1) % 16] !== '-') put(t, 0.25, '8'); } else if (c !== '-') put(t, hold(pat, i, n), c); });
  return out;
}

/* ---------- 型（ルーレットの輪・さいころの弾き方） ---------- */
const DR: Record<string, number> = { k: 36, s: 38, c: 39, r: 37, h: 42, o: 46, y: 51, b: 56, t: 54, m: 70, l: 41, g: 45, u: 48 };
/** ドラム：X 強い・x ふつう・o 複雑さ 40 % から・+ 複雑さ 70 % から */
export interface Style { n: string; g: 0 | 1 | 2; d: Record<string, string>; b: string; c: string }
export const FAM = ['ダンス', 'バンド', '静か'];
export const STYLES: Style[] = [
  { n: 'ハウス', g: 0, d: { k: 'X...X...X...X..+', c: '....X.......X...', o: '..x...x...x...x.', h: 'x..ox..ox..ox.+o', m: '++o+++o+++o+++o+' }, b: '..0-..0-..0-..5-', c: '..X...X..X....X.' },
  { n: 'テクノ', g: 0, d: { k: 'X...X...X...X...', o: '..X...X...X...X.', h: 'o.+oo.+oo.+oo.+o', c: '............o...', r: '...o..+..o....+.' }, b: '.000.000.000.080', c: 'x..x..x.x..x..x.' },
  { n: 'ディスコ', g: 0, d: { k: 'X...X...X...X...', s: '....X.......X...', o: '..x...x...x...x.', h: 'x.o.x.o.x.o.x.o.', t: '....o..+....o..+' }, b: '0.8.0.8.0.8.0.8.', c: '..x-..x-..x-..xx' },
  { n: 'トラップ', g: 0, d: { k: 'X.....x...X....+', c: '........X.......', h: 'x.x.x.xox.x.x+xo', o: '.............o..', r: '......+....o....' }, b: '0-----0---0-----', c: 'X---------------' },
  { n: 'ロック', g: 1, d: { k: 'X.....x.X.x....+', s: '....X..+....X..o', h: 'x.x.x.x.x.x.x.x.', o: '..............+.' }, b: '0.0.0.0.0.0.0.5.', c: 'X--.x-X---x-X---' },
  { n: 'ポップ', g: 1, d: { k: 'X......xX.....o.', s: '....X.......X...', h: 'x.x.x.x.x.x.x.x.', t: '..o...o...o...o.' }, b: '0--.0-0-0--.5-a-', c: 'X-----X-----X---' },
  { n: 'ファンク', g: 1, d: { k: 'X..x..x...x..o..', s: '....X..o.o..X..o', h: 'xoxoxoxoxoxoxoxo', o: '...........+....' }, b: '0..0..8.0.8..5a.', c: '..x..x....x..x.x' },
  { n: 'レゲエ', g: 1, d: { k: '........X.......', r: '........X.....+.', h: '..x...x...x...xo', s: '.............+..' }, b: '..0-0-..3-5-..0.', c: '....X.......X...' },
  { n: 'ボサノバ', g: 2, d: { k: 'X..ox...X..ox...', r: 'x..x..x...x..x..', h: 'x.x.x.x.x.x.x.x.', m: '+o+o+o+o+o+o+o+o' }, b: '0-----5-5-----0-', c: 'x-x-..x-..x-x-..' },
  { n: 'バラード', g: 2, d: { k: 'X.......x..o....', r: '....X.......X...', h: 'x.o.x.o.x.o.x.o.', y: '............+...' }, b: '0-------5---a---', c: '0-1-2-3-2-1-2-1-' },
  { n: 'ローファイ', g: 2, d: { k: 'X......o.xx.....', s: '....X.......X..+', h: 'x.x.xox.x.x.x.xo', m: '..+...+...+...+.' }, b: '0---..0---5-..a-', c: 'X------x--------' },
  { n: 'アンビエント', g: 2, d: { k: 'X...............', y: '....o.......o...', m: '..o...+...o...+.' }, b: '0---------------', c: 'X---------------' },
];
const FILLS = ['............s.ss', '........s.s.ssss', '........u.uug.ll', 's..s..s.ssssssss', '......s.u.g.l.l.', '........s.sus.gl'];
/** 最後の小節の後ろ半分を、おかずに差し替える */
export function fill(L: Note[], len: number, bar: number, k: number): Note[] {
  const pat = FILLS[mod(k, FILLS.length)], a = len - bar, from = a + pat.search(/\w/) * 0.25, n = Math.round(bar * 4), out = L.filter((x) => x.t < from - 1e-6 || x.p === 36);
  for (let i = 0; i < 16; i++) { const j = i - 16 + n; if (pat[i] !== '.' && j >= 0) out.push({ p: DR[pat[i]], t: r5(a + j * 0.25), d: 0.25, v: Math.min(122, 74 + i * 3) }); }
  return out.filter((x) => x.t < len);
}
/** 決め：最後の 2 拍を、全員で 1 回だけ鳴らして止める */
export function stab(L: Note[], role: Role, len: number): Note[] {
  const a = r5(len - 2), S = L.filter((x) => x.t < a - 1e-6).map((x) => ({ ...x, d: r5(Math.min(x.d, a - x.t)) }));
  if (role === 'drums') return [...S, { p: 36, t: a, d: 0.25, v: 120 }, { p: 38, t: a, d: 0.25, v: 116 }, { p: 49, t: a, d: 0.5, v: 112 }];
  const u = L.filter((x) => x.t < a + 0.5 && x.t + x.d > a - 0.25), P = [...new Set((u.length ? u : L.slice(-1)).map((x) => x.p))]; return [...S, ...P.map((p) => ({ p, t: a, d: 0.4, v: 114 }))];
}
/* ---------- ルーレット ---------- */
/** v：印ごとの強さ（型から作った輪だけ） */
export interface Ring { p: number; n: number; hits: boolean[]; rot: number; lock: boolean; v?: number[] }
/** par：輪の 1 周をそろえる（false なら 1 マスの長さをそろえ、少しずつずれる）・grid 1 マスの拍 */
export interface Wheel { rings: Ring[]; par: boolean; grid: number; bars: number; swing: number; hum: number; acc: number; seed: number; fill?: boolean; stab?: boolean }
/** k 個の印を n 個のポケットに、できるだけ均等に置く */
export const euclid = (k: number, n: number): boolean[] => Array.from({ length: n }, (_, i) => (i * k) % n < k);
export const hitAt = (r: Ring, i: number): boolean => r.hits[mod(i - r.rot, r.n)];
export const marks = (r: Ring): number => r.hits.filter(Boolean).length;
export function resize(r: Ring, n: number): void { const k = marks(r); r.hits = euclid(Math.max(k ? 1 : 0, Math.min(n, Math.round((k * n) / r.n))), n); r.n = n; r.rot = mod(r.rot, n); delete r.v; }
/** 型を輪にする。1 周は 1 小節 */
export function styleRings(i: number, bar: number): Ring[] {
  const n = Math.max(1, Math.round(bar * 4)); return Object.entries(STYLES[i].d).map(([k, p]) => { const c = Array.from({ length: n }, (_, j) => p[j % 16]); return { p: DR[k], n, hits: c.map((x) => /[Xxo]/.test(x)), rot: 0, lock: false, v: c.map((x) => (x === 'X' ? 112 : x === 'x' ? 88 : 62)) }; }).filter((r) => marks(r));
}
const DENS: Record<number, [number, number]> = { 36: [0.18, 0.34], 38: [0.1, 0.2], 39: [0.1, 0.2], 37: [0.15, 0.4], 42: [0.45, 0.9], 46: [0.1, 0.3], 51: [0.3, 0.6], 70: [0.5, 1], 54: [0.25, 0.5] };
export function spinWheel(w: Wheel, seed: number): Wheel {
  return { ...w, seed, rings: w.rings.map((r, i) => {
    if (r.lock) return r; const q = rng(seed, i), [a, b] = DENS[r.p] || [0.12, 0.35], k = clamp(Math.round(r.n * (a + (b - a) * q())), 1, r.n), x = q();
    // キックは頭に、スネアは 2 拍目に置くことを多くする
    const rot = r.p === 36 ? (x < 0.7 ? 0 : Math.floor(q() * r.n)) : (r.p === 38 || r.p === 39) && x < 0.65 ? Math.round(1 / w.grid) % r.n : Math.floor(q() * r.n);
    const o = { ...r, hits: euclid(k, r.n), rot }; delete o.v; return o;
  }) };
}
/** 輪の 1 マスの長さ（拍） */
export const pocket = (w: Wheel, r: Ring, bar: number): number => (w.par ? bar / r.n : w.grid);
export function wheelParts(w: Wheel, bar: number): Part[] {
  const len = w.bars * bar; let L: Note[] = [];
  for (const r of w.rings) { const st = pocket(w, r, bar); for (let i = 0; i * st < len - 1e-6; i++) if (hitAt(r, i)) L.push({ p: r.p, t: r5(i * st), d: r5(Math.min(0.25, st)), v: r.v?.[mod(i - r.rot, r.n)] ?? (r.p === 36 || r.p === 38 ? 108 : 86) }); }
  if (w.fill) L = fill(L, len, bar, w.seed); if (w.stab && len > 2) L = stab(L, 'drums', len);
  return [{ role: 'drums', at: 0, len, notes: feel(L, w, w.seed, len) }];
}

/* ---------- さいころ：コード ---------- */
export interface Dice { f: number[]; x: number[]; lock: boolean[]; seed: number; pure: boolean }
export const newDice = (n: number, f = 1): Dice => ({ f: Array(n).fill(f), x: Array(n).fill(1), lock: Array(n).fill(false), seed: 0, pure: false });
export const MOODS = ['明るい', '切ない', '緊張', '静か'];
const MOOD = [[1.5, 0.7, 0.4, 1.6, 1.5, 0.8], [0.6, 1.2, 1.3, 1.5, 0.8, 1.8], [0.5, 1.6, 1.2, 0.8, 1.8, 1], [1.8, 0.8, 0.8, 1.7, 0.5, 1.1]];
/** 前のコードから次のコードへの進みやすさ */
const NEXT = [[0.3, 1, 0.8, 1.6, 1.6, 1.6], [0.6, 0.15, 0.6, 0.7, 2.4, 0.6], [0.4, 0.7, 0.15, 1.9, 0.5, 2], [1.3, 1, 0.8, 0.2, 2.2, 0.9], [2, 0.3, 0.8, 0.9, 0.15, 1.9], [0.5, 1.6, 1, 2.2, 1.3, 0.15]];
export function rollChords(d: Dice, seed: number, mood: number, odd: number): Dice {
  const f = [...d.f], x = [...d.x], u = odd / 100;
  for (let i = 0; i < f.length; i++) { if (d.lock[i]) continue; const r = rng(seed, i), w = MOOD[mood].map((m, k) => { const a = m * (i ? NEXT[f[i - 1] - 1][k] : 1) * (d.lock[i + 1] ? NEXT[k][f[i + 1] - 1] : 1); return a * (1 - u * 0.7) + u * 0.7; }); f[i] = pick(w, r()) + 1; x[i] = r(); }
  return { ...d, f, x, seed, pure: !d.lock.some(Boolean) };
}
/** どの目も同じ確率で出る、ふつうのさいころ */
export const rollPlain = (d: Dice, seed: number): Dice => ({ ...d, seed, pure: !d.lock.some(Boolean), f: d.f.map((x, i) => (d.lock[i] ? x : 1 + Math.floor(rng(seed, i)() * 6))), x: d.x.map((x, i) => (d.lock[i] ? x : rng(seed, i, 9)())) });
export function yaku(f: number[]): string {
  const h = (L: number[]) => L.every((x) => f.includes(x)); if (h([4, 5, 6])) return 'シゴロ';
  if ([1, 2, 3, 4, 5, 6].some((x) => f.filter((y) => y === x).length >= 3)) return 'ゾロ目'; return h([1, 2, 3]) ? 'ヒフミ' : '';
}
export interface ChordSet { d: Dice; mood: number; odd: number; rich: number; clen: number; style: number; bst: number; bass: boolean; up: boolean; pedal: boolean; stop: boolean; stab: boolean }
export const CSTYLE: [string, string, string][] = [['白玉', 'X---------------', '0---------------'], ['刻み', 'X-x-X-x-X-x-X-x-', '0-0-0-0-0-0-0-0-'], ['裏打ち', '..X...X...X...X.', '0---0---0---0---'], ['アルペジオ', '0-1-2-3-2-1-2-1-', '0-------5-------'], ...STYLES.map((s) => [s.n, s.c, s.b] as [string, string, string])];
export const chordList = (c: ChordSet, k: Key): Chord[] => c.d.f.map((f, i) => chordOf(f, k, c.rich, c.d.x[i] < (c.odd / 100) * 0.55));
export const chordSteps = (c: ChordSet, k: Key, bar: number): Step[] => { const w = bar * [0.5, 1, 2][c.clen]; return chordList(c, k).map((x, i) => ({ c: x, at: i * w, len: w })); };
export function chordParts(c: ChordSet, k: Key, bar: number): Part[] {
  let P = chordSteps(c, k, bar), len = P.reduce((m, x) => m + x.len, 0); const a = CSTYLE[c.style][1], b = CSTYLE[c.bst < 0 ? c.style : c.bst][2], ped = c.pedal ? k.root : -1;
  // 転調：同じ進行を、全音上でもう 1 回
  const one = len; if (c.up) { P = [...P, ...P.map((x) => ({ ...x, c: shift(x.c, 2), at: x.at + one }))]; len *= 2; }
  let ch = comp(P, a, len, bar), bs = c.bass ? bassLine(P, b, len, bar, 0, 0, ped).map((n) => (c.up && ped >= 0 && n.t >= one ? { ...n, p: n.p + 2 } : n)) : [];
  // ブレイク：最後の 1 拍を休みにする
  if (c.stop) { const cut = (L: Note[]) => L.filter((n) => n.t < len - 1 - 1e-6).map((n) => ({ ...n, d: r5(Math.min(n.d, len - 1 - n.t)) })); ch = cut(ch); bs = cut(bs); }
  if (c.stab && len > 2) { ch = stab(ch, 'chord', len); if (bs.length) bs = stab(bs, 'bass', len); }
  const f: Feel = { swing: 50, hum: 10, acc: 0 }; return [{ role: 'chord', at: 0, len, notes: feel(ch, f, c.d.seed, len) }, ...(c.bass ? [{ role: 'bass' as Role, at: 0, len, notes: feel(bs, f, c.d.seed + 1, len) }] : [])];
}

/* ---------- スロット：メロディー ---------- */
/** リールの絵柄 = 1 小節の動き。r：16 分ごとの弾き始め（x）と伸ばし（-）・d：弾き始めごとの、スケールの何段目か */
export interface Motif { n: string; g: 0 | 1 | 2; r: string; d: number[] }
export const MFAM = ['なめらか', '跳ねる', '静か'];
export const MOTIFS: Motif[] = [
  { n: '上がる', g: 0, r: 'x-x-x---x-x-x---', d: [0, 1, 2, 1, 2, 4] },
  { n: '下がる', g: 0, r: 'x---x-x-x---x---', d: [5, 4, 3, 2, 0] },
  { n: '山', g: 0, r: 'x-x-x-x-x-x-x---', d: [0, 1, 2, 4, 3, 2, 1] },
  { n: '谷', g: 0, r: 'x---x-x-x---x-x-', d: [4, 2, 1, 0, 1, 3] },
  { n: 'ゆれる', g: 0, r: 'x---x---x-x-x---', d: [2, 3, 2, 1, 2] },
  { n: '先取り', g: 1, r: 'x--x--x---x-x---', d: [0, 1, 2, 4, 2] },
  { n: 'スキップ', g: 1, r: 'x--xx--xx--xx---', d: [0, 1, 2, 1, 2, 3, 4] },
  { n: '跳ぶ', g: 1, r: 'x-x-x---x-x-x---', d: [0, 4, 2, 1, 5, 3] },
  { n: '連打', g: 1, r: 'x-xxx-x-x-xxx---', d: [0, 0, 0, 0, 2, 1, 1, 1, 0] },
  { n: '伸ばす', g: 2, r: 'x-----------x---', d: [2, 1] },
  { n: 'ため', g: 2, r: '....x---x-x-x---', d: [2, 3, 2, 0] },
  { n: '問いかけ', g: 2, r: 'x---x---x-------', d: [0, 2, 4] },
  { n: '答え', g: 2, r: 'x-x-x-------....', d: [3, 2, 0] },
];
/** sc：メロディーのスケール（空なら曲と同じ）・end 最後の小節で落ち着かせる */
export interface Slot { r: number[]; lock: boolean[]; fam: number; dens: number; reg: number; rep: number; swing: number; bars: number; end: boolean; sc: string; notes: number[]; seed: number }
export const slotKey = (s: Slot, k: Key): Key => (s.sc ? withScale(k, s.sc, s.notes) : k);
/** 繰り返しが多いほど、前のリールと同じ絵柄が出やすい */
export function spinSlot(s: Slot, seed: number): Slot {
  const W = MOTIFS.map((x) => (s.fam < 0 || x.g === s.fam ? 1 : 0)), r = [...s.r];
  for (let i = 0; i < r.length; i++) { if (s.lock[i]) continue; const q = rng(seed, i), a = q(), b = q(), c = q(), j = i > 1 && b < 0.6 ? i - 2 : Math.floor(c * i); r[i] = i && a < s.rep / 100 && W[r[j]] ? r[j] : pick(W, q()); }
  return { ...s, seed, r };
}
/** 絵柄の並びを、出てきた順の番号にする（A A B A なら 0 0 1 0） */
export const formOf = (r: number[]): number[] => { const u = [...new Set(r)]; return r.map((x) => u.indexOf(x)); };
export function slotHit(s: Slot): { n: string; t: string } | null { const f = formOf(s.r), m = Math.max(...f.map((x) => f.filter((y) => y === x).length)); return m < 2 ? null : { n: f.map((x) => 'ABCD'[x]).join(''), t: `同じ動きが ${m} 回` }; }
export function slotParts(s: Slot, P: Step[], k: Key, bar: number): Part[] {
  const q = slotKey(s, k), S = scale(q), n = Math.max(1, Math.round(bar * 4)), len = s.bars * bar, out: Note[] = [], lad: number[] = [];
  for (let p = Math.max(0, s.reg - 28); p <= Math.min(127, s.reg + 28); p++) if (S.includes(p % 12)) lad.push(p);
  const near = (want: number, A: number[], no = -1): number => { let b = want, bs = 1e9; for (const p of lad) if (A.includes(p % 12)) { const c = Math.abs(p - want) + (p === no ? 2.5 : 0); if (c < bs) { bs = c; b = p; } } return b; };
  for (let b = 0; b < s.bars; b++) {
    const m = MOTIFS[s.r[b % s.r.length]]; let E: { i: number; d: number; g: number }[] = [], c = 0;
    for (let i = 0; i < n; i++) { if (i % 16 === 0) c = 0; if (m.r[i % 16] !== 'x') continue; const e = { i, d: hold(m.r, i, n) * 4, g: m.d[c++] }, l = E[E.length - 1]; if (l && ((i % 2 && s.dens < 35) || (i % 4 && s.dens < 15))) l.d = i + e.d - l.i; else E.push(e); }
    for (const lim of [65, 85]) if (s.dens >= lim) E = E.flatMap((e) => (e.d >= 4 ? [{ ...e, d: e.d / 2 }, { i: e.i + e.d / 2, d: e.d / 2, g: e.g + 1 }] : [e]));
    // 終わりの小節：前半だけ動いて、コードの根音に近い音で伸ばす
    const h = Math.ceil(n / 8) * 4, end = s.end && b === s.bars - 1 && h < n; if (end) E = [...E.filter((e) => e.i < h).map((e) => ({ ...e, d: Math.min(e.d, h - e.i) })), { i: h, d: n - h, g: 0 }];
    let prev = -1, pg = -99;
    E.forEach((e, x) => {
      const at = b * bar + e.i * 0.25, st = stepAt(P, at), T = tones(st.c, q), beat = Math.abs(e.i % 4) < 1e-6, fin = end && x === E.length - 1, base = lad.indexOf(near(s.reg - 3, T.strong));
      const want = lad[clamp(base + e.g, 0, lad.length - 1)], root = [st.c.root].filter((p) => S.includes(p)), p = fin ? near(s.reg - 2, root.length ? root : T.strong) : near(want, beat || e.d >= 4 ? T.strong : T.weak, e.g !== pg ? prev : -1);
      const nx = P.find((y) => y.at > at + 1e-6 && !tones(y.c, q).weak.includes(p % 12))?.at ?? Infinity, d = Math.min(e.d * 0.25, nx - at);
      prev = p; pg = e.g; out.push({ p, t: r5(at), d: r5(Math.max(0.1, d * (d > 0.3 ? 0.94 : 0.85))), v: beat ? 100 : e.i % 2 ? 78 : 88 });
    });
  }
  return [{ role: 'mel', at: 0, len, notes: feel(out, { swing: s.swing, hum: 12, acc: 10 }, s.seed, len) }];
}

/* ---------- 丁半：音色の案 ---------- */
/** 目ごとの音源。: のあとはシンセ・ドラムマシンのプリセット */
const INS: Record<'drums' | 'bass' | 'chord' | 'mel', string[]> = { drums: ['drums', 'kit:e808', 'kit:house', 'kit:hip', 'kit:lofi', 'kit:std'], bass: ['bass', 'sbass', 'synth:sub', 'synth:reese', 'synth:acid', 'synth:fmb'], chord: ['piano', 'epiano', 'synth:warm', 'synth:pluck', 'strings', 'synth:fmep'], mel: ['lead', 'flute', 'bell', 'synth:saw', 'synth:glass', 'synth:sq'] };
export const ENV: [string, number, number][] = [['そのまま', 0, 0], ['短い', 0.002, 0.05], ['少し短い', 0.004, 0.15], ['やわらかい', 0.06, 0.5], ['長い', 0.02, 1.4], ['ゆっくり', 0.4, 1.8]];
type FX1 = [string, string, Record<string, number>];
export const SPACE: FX1[] = [['なし', '', {}], ['ルーム', 'rev', { ty: 0, dc: 0.6, mx: 22 }], ['ホール', 'rev', { ty: 1, dc: 2.6, mx: 28 }], ['プレート', 'rev', { ty: 2, dc: 1.6, mx: 26 }], ['ディレイ', 'dly', { sy: 5, fb: 35, mx: 24 }], ['左右のディレイ', 'dly', { sy: 6, fb: 45, pp: 1, mx: 26 }]];
export const TINT: FX1[] = [['なし', '', {}], ['コーラス', 'cho', { mx: 40 }], ['フェイザー', 'phas', { sy: 1, mx: 45 }], ['サチュレーター', 'sat', { dr: 12 }], ['揺れるフィルター', 'filt', { f: 1400, dp: 1.4, sy: 4, q: 35 }], ['ビットクラッシャー', 'crush', { bt: 7, sr: 9000, mx: 60 }]];
export function soundOf(f: number[], role: Role, inst: Inst): { inst: Inst; fx: Fx[] } {
  const k = INS[role][f[0] - 1], [, a, r] = ENV[f[1] - 1], [q, id] = k.split(':'), n: Inst = q === 'synth' ? (synInst(id) as Inst) : q === 'kit' ? kitInst(id) : { k: q };
  if (q === 'synth') { if (inst.oct) n.p = { ...n.p, oc: clamp((n.p?.oc || 0) + inst.oct, -3, 3) }; if (a) n.p = { ...n.p, a: a * 1000, r: r * 1000 }; } else if (q !== 'kit') { if (inst.oct) n.oct = inst.oct; if (a && role !== 'drums') { n.a = a; n.r = r; } }
  const mk = ([, q, p]: FX1): Fx[] => { if (!q) return []; const x = newFx(q); x.p = { ...x.p, ...p }; x.by = 'dice'; return [x]; }; return { inst: n, fx: [...mk(TINT[f[3] - 1]), ...mk(SPACE[f[2] - 1])] };
}
/** 前に案として足したエフェクトだけを入れ替える。自分で足したものは残す */
export function putSound(t: Track, f: number[]): void { const s = soundOf(f, roleOf(t), t.inst); t.inst = s.inst; t.fx = [...t.fx.filter((x) => x.by !== 'dice'), ...s.fx]; }

/* ---------- ピアノロール：少し変える ---------- */
export const NUDGE = ['高さ', 'リズム', '強さ', '数'];
/** 目が大きいほど、多くの音を変える（1 は変えない） */
export function nudge(c: Clip, d: Dice, amt: number, k: Key, drum: boolean): Note[] {
  const [a, b, v, n] = d.f.map((f) => ((f - 1) / 5) * (amt / 100)), S = scale(k), out: Note[] = [];
  c.notes.forEach((x, i) => {
    const r = rng(d.seed, i), q = [r(), r(), r(), r(), r(), r(), r(), r()], y = { ...x };
    if (!drum && q[0] < a) { let p = x.p, s = q[1] < 0.5 ? -1 : 1, left = 1 + Math.floor(q[2] * 2); while (left && p > 12 && p < 115) { p += s; if (S.includes(p % 12)) left--; } y.p = p; }
    if (q[3] < b) y.t = r5(clamp(x.t + (q[4] < 0.5 ? -0.25 : 0.25), 0, Math.max(0, c.off + c.len - 0.25)));
    y.v = Math.round(clamp(x.v + (q[5] - 0.5) * 110 * v, 12, 127));
    if (q[6] < n * 0.45 && c.notes.length > 2 && i) return; out.push(y);
    if (q[6] > 1 - n * 0.45) { const t = r5(y.t + Math.max(0.25, y.d / 2)); if (t < c.off + c.len - 0.1) { if (!drum && y.d > 0.5) y.d = r5(y.d / 2); out.push({ ...y, t, d: r5(Math.min(y.d, 0.5)), v: Math.round(y.v * 0.8) }); } }
  });
  // 同じ高さの重なりをなくす
  sortNotes(out); return out.filter((x, i) => !out.some((y, j) => j < i && y.p === x.p && Math.abs(y.t - x.t) < 0.02));
}

/* ---------- ポーカー ---------- */
export interface Card { r: number; s: number }
/** s：0 スペード・1 ハート・2 ダイヤ・3 クラブ。r：2〜14（11 J・12 Q・13 K・14 A） */
export const SUIT: [string, Role[]][] = [['ドラム・ベース', ['drums', 'bass']], ['全部の楽器', ['drums', 'bass', 'chord', 'mel']], ['コード・メロディー', ['chord', 'mel']], ['コードだけ', ['chord']]];
export const RANK = (r: number): string => (r > 10 ? 'JQKA'[r - 11] : String(r));
export const FORMS: [string, string[], number[]][] = [['歌もの', ['イントロ', 'A メロ', 'B メロ', 'サビ', 'アウトロ'], [1, 2, 1, 2, 1]], ['BGM', ['イントロ', 'テーマ', '展開', 'テーマ', 'エンディング'], [1, 2, 2, 2, 1]], ['短い', ['導入', '本編', '展開', '山場', '締め'], [1, 1, 1, 1, 1]]];
export interface Poker { c: Card[]; lock: boolean[]; form: number; bars: number; depth: number; seed: number; pure: boolean }
export function deal(p: Poker, seed: number): Poker {
  const r = rng(seed, 3), keep = p.c.filter((_, i) => p.lock[i]).map((c) => c.s * 13 + c.r - 2), deck = Array.from({ length: 52 }, (_, i) => i).filter((x) => !keep.includes(x)); for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return { ...p, seed, pure: !p.lock.some(Boolean), c: p.c.map((c, i) => { if (p.lock[i]) return c; const x = deck.pop() as number; return { s: Math.floor(x / 13), r: (x % 13) + 2 }; }) };
}
export function hand(c: Card[]): { n: string; t: string } {
  const m = new Map<number, number>(); c.forEach((x) => m.set(x.r, (m.get(x.r) || 0) + 1)); const g = [...m.values()].sort((a, b) => b - a), fl = c.every((x) => x.s === c[0].s), R = c.map((x) => x.r).sort((a, b) => a - b), st = g.length === 5 && (R[4] - R[0] === 4 || R.join() === '2,3,4,5,14');
  const same = '同じ数字の区間は、同じ演奏になります', part = '編成がそろいます';
  if (fl && st) return { n: R[0] === 10 ? 'ロイヤルフラッシュ' : 'ストレートフラッシュ', t: part }; if (g[0] === 4) return { n: 'フォーカード', t: same }; if (g[0] === 3 && g[1] === 2) return { n: 'フルハウス', t: '3 回と 2 回の繰り返しになります' }; if (fl) return { n: 'フラッシュ', t: part };
  if (st) return { n: 'ストレート', t: c.every((x, i) => !i || x.r >= c[i - 1].r) ? 'だんだん盛り上がります' : '並べ替えると、だんだん盛り上がります' }; if (g[0] === 3) return { n: 'スリーカード', t: same }; if (g[1] === 2) return { n: 'ツーペア', t: same }; if (g[0] === 2) return { n: 'ワンペア', t: same }; return { n: '', t: '' };
}
/** 盛り上がり（0〜1）。起伏が小さいほど、真ん中に寄る */
export const energy = (c: Card, depth: number): number => clamp(0.55 + ((c.r - 2) / 12 - 0.5) * (depth / 100), 0, 1);
/** 区間ごとの小節数。全体を、きりのよい数に分ける */
export function split(form: number, bars: number): number[] {
  const W = FORMS[form][2], sum = W.reduce((a, b) => a + b, 0), u = bars >= sum * 4 ? 4 : bars >= sum * 2 ? 2 : 1, n = Math.max(5, Math.round(bars / u)), x = W.map((w) => (w * n) / sum), o = x.map((v) => Math.max(1, Math.floor(v)));
  while (o.reduce((a, b) => a + b, 0) < n) { let j = 0; x.forEach((v, i) => { if (v - o[i] > x[j] - o[j] + 1e-9) j = i; }); o[j]++; }
  while (o.reduce((a, b) => a + b, 0) > n) o[o.indexOf(Math.max(...o))]--;
  return o.map((v) => v * u);
}
export interface Sec { name: string; at: number; len: number }
/** 素材にするクリップ。トラックごとに、始まりの順 */
export interface Src { tr: string; role: Role; clips: { len: number; off: number; notes: Note[] }[] }
/** 複製した同じクリップは 1 つにする */
const uniq = <T,>(L: T[]): T[] => [...new Map(L.map((x) => [JSON.stringify(x), x])).values()];
export const gather = (s: Song): Src[] => s.tracks.map((t) => ({ tr: t.id, role: roleOf(t), clips: uniq(t.clips.filter((c) => c.notes.some((n) => n.t >= c.off - 1e-6 && n.t < c.off + c.len - 1e-6)).map((c) => ({ len: c.len, off: c.off, notes: c.notes.map((n) => ({ ...n })) }))) })).filter((x) => x.clips.length);
/** 今あるクリップを並べる。miss：区間ごとの、素材がない役割。数字が違う区間は、同じトラックの別のクリップを使う */
export function pokerParts(p: Poker, A: Src[], bar: number): { parts: Part[]; secs: Sec[]; miss: Role[][] } {
  const parts: Part[] = [], secs: Sec[] = [], miss: Role[][] = [], R = [...new Set(p.c.map((c) => c.r))]; let at = 0;
  split(p.form, p.bars).forEach((bars, i) => {
    const c = p.c[i], len = bars * bar, v = 0.62 + 0.48 * energy(c, p.depth), W = SUIT[c.s][1]; secs.push({ name: FORMS[p.form][1][i], at, len }); miss.push(W.filter((r) => !A.some((x) => x.role === r)));
    for (const x of A) if (W.includes(x.role)) { const notes = looped(x.clips[R.indexOf(c.r) % x.clips.length], len).map((n) => ({ ...n, v: Math.round(clamp(n.v * v, 1, 127)) })); if (notes.length) parts.push({ role: x.role, tr: x.tr, at, len, notes }); }
    at += len;
  });
  return { parts, secs, miss };
}
/** クリップを len 拍まで繰り返す */
function looped(c: Src['clips'][number], len: number): Note[] {
  const out: Note[] = []; for (let o = 0; o < len - 1e-6; o += c.len) for (const n of c.notes) { const a = n.t - c.off; if (a < -1e-6 || a >= c.len - 1e-6 || o + a >= len - 1e-6) continue; out.push({ ...n, t: r5(Math.max(0, o + a)), d: r5(Math.min(n.d, c.len - a, len - o - a)) }); }
  return sortNotes(out);
}

/* ---------- 曲に入れる ---------- */
/** トラックの役割。名前と音源から決める */
export function roleOf(t: Track): Role { return isDrum(t.inst) ? 'drums' : /bass/.test(t.inst.k) || t.inst.ro === 'bass' || /ベース/.test(t.name) ? 'bass' : /メロ|リード/.test(t.name) || (!/コード/.test(t.name) && (/lead|flute|bell|mallet|brass/.test(t.inst.k) || t.inst.ro === 'mel')) ? 'mel' : 'chord'; }
export const roleTrack = (s: Song, r: Role, id = ''): Track | undefined => s.tracks.find((t) => t.id === id) || s.tracks.find((t) => roleOf(t) === r);
/** s を書き換えて、at 拍から parts を置く。重なる所は置き換える。足りないトラックは作る */
export function apply(s: Song, at: number, parts: Part[], to: Partial<Record<Role, string>> = {}, secs: Sec[] = [], clear: string[] = []): { clips: string[]; tracks: string[] } {
  const clips: string[] = [], tracks: string[] = [];
  // 構成を並べ直すときは、鳴らさない区間に前のクリップが残らないように、範囲を空ける
  if (secs.length) for (const t of s.tracks) if (clear.includes(t.id)) carve(t, [{ id: '', at, len: secs.reduce((m, x) => Math.max(m, x.at + x.len), 0), off: 0, notes: [] }]);
  for (const p of parts) {
    let t = p.tr ? s.tracks.find((x) => x.id === p.tr) : roleTrack(s, p.role, to[p.role]); if (!t) { t = newTrack({ drums: 'drums', bass: 'bass', chord: 'piano', mel: 'lead' }[p.role], ROLE[p.role], s.tracks.length % COLORS.length); s.tracks.push(t); }
    const c: Clip = { id: uid(), at: r5(at + p.at), len: r5(p.len), off: 0, notes: p.notes.map((n) => ({ ...n })) }; t.clips.push(c); carve(t, [c]); clips.push(c.id); if (!tracks.includes(t.id)) tracks.push(t.id);
  }
  if (secs.length) {
    const a = at, z = at + secs.reduce((m, x) => Math.max(m, x.at + x.len), 0), o: Song['sections'] = [];
    for (const x of s.sections) { const e = x.at + x.len; if (x.at < a - 1e-6) o.push({ ...x, len: r5(Math.min(e, a) - x.at) }); if (e > z + 1e-6) { const b = Math.max(x.at, z); o.push({ ...x, id: x.at < a - 1e-6 ? uid() : x.id, at: b, len: r5(e - b) }); } }
    s.sections = [...o, ...secs.map((x) => ({ id: uid(), name: x.name, at: r5(a + x.at), len: r5(x.len) }))].sort((x, y) => x.at - y.at);
  }
  return { clips, tracks };
}
