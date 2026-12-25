// コードの計算：さいころの目からコードを作る・曲からコードを読み取る・弾きやすい並びにする
import type { Song } from './model';
import { NOTES } from './time';
import { MAJ, MIN, keyIv, type Key } from './scale';
import { events } from './mixdown';
import { isDrum } from './synth';

export type { Key };
/** face さいころの目（曲から読み取ったものは 0）・root 根音（0〜11）・iv 根音からの音程 */
export interface Chord { face: number; root: number; iv: number[] }
/** 曲の中のコード：at・len は拍（始まりからの位置） */
export interface Step { c: Chord; at: number; len: number }

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
/** メロディーに使うスケールの音（0〜11） */
export const scale = (k: Key): number[] => keyIv(k).map((x) => (x + k.root) % 12);
const third = (S: number[], d: number): string => [2, 4].map((i) => S[(d + i) % 7] + 12 * Math.floor((d + i) / 7) - S[d]).join();
/** コードを作る 7 音。7 音でないスケールや、3 度を重ねてもコードにならないカスタムは、近いメジャーかマイナーにする */
export function chordIv(k: Key): number[] { const S = keyIv(k); return S.length === 7 && S.every((_, d) => ['4,7', '3,7', '3,6', '4,8'].includes(third(S, d))) ? S : k.minor ? MIN : MAJ; }
/** 目 → 音階の何番目か（0 から）。暗く濁るコード（dim）になる目は、7 番目が使えれば 7 番目にする（マイナーの 2 など） */
export function degree(face: number, k: Key): number { const S = chordIv(k), f = (d: number) => third(S, d); return face > 1 && f(face - 1) === '3,6' && /,7$/.test(f(6)) ? 6 : face - 1; }
/** 意外なコード：目ごとの置き換え（キーの主音からの音程・コードの形） */
const ODD: Record<'maj' | 'min', [number, number[]][]> = {
  maj: [[10, [0, 4, 7]], [2, [0, 4, 7, 10]], [4, [0, 4, 7, 10]], [5, [0, 3, 7]], [7, [0, 5, 7]], [9, [0, 4, 7, 10]]],
  min: [[0, [0, 4, 7]], [1, [0, 4, 7]], [3, [0, 4, 7, 10]], [5, [0, 4, 7]], [7, [0, 4, 7, 10]], [8, [0, 4, 7, 10]]],
};
/** rich：0 三和音・1 セブンス・2 ナインス */
export function chordOf(face: number, k: Key, rich = 0, odd = false): Chord {
  if (odd) { const [r, iv] = ODD[k.minor ? 'min' : 'maj'][face - 1]; return { face, root: (k.root + r) % 12, iv: rich && iv.length < 4 && iv[1] !== 5 ? [...iv, iv[1] === 3 ? 10 : 11] : [...iv] }; }
  const S = chordIv(k), d = degree(face, k), at = (i: number): number => S[(d + i) % 7] + 12 * Math.floor((d + i) / 7) - S[d], iv = [0, at(2), at(4)];
  if (rich) iv.push(at(6)); if (rich > 1 && at(8) === 14 && iv[2] === 7) iv.push(14);
  return { face, root: (k.root + S[d]) % 12, iv };
}
const KIND: Record<string, string> = { '0,4,7': '', '0,3,7': 'm', '0,3,6': 'dim', '0,4,8': 'aug', '0,3,6,9': 'dim7', '0,4,8,11': 'augM7', '0,4,8,10': 'aug7', '0,3,7,11,14': 'mM9', '0,5,7': 'sus4', '0,4,7,11': 'M7', '0,4,7,10': '7', '0,3,7,10': 'm7', '0,3,7,11': 'mM7', '0,3,6,10': 'm7-5', '0,4,7,11,14': 'M9', '0,4,7,10,14': '9', '0,3,7,10,14': 'm9' };
export const chordName = (c: Chord): string => NOTES[c.root] + (KIND[c.iv.join()] ?? '');
export const pcs = (c: Chord): number[] => c.iv.map((x) => (c.root + x) % 12);
export const shift = (c: Chord, n: number): Chord => ({ ...c, root: mod(c.root + n, 12) });

