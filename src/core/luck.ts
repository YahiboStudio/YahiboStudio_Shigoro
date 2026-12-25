// さいころ・ルーレット・スロット・ポーカーの計算。どれも普通のノートと区間を作る。
// 乱数は番号（seed）から決まり、同じ番号・同じ設定なら、いつも同じ結果になる
import { COLORS, clamp, newFx, newTrack, r5, uid, type Clip, type Fx, type Note, type Song, type Track } from './model';
import { carve, sortNotes } from './edit';
import { barLen } from './time';
import { isDrum, type Inst } from './synth';
import { bassPitch, chordOf, mod, pcs, safe, shift, stepAt, voicing, type Chord, type Key, type Step } from './theory';

export type Role = 'drums' | 'bass' | 'chord' | 'mel';
/** 曲に入れるひとまとまり：at・len は拍（入れる位置から） */
export interface Part { role: Role; at: number; len: number; notes: Note[] }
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

/* ---------- スロットの型 ---------- */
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
export function drums(d: Record<string, string>, len: number, bar: number, cx: number, v = 1): Note[] {
  const out: Note[] = [];
  for (const k in d) each16(len, bar, (t, i) => { const c = d[k][i % 16], a = c === 'X' ? 112 : c === 'x' ? 88 : c === 'o' && cx >= 40 ? 62 : c === '+' && cx >= 70 ? 56 : 0; if (a) out.push({ p: DR[k], t, d: 0.25, v: Math.round(a * v) }); });
  return out;
}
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
export interface Slot { r: number[]; lock: boolean[]; fam: number; cx: number; swing: number; bars: number; fill: boolean; stab: boolean; seed: number }
export function spinSlot(s: Slot, seed: number): Slot { const W = STYLES.map((x) => (s.fam < 0 || x.g === s.fam ? 1 : 0)); return { ...s, seed, r: s.r.map((x, i) => (s.lock[i] ? x : pick(W, rng(seed, i)()))) }; }
export const slotHit = (s: Slot): string => (s.r[0] === s.r[1] && s.r[1] === s.r[2] ? `3 つとも${STYLES[s.r[0]].n}` : s.r.every((x) => STYLES[x].g === STYLES[s.r[0]].g) ? `3 つとも${FAM[STYLES[s.r[0]].g]}系` : '');
export function slotParts(s: Slot, P: Step[], bar: number): Part[] {
  const len = s.bars * bar, f: Feel = { swing: s.swing, hum: 12, acc: 20 };
  const L: [Role, Note[]][] = [['drums', drums(STYLES[s.r[0]].d, len, bar, s.cx)], ['bass', bassLine(P, STYLES[s.r[1]].b, len, bar, Math.max(0, s.cx - 45) / 55, s.seed)], ['chord', comp(P, STYLES[s.r[2]].c, len, bar)]];
  return L.map(([role, N], i) => { let n = N; if (s.fill && !i) n = fill(n, len, bar, s.seed); if (s.stab && len > 2) n = stab(n, role, len); return { role, at: 0, len, notes: feel(n, f, s.seed + i, len) }; });
}