/** 前のコードから指の動きが小さくなる並び（低い順。真ん中のドの近く） */
export function voicing(c: Chord, prev: number[] | null): number[] {
  // 5 つ以上の音は、ベースが鳴らす根音を抜く
  const P = c.iv.length > 4 ? pcs(c).slice(1) : pcs(c); let best: number[] = [], bs = Infinity;
  for (let lo = 52; lo < 66; lo++) {
    if (!P.includes(lo % 12)) continue; const v: number[] = [];
    for (let p = lo; v.length < P.length; p++) if (P.includes(p % 12)) v.push(p);
    const mid = v.reduce((a, b) => a + b, 0) / v.length;
    const s = (prev ? v.reduce((a, x) => a + Math.min(...prev.map((y) => Math.abs(x - y))), 0) : 0) + Math.abs(mid - 63) * (prev ? 0.35 : 1);
    if (s < bs - 1e-9) { bs = s; best = v; }
  }
  return best;
}
export const bassPitch = (pc: number): number => 28 + mod(pc - 28, 12);

const SHAPES = [[0, 4, 7], [0, 3, 7], [0, 3, 6], [0, 5, 7], [0, 4, 7, 11], [0, 4, 7, 10], [0, 3, 7, 10]];
/** 曲の at〜at+len 拍から、コードを半小節ごとに読み取る。読み取れる音がなければ空 */
export function readChords(s: Song, at: number, len: number, bar: number): Step[] {
  const bass = new Set(s.tracks.filter((t) => /bass/.test(t.inst.k)).map((t) => t.id)), drum = new Set(s.tracks.filter((t) => isDrum(t.inst)).map((t) => t.id)), q = s.bpm / 60;
  // 聞こえない（消音した）トラックの音も、コードの手がかりにする。メロディーは、ほかに 3 つの音がないときだけ使う
  const E = events({ ...s, tracks: s.tracks.map((t) => ({ ...t, mute: false, solo: false })) }).filter((e) => !drum.has(e.tr) && e.t * q < at + len && (e.t + e.d) * q > at).map((e) => ({ a: e.t * q, b: (e.t + e.d) * q, p: e.p, bass: bass.has(e.tr) }));
  const key = chordIv(s.key).map((x) => (x + s.key.root) % 12), H = bar / 2, out: Step[] = [];
  for (let i = 0; i * H < len - 1e-6; i++) {
    const a = at + i * H, b = Math.min(a + H, at + len), w = new Array(12).fill(0); let low = -1, lp = 999;
    for (const e of E) { const o = Math.min(e.b, b) - Math.max(e.a, a); if (o <= 0.02) continue; w[e.p % 12] += o * (e.bass ? 1.4 : 1); if (e.p < lp) { lp = e.p; low = e.p % 12; } }
    const n = w.filter((x) => x > 0).length; let c: Chord | null = null, bs = -Infinity;
    if (n >= 3) for (let r = 0; r < 12; r++) for (const iv of SHAPES) {
      let v = 0; const P = iv.map((x) => (x + r) % 12); w.forEach((x, p) => { v += P.includes(p) ? x : -x * 0.9; });
      v -= P.filter((p) => !w[p]).length * 0.9 * (b - a) * 0.5; if (low === r) v += 0.45 * (b - a); if (P.every((p) => key.includes(p))) v += 0.05; v -= (iv.length - 3) * 0.05;
      if (v > bs) { bs = v; c = { face: 0, root: r, iv: [...iv] }; }
    }
    const last = out[out.length - 1];
    if (!c || (last && last.c.root === c.root && last.c.iv.join() === c.iv.join())) { if (last) last.len += b - a; else if (c) out.push({ c, at: a - at, len: b - a }); }
    else { const s0 = out.length ? a - at : 0; out.push({ c, at: s0, len: b - at - s0 }); }
  }
  return out;
}
/** 進行を len 拍まで繰り返す */
export function fillSteps(P: Step[], len: number): Step[] {
  const w = P.reduce((m, x) => Math.max(m, x.at + x.len), 0), out: Step[] = []; if (!w) return out;
  for (let o = 0; o < len - 1e-6; o += w) for (const x of P) { const a = o + x.at; if (a < len - 1e-6) out.push({ c: x.c, at: a, len: Math.min(x.len, len - a) }); }
  return out;
}
export const stepAt = (P: Step[], t: number): Step => P.find((x) => t >= x.at - 1e-6 && t < x.at + x.len - 1e-6) || P[P.length - 1];
/** メロディーに使える音。必ずスケールの中から選ぶ。strong は強い拍に使う（コードにもある音）、weak は間をつなぐ */
export function tones(c: Chord, k: Key): { strong: number[]; weak: number[] } {
  const P = pcs(c), S = scale(k), near = (p: number, L: number[]) => L.some((o) => mod(p - o, 12) === 1 || mod(o - p, 12) === 1);
  const a = S.filter((p) => P.includes(p)), calm = S.filter((p) => !near(p, P)), odd = P.filter((p) => !S.includes(p)), w = S.filter((p) => !near(p, odd));
  return { strong: a.length ? a : calm.length ? calm : S, weak: w.length > 2 ? w : S };
}