/* ---------- ルーレット ---------- */
export interface Ring { p: number; n: number; hits: boolean[]; rot: number; lock: boolean }
/** par：輪の 1 周をそろえる（false なら 1 マスの長さをそろえ、少しずつずれる）・grid 1 マスの拍 */
export interface Wheel { rings: Ring[]; par: boolean; grid: number; bars: number; swing: number; hum: number; acc: number; seed: number }
/** k 個の印を n 個のポケットに、できるだけ均等に置く */
export const euclid = (k: number, n: number): boolean[] => Array.from({ length: n }, (_, i) => (i * k) % n < k);
export const hitAt = (r: Ring, i: number): boolean => r.hits[mod(i - r.rot, r.n)];
export const marks = (r: Ring): number => r.hits.filter(Boolean).length;
export function resize(r: Ring, n: number): void { const k = marks(r); r.hits = euclid(Math.max(k ? 1 : 0, Math.min(n, Math.round((k * n) / r.n))), n); r.n = n; r.rot = mod(r.rot, n); }
const DENS: Record<number, [number, number]> = { 36: [0.18, 0.34], 38: [0.1, 0.2], 39: [0.1, 0.2], 37: [0.15, 0.4], 42: [0.45, 0.9], 46: [0.1, 0.3], 51: [0.3, 0.6], 70: [0.5, 1], 54: [0.25, 0.5] };
export function spinWheel(w: Wheel, seed: number): Wheel {
  return { ...w, seed, rings: w.rings.map((r, i) => {
    if (r.lock) return r; const q = rng(seed, i), [a, b] = DENS[r.p] || [0.12, 0.35], k = clamp(Math.round(r.n * (a + (b - a) * q())), 1, r.n), x = q();
    // キックは頭に、スネアは 2 拍目に置くことを多くする
    const rot = r.p === 36 ? (x < 0.7 ? 0 : Math.floor(q() * r.n)) : (r.p === 38 || r.p === 39) && x < 0.65 ? Math.round(1 / w.grid) % r.n : Math.floor(q() * r.n);
    return { ...r, hits: euclid(k, r.n), rot };
  }) };
}
/** 輪の 1 マスの長さ（拍） */
export const pocket = (w: Wheel, r: Ring, bar: number): number => (w.par ? bar / r.n : w.grid);
export function wheelParts(w: Wheel, bar: number): Part[] {
  const len = w.bars * bar, L: Note[] = [];
  for (const r of w.rings) { const st = pocket(w, r, bar); for (let i = 0; i * st < len - 1e-6; i++) if (hitAt(r, i)) L.push({ p: r.p, t: r5(i * st), d: r5(Math.min(0.25, st)), v: r.p === 36 || r.p === 38 ? 108 : 86 }); }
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
export interface ChordSet { d: Dice; mood: number; odd: number; rich: number; clen: number; style: number; bass: boolean; up: boolean; pedal: boolean; stop: boolean }
export const CSTYLE: [string, string, string][] = [['白玉', 'X---------------', '0---------------'], ['刻み', 'X-x-X-x-X-x-X-x-', '0-0-0-0-0-0-0-0-'], ['裏打ち', '..X...X...X...X.', '0---0---0---0---'], ['アルペジオ', '0-1-2-3-2-1-2-1-', '0-------5-------']];
export const chordList = (c: ChordSet, k: Key): Chord[] => c.d.f.map((f, i) => chordOf(f, k, c.rich, c.d.x[i] < (c.odd / 100) * 0.55));
export const chordSteps = (c: ChordSet, k: Key, bar: number): Step[] => { const w = bar * [0.5, 1, 2][c.clen]; return chordList(c, k).map((x, i) => ({ c: x, at: i * w, len: w })); };
export function chordParts(c: ChordSet, k: Key, bar: number): Part[] {
  let P = chordSteps(c, k, bar), len = P.reduce((m, x) => m + x.len, 0); const [, a, b] = CSTYLE[c.style], ped = c.pedal ? k.root : -1;
  // 転調：同じ進行を、全音上でもう 1 回
  const one = len; if (c.up) { P = [...P, ...P.map((x) => ({ ...x, c: shift(x.c, 2), at: x.at + one }))]; len *= 2; }
  let ch = comp(P, a, len, bar), bs = c.bass ? bassLine(P, b, len, bar, 0, 0, ped).map((n) => (c.up && ped >= 0 && n.t >= one ? { ...n, p: n.p + 2 } : n)) : [];
  // ブレイク：最後の 1 拍を休みにする
  if (c.stop) { const cut = (L: Note[]) => L.filter((n) => n.t < len - 1 - 1e-6).map((n) => ({ ...n, d: r5(Math.min(n.d, len - 1 - n.t)) })); ch = cut(ch); bs = cut(bs); }
  const f: Feel = { swing: 50, hum: 10, acc: 0 }; return [{ role: 'chord', at: 0, len, notes: feel(ch, f, c.d.seed, len) }, ...(c.bass ? [{ role: 'bass' as Role, at: 0, len, notes: feel(bs, f, c.d.seed + 1, len) }] : [])];
}

/* ---------- さいころ：メロディー ---------- */
export interface MelSet { d: Dice; dens: number; reg: number; rep: number }
export const SHAPE = ['同じ高さ', '上がる', '下がる', '山なり', '谷なり', '跳ねる'];
const CURVE: ((u: number, i: number) => number)[] = [() => 0, (u) => -4 + 9 * u, (u) => 5 - 9 * u, (u) => -3 + 9 * Math.sin(Math.PI * u), (u) => 4 - 8 * Math.sin(Math.PI * u), (u, i) => (i % 2 ? 6 : -3) + 2 * u];
export function melody(m: MelSet, P: Step[], k: Key, bar: number): Note[] {
  const out: Note[] = [], n8 = Math.max(2, Math.round(bar * 2)), N = m.d.f.length; let prev = m.reg;
  for (let b = 0; b < N; b++) {
    // 繰り返しが多いほど、1・3 小節目と 2・4 小節目のリズムがそろう
    const g = rng(m.d.seed, 40 + (rng(m.d.seed, 90 + b)() * 100 < m.rep ? b % 2 : b)), last = b === N - 1, T: number[] = [0];
    for (let i = 1; i < n8 * 2; i++) { const s = i % 2 ? 0.16 : i % 4 === 0 ? 1.15 : 0.75, x = g(); if ((!last || i < n8 * 1.5) && x < s * (0.15 + (m.dens / 100) * 0.95)) T.push(i * 0.25); }
    if (g() < 0.2 && T.length > 2) T.shift();
    T.forEach((t, i) => {
      const at = b * bar + t, end = i + 1 < T.length ? T[i + 1] : bar, s = stepAt(P, at), strong = mod(t, 1) < 1e-6 || i === T.length - 1, A = strong ? pcs(s.c) : safe(s.c, k), want = m.reg + CURVE[m.d.f[b] - 1](t / bar, i); let p = -1, bs = 1e9;
      for (let q = m.reg - 12; q <= m.reg + 13; q++) if (A.includes(q % 12)) { const c = Math.abs(q - want) + Math.max(0, Math.abs(q - prev) - 7) * 0.8 + (q === prev && m.d.f[b] !== 1 ? 1.2 : 0); if (c < bs) { bs = c; p = q; } }
      const next = P.find((x) => x.at > at + 1e-6)?.at ?? Infinity, d = Math.min(end - t, 2, pcs(stepAt(P, Math.min(at + end - t, N * bar - 0.01)).c).includes(p % 12) ? Infinity : next - at);
      prev = p; out.push({ p, t: r5(at), d: r5(Math.max(0.1, d * (d > 0.3 ? 0.94 : 0.85))), v: strong ? 100 : 86 });
    });
  }
  return feel(out, { swing: 50, hum: 12, acc: 10 }, m.d.seed, N * bar);
}

/* ---------- さいころ：リズム ---------- */
export const BEAT: [string, string, string[]][] = [
  ['キック', 'k', ['X.......X.......', 'X...X...X...X...', 'X.....x.X.....x.', 'X..x..x...x.....', 'X.....x...x..x..', 'X..xX..x..x.X...']],
  ['スネア', 's', ['........X.......', '....X.......X...', '....X.......X..x', '....X..x.x..X...', '...X..X...X..X..', '....X..x....X.xx']],
  ['ハイハット', 'h', ['x...x...x...x...', 'x.x.x.x.x.x.x.x.', '..X...X...X...X.', 'xxxxxxxxxxxxxxxx', 'x..x..x.x..x..x.', 'x.xxx.x.x.xxx.xx']],
];
export interface BeatSet { d: Dice; bars: number; swing: number; hum: number; acc: number }
export function beatParts(s: BeatSet, bar: number): Part[] {
  const len = s.bars * bar, P: Record<string, string> = {}; BEAT.forEach(([, k, L], i) => { P[k] = L[s.d.f[i] - 1]; });
  let n = drums(P, len, bar, 100); if (s.d.f[3] > 1) n = fill(n, len, bar, s.d.f[3] - 2);
  return [{ role: 'drums', at: 0, len, notes: feel(n, s, s.d.seed, len) }];
}

/* ---------- さいころ：音色 ---------- */
const INS: Record<'drums' | 'bass' | 'chord' | 'mel', string[]> = { drums: Array(6).fill('drums'), bass: ['bass', 'sbass', 'bass', 'sbass', 'organ', 'guitar'], chord: ['piano', 'epiano', 'pad', 'organ', 'strings', 'guitar'], mel: ['lead', 'flute', 'bell', 'mallet', 'brass', 'guitar'] };
export const ENV: [string, number, number][] = [['そのまま', 0, 0], ['短い', 0.002, 0.05], ['少し短い', 0.004, 0.15], ['やわらかい', 0.06, 0.5], ['長い', 0.02, 1.4], ['ゆっくり', 0.4, 1.8]];
type FX1 = [string, string, Record<string, number>];
export const SPACE: FX1[] = [['なし', '', {}], ['ルーム', 'rev', { ty: 0, dc: 0.6, mx: 22 }], ['ホール', 'rev', { ty: 1, dc: 2.6, mx: 28 }], ['プレート', 'rev', { ty: 2, dc: 1.6, mx: 26 }], ['ディレイ', 'dly', { sy: 5, fb: 35, mx: 24 }], ['左右のディレイ', 'dly', { sy: 6, fb: 45, pp: 1, mx: 26 }]];
export const TINT: FX1[] = [['なし', '', {}], ['コーラス', 'cho', { mx: 40 }], ['フェイザー', 'phas', { sy: 1, mx: 45 }], ['サチュレーター', 'sat', { dr: 12 }], ['揺れるフィルター', 'filt', { f: 1400, dp: 1.4, sy: 4, q: 35 }], ['ビットクラッシャー', 'crush', { bt: 7, sr: 9000, mx: 60 }]];
export function soundOf(f: number[], role: Role, inst: Inst): { inst: Inst; fx: Fx[] } {
  const k = INS[role][f[0] - 1], [, a, r] = ENV[f[1] - 1], n: Inst = { k }; if (inst.oct) n.oct = inst.oct; if (a && role !== 'drums') { n.a = a; n.r = r; }
  const mk = ([, q, p]: FX1): Fx[] => { if (!q) return []; const x = newFx(q); x.p = { ...x.p, ...p }; x.by = 'dice'; return [x]; }; return { inst: n, fx: [...mk(TINT[f[3] - 1]), ...mk(SPACE[f[2] - 1])] };
}
/** 前にさいころで足したエフェクトだけを入れ替える。自分で足したものは残す */
export function putSound(t: Track, f: number[]): void { const s = soundOf(f, roleOf(t), t.inst); t.inst = s.inst; t.fx = [...t.fx.filter((x) => x.by !== 'dice'), ...s.fx]; }

/* ---------- さいころ：少し変える ---------- */
export const NUDGE = ['高さ', 'リズム', '強さ', '数'];
/** 目が大きいほど、多くの音を変える（1 は変えない） */
export function nudge(c: Clip, d: Dice, amt: number, k: Key, drum: boolean): Note[] {
  const [a, b, v, n] = d.f.map((f) => ((f - 1) / 5) * (amt / 100)), S = safe(chordOf(1, k), k), out: Note[] = [];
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
export interface Poker { c: Card[]; lock: boolean[]; form: number; bars: number; depth: number; old: boolean; seed: number; pure: boolean }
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
export function pokerParts(p: Poker, s: Song, P: (len: number, at: number) => Step[], slot: Slot, mel: MelSet): { parts: Part[]; secs: Sec[] } {
  const bar = barLen(s.sig), parts: Part[] = [], secs: Sec[] = []; let at = 0;
  split(p.form, p.bars).forEach((bars, i) => {
    const c = p.c[i], e = energy(c, p.depth), len = bars * bar, v = 0.62 + 0.48 * e, st = P(len, at); secs.push({ name: FORMS[p.form][1][i], at, len });
    for (const role of SUIT[c.s][1]) {
      let L: Note[] | null = p.old ? looped(s, role, len) : null;
      // 数字が同じなら、乱数の番号も同じ：同じ演奏になる
      if (!L) {
        const sd = p.seed + c.r * 101;
        if (role === 'drums') { L = drums(STYLES[slot.r[0]].d, len, bar, e * 100); L = fill(L, len, bar, sd); }
        else if (role === 'bass') L = bassLine(st, STYLES[slot.r[1]].b, len, bar, Math.max(0, e - 0.5) * 1.4, sd);
        else if (role === 'chord') L = comp(st, e < 0.35 ? 'X---------------' : STYLES[slot.r[2]].c, len, bar);
        else { const D = rollPlain({ ...newDice(Math.min(4, bars)) }, sd); L = []; const one = melody({ ...mel, d: D, dens: 20 + e * 60, reg: mel.reg + (e > 0.75 ? 4 : 0) }, st, s.key, bar), w = D.f.length * bar; for (let o = 0; o < len - 1e-6; o += w) { const Q = st.map((x) => ({ ...x, at: x.at - o })); L.push(...(o ? melody({ ...mel, d: D, dens: 20 + e * 60, reg: mel.reg + (e > 0.75 ? 4 : 0) }, Q, s.key, bar) : one).map((n) => ({ ...n, t: r5(n.t + o) })).filter((n) => n.t < len)); } }
        L = feel(L, { swing: slot.swing, hum: 12, acc: 20 }, sd + role.length, len);
      }
      if (role === 'drums' && e > 0.6) L = [...L, { p: 49, t: 0, d: 0.5, v: 104 }];
      parts.push({ role, at, len, notes: sortNotes(L.map((n) => ({ ...n, d: r5(Math.min(n.d, len - n.t)), v: Math.round(clamp(n.v * v, 1, 127)) }))) });
    }
    at += len;
  });
  return { parts, secs };
}
/** 役割のトラックの最初のクリップを、len 拍まで繰り返す */
function looped(s: Song, role: Role, len: number): Note[] | null {
  const c = roleTrack(s, role)?.clips.find((x) => x.notes.length); if (!c) return null; const out: Note[] = [];
  for (let o = 0; o < len - 1e-6; o += c.len) for (const n of c.notes) { const a = n.t - c.off; if (a < 0 || a >= c.len || o + a >= len) continue; out.push({ p: n.p, t: r5(o + a), d: r5(Math.min(n.d, c.len - a, len - o - a)), v: n.v }); }
  return out;
}

/* ---------- 曲に入れる ---------- */
/** トラックの役割。名前と音源から決める */
export function roleOf(t: Track): Role { return isDrum(t.inst) ? 'drums' : /bass/.test(t.inst.k) || /ベース/.test(t.name) ? 'bass' : /メロ|リード/.test(t.name) || (!/コード/.test(t.name) && /lead|flute|bell|mallet|brass/.test(t.inst.k)) ? 'mel' : 'chord'; }
export const roleTrack = (s: Song, r: Role, id = ''): Track | undefined => s.tracks.find((t) => t.id === id) || s.tracks.find((t) => roleOf(t) === r);
/** s を書き換えて、at 拍から parts を置く。重なる所は置き換える。足りないトラックは作る */
export function apply(s: Song, at: number, parts: Part[], to: Partial<Record<Role, string>> = {}, secs: Sec[] = []): { clips: string[]; tracks: string[] } {
  const clips: string[] = [], tracks: string[] = [];
  for (const p of parts) {
    let t = roleTrack(s, p.role, to[p.role]); if (!t) { t = newTrack({ drums: 'drums', bass: 'bass', chord: 'piano', mel: 'lead' }[p.role], ROLE[p.role], s.tracks.length % COLORS.length); s.tracks.push(t); }
    const c: Clip = { id: uid(), at: r5(at + p.at), len: r5(p.len), off: 0, notes: p.notes.map((n) => ({ ...n })) }; t.clips.push(c); carve(t, [c]); clips.push(c.id); if (!tracks.includes(t.id)) tracks.push(t.id);
  }
  if (secs.length) {
    const a = at, z = at + secs.reduce((m, x) => Math.max(m, x.at + x.len), 0), o: Song['sections'] = [];
    for (const x of s.sections) { const e = x.at + x.len; if (x.at < a - 1e-6) o.push({ ...x, len: r5(Math.min(e, a) - x.at) }); if (e > z + 1e-6) { const b = Math.max(x.at, z); o.push({ ...x, id: x.at < a - 1e-6 ? uid() : x.id, at: b, len: r5(e - b) }); } }
    s.sections = [...o, ...secs.map((x) => ({ id: uid(), name: x.name, at: r5(a + x.at), len: r5(x.len) }))].sort((x, y) => x.at - y.at);
  }
  return { clips, tracks };
}
