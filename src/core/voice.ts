// シンセ・ドラムマシン・サンプラーの音。1 つの音を、鳴り始めから終わりまで一度に作る（再生と書き出しで同じ）。
// 内蔵音源（synth.ts）は Matsuko Editor と共通なので、ここには入れない
import { DPAD, DPADS, DSMP, DSYN, valuesOf } from './instdefs2';
import { mip, sampleOf, type Sample } from './samples';

type V = Record<string, number>;
export interface Hit { p: number; v: number; d: number; from?: number; cut?: number; /** 頭から何秒ぶんだけ作るか */ lim?: number }
export type LR = [Float32Array, Float32Array];
const TWO = Math.PI * 2, SIZE = 2048, B = 16, HN = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768];
const SIN = Float64Array.from({ length: SIZE + 1 }, (_, i) => Math.sin((TWO * i) / SIZE)), TB = new Map<number, Float64Array>();
/** 帯域を制限した 1 周期の表。どの波形も同じくらいの大きさにする */
function table(w: number, f: number): Float64Array {
  const lim = Math.max(1, Math.floor(18000 / Math.max(1, f))); let i = HN.length - 1; while (i && HN[i] > lim) i--; const key = w * 100 + (w ? i : 0); let t = TB.get(key); if (t) return t;
  t = new Float64Array(SIZE + 1); for (let n = 1; n <= (w ? HN[i] : 1); n++) { const a = w === 0 ? 0.424 : w === 1 ? (n % 2 ? ((n % 4 === 1 ? 1 : -1) * 0.42) / (n * n) : 0) : 0.331 / n; if (a) for (let j = 0; j < SIZE; j++) t[j] += a * SIN[(n * j) % SIZE]; }
  t[SIZE] = t[0]; TB.set(key, t); return t;
}
const look = (t: Float64Array, p: number): number => { const x = (p - Math.floor(p)) * SIZE, i = x | 0, a = t[i]; return a + (t[i + 1] - a) * (x - i); };
export function white(i: number, seed: number): number { let h = Math.imul((i ^ seed) | 0, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 2147483648 - 1; }
const lin = (db: number): number => Math.pow(10, db / 20);
/** 立ち上がり・減衰・保つ・余韻（0〜1）。len は押している秒 */
export function adsr(t: number, a: number, d: number, s: number, r: number, len: number): number {
  const h = (x: number): number => (x < a ? x / a : s + (1 - s) * Math.exp((-4 * (x - a)) / d)); if (t < 0) return 0; if (t <= len) return h(t); const x = 1 - (t - len) / r; return x <= 0 ? 0 : h(len) * x * x;
}
/** 状態変数フィルター（TPT）。係数が動いても壊れない */
class Svf {
  a = 0; b = 0;
  run(x: number, g: number, k: number, m: number): number { const h = (x - (k + g) * this.a - this.b) / (1 + g * (g + k)), bp = g * h + this.a, lo = g * bp + this.b; this.a = g * h + bp; this.b = g * bp + lo; return m === 0 ? lo : m === 1 ? h : bp * k; }
}
const lfo = (w: number, x: number): number => { const f = x - Math.floor(x); return w === 0 ? Math.sin(TWO * f) : w === 1 ? 1 - 4 * Math.abs(((f + 0.75) % 1) - 0.5) : w === 2 ? 1 - 2 * f : w === 3 ? (f < 0.5 ? 1 : -1) : white(Math.floor(x), 77); };
export const pvals = (p?: V): V => valuesOf(DSYN, p), svals = (p?: V): V => valuesOf(DSMP, p), dvals = (p: V | undefined, smp: boolean): V => valuesOf(smp ? DPADS : DPAD, p);
const ampLen = (P: V, d: number): number => Math.min(d + P.r / 1000, P.s < 0.05 ? P.a / 1000 + (P.d / 1000) * 2.4 : Infinity);
/** サンプルを最後まで鳴らしたときの秒 */
function natural(s: Sample, P: V, p: number): number { return (((Math.max(0, P.en - P.st) / 100) * s.ch[0].length) / s.sr) * Math.pow(2, -(p + 12 * P.oc - P.rt + P.tu / 100) / 12); }
export function tailSyn(p: V | undefined, d: number): number { return ampLen(pvals(p), d); }
export function tailSmp(id: string | undefined, p: V | undefined, k: number, d: number): number {
  const s = sampleOf(id); if (!s) return 0; const P = svals(p), n = natural(s, P, k) * (P.pe < 0 || P.lp ? 1.3 : 1); return P.lm && !P.hd ? ampLen(P, d) : Math.min(n + 0.005, ampLen(P, P.hd ? n : d));
}
export function tailPad(p: V | undefined, id?: string): number {
  const P = dvals(p, !!id); if (id) { const s = sampleOf(id); return s ? Math.min((((Math.max(0, P.en - P.st) / 100) * s.ch[0].length) / s.sr) * Math.pow(2, -P.tn / 12), (P.dc / 1000) * (P.dc >= 9999 ? 100 : 1)) + 0.005 : 0; }
  return Math.max(P.bl ? (P.bd / 1000) * 1.35 : 0, P.nl ? (P.nd / 1000) * 1.35 + (P.cl ? 0.03 : 0) : 0, P.ck ? 0.02 : 0) + 0.002;
}
/** 途中で止める音は、最後の 6 ミリ秒でなめらかに消す */
function fade(o: LR, sr: number, cut?: number): LR { if (cut == null) return o; const n = o[0].length, a = Math.round(cut * sr), m = Math.round(sr * 0.006); for (const c of o) for (let i = Math.max(0, a); i < n; i++) c[i] *= Math.max(0, 1 - (i - a) / m); return o; }
const size = (sec: number, sr: number, cut?: number, lim = Infinity): number => Math.max(1, Math.ceil(Math.min(sec, cut == null ? Infinity : cut + 0.006, lim) * sr));

/** 1 サンプルぶんを読む（3 次の補間） */
function rd(x: Float32Array, p: number): number { const i = Math.floor(p), f = p - i, a = x[i - 1] || 0, b = x[i] || 0, c = x[i + 1] || 0, d = x[i + 2] || 0; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }

/** シンセ（id なし）・サンプラー（id あり）の音 */
export function voice(p0: V | undefined, id: string | undefined, e: Hit, sr: number, hzSync = 0): LR {
  const S = id !== undefined, P = S ? svals(p0) : pvals(p0), smp = S ? sampleOf(id) : null; if (S && !smp) return [new Float32Array(1), new Float32Array(1)];
  const nat = smp ? natural(smp, P, e.p) : 0, d = smp && P.hd ? nat : e.d, n = size(smp ? tailSmp(id, p0, e.p, e.d) : ampLen(P, d), sr, e.cut, e.lim), L = new Float32Array(n), R = new Float32Array(n);
  const key = e.p + 12 * P.oc, vel = Math.max(1, Math.min(127, e.v)) / 127, amp = (1 - P.vs / 100 + (P.vs / 100) * Math.pow(vel, 1.5)) * lin(P.vo) * (S ? 0.8 : 1), gl = P.gl / 1000, gd = e.from != null && gl > 0 ? e.from - e.p : 0;
  const a = P.a / 1000, dk = P.d / 1000, su = P.s / 100, rl = P.r / 1000, a2 = P.a2 / 1000, d2 = P.d2 / 1000, s2 = P.s2 / 100, r2 = P.r2 / 1000, hz = P.sy && hzSync ? hzSync : P.hz, lo = P.lo / 1000;
  const open = P.fc >= 19900 && !P.fe && !P.lf && !P.vf && P.ft < 2 && !P.dr, dr = P.dr ? lin(P.dr) : 0, back = dr ? 1 / Math.pow(dr, 0.6) : 1, k = 2 - 1.94 * (P.fr / 100), mode = P.ft < 2 ? 0 : P.ft === 2 ? 1 : 2, inG = P.ft === 3 ? 1 : 1 - 0.35 * (P.fr / 100);
  const FL = [new Svf(), new Svf()], FR = [new Svf(), new Svf()];
  // シンセ：重ねた声ごとの、ずれ・左右・位相
  const U = S ? 0 : Math.max(1, Math.round(P.un)), sd = (e.p * 131 + 7) | 0, det = Array.from({ length: U }, (_, u) => (U > 1 ? Math.pow(2, (((u / (U - 1)) * 2 - 1) * P.ud) / 1200) : 1));
  const pan = Array.from({ length: U }, (_, u) => (U > 1 ? (((u % 2 ? 1 : -1) * Math.ceil(u / 2)) / Math.floor(U / 2)) * (P.us / 100) : 0)), gL = pan.map((x) => Math.sqrt((1 - x) / 2) * Math.SQRT2), gR = pan.map((x) => Math.sqrt((1 + x) / 2) * Math.SQRT2);
  const p1 = Array.from({ length: U }, (_, u) => (u || U > 1 ? (white(u, sd) + 1) / 2 : 0)), p2 = Array.from({ length: U }, (_, u) => (u || U > 1 ? (white(u + 50, sd) + 1) / 2 : 0)); let ps = 0;
  const ug = 1 / Math.sqrt(U || 1), l1 = (P.l1 / 100) * ug, l2 = (P.l2 / 100) * ug, fm = (P.fm / 100) ** 2 * 4, pw = P.pw / 100, sb = (P.sb / 100) * 1.2, nl = (P.nl / 100) * 0.4, stereo = S ? (smp as Sample).ch.length > 1 : (U > 1 && P.us > 0) || nl > 0;
  const len = smp ? smp.ch[0].length : 0, A = (P.st / 100) * len, Z = (Math.max(P.st, P.en) / 100) * len, LS = A + (P.ls / 100) * (Z - A), LL = Math.max(1, Z - LS), XF = Math.max(1, Math.min(LL * (P.xf / 100), LS - A + LL * 0)), lp = S && P.lm && !P.hd; let pos = 0;
  let env0 = adsr(0, a, dk, su, rl, d), g0 = -1;
  for (let i0 = 0; i0 < n; i0 += B) {
    const m = Math.min(B, n - i0), t = i0 / sr, t1 = (i0 + B) / sr, lf = P.lp || P.lf || P.la ? lfo(P.lw, t * hz) * (lo ? Math.min(1, t / lo) : 1) : 0;
    const semi = key + (gd ? gd * Math.max(0, 1 - t / gl) : 0) + (P.pe ? P.pe * Math.exp((-4 * t) / (P.pd / 1000)) : 0) + (lf * P.lp) / 100, f = 440 * Math.pow(2, (semi - 69) / 12);
    if (S) {
      const ratio = (Math.pow(2, (semi - P.rt + P.tu / 100) / 12) * (smp as Sample).sr) / sr, q = ratio > 1.35 ? Math.min(6, Math.round(Math.log2(ratio) + 0.2)) : 0, X = mip(smp as Sample, q), z = 1 / (1 << q), rev = P.rv ? A + Z : 0;
      const at = (x: Float32Array, y: number): number => rd(x, (rev ? rev - y : y) * z);
      for (let j = 0; j < m; j++) {
        let y = A + pos, w = 1, y2 = 0; pos += ratio;
        if (lp && y >= Z) { y = LS + ((y - LS) % LL); pos = y - A + ratio; }
        if (lp && XF > 1 && y > Z - XF) { w = (Z - y) / XF; y2 = y - LL; } else if (!lp) { if (y >= Z) break; w = Math.min(1, (Z - y) / (0.003 * sr)); }
        const s = (x: Float32Array): number => (lp && w < 1 ? at(x, y) * Math.sqrt(w) + at(x, y2) * Math.sqrt(1 - w) : at(x, y) * w); L[i0 + j] = s(X[0]); if (stereo) R[i0 + j] = s(X[1]);
      }
    } else {
      const f1 = (f * Math.pow(2, P.t1 / 12)) / sr, f2 = (f * Math.pow(2, (P.t2 + P.f2 / 100) / 12)) / sr, sq1 = P.w1 === 3, sq2 = P.w2 === 3, T1 = table(Math.min(2, P.w1), f1 * sr * (fm ? 1 + fm : 1)), T2 = table(Math.min(2, P.w2), f2 * sr);
      if (l1 || l2 || fm) for (let u = 0; u < U; u++) {
        let x = p1[u], y = p2[u]; const dx = f1 * det[u], dy = f2 * det[u], ga = gL[u], gb = gR[u];
        for (let j = 0; j < m; j++) {
          let b = 0; if (l2 || fm) b = sq2 ? (look(T2, y) - look(T2, y + pw)) * 0.577 : look(T2, y);
          const q = fm ? x + fm * b : x, o = l1 ? (sq1 ? (look(T1, q) - look(T1, q + pw)) * 0.577 : look(T1, q)) : 0, s = o * l1 + b * l2; L[i0 + j] += s * ga; if (stereo) R[i0 + j] += s * gb; x += dx; y += dy;
        }
        p1[u] = x - Math.floor(x); p2[u] = y - Math.floor(y);
      }
      if (sb) { const ds = f / 2 / sr; for (let j = 0; j < m; j++) { const s = look(SIN, ps) * 0.424 * sb; L[i0 + j] += s; if (stereo) R[i0 + j] += s; ps += ds; } }
      if (nl) for (let j = 0; j < m; j++) { L[i0 + j] += white(i0 + j, sd + 1) * nl; R[i0 + j] += white(i0 + j, sd + 2) * nl; }
    }
    if (dr) for (let j = i0; j < i0 + m; j++) { L[j] = Math.tanh(L[j] * dr) * back; if (stereo) R[j] = Math.tanh(R[j] * dr) * back; }
    if (!open) {
      const o = P.fe * adsr(t1, a2, d2, s2, r2, d) + lf * P.lf + ((P.fk / 100) * (key - 60)) / 12 + P.vf * (vel - 1), g1 = Math.tan(Math.PI * Math.min(0.45, Math.max(16, P.fc * Math.pow(2, o)) / sr)); if (g0 < 0) { const o0 = o - P.fe * (adsr(t1, a2, d2, s2, r2, d) - adsr(0, a2, d2, s2, r2, d)); g0 = Math.tan(Math.PI * Math.min(0.45, Math.max(16, P.fc * Math.pow(2, o0)) / sr)); }
      const dg = (g1 - g0) / B; for (let j = 0; j < m; j++) { const g = g0 + dg * (j + 1), q = i0 + j; let x = FL[0].run(L[q] * inG, g, k, mode); if (P.ft === 0) x = FL[1].run(x, g, 1.3, 0); L[q] = x; if (stereo) { let y = FR[0].run(R[q] * inG, g, k, mode); if (P.ft === 0) y = FR[1].run(y, g, 1.3, 0); R[q] = y; } } g0 = g1;
    }
    const ev = adsr(t1, a, dk, su, rl, d), tr = P.la ? 1 - (P.la / 100) * (0.5 - 0.5 * lf) : 1, e1 = ev * tr, de = (e1 - env0) / B; for (let j = 0; j < m; j++) { const g = (env0 + de * j) * amp; L[i0 + j] *= g; if (stereo) R[i0 + j] *= g; } env0 = e1;
  }
  if (!stereo) R.set(L); return fade([L, R], sr, e.cut);
}

const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];
/** ドラムマシンの 1 つの音 */
export function pad(p0: V | undefined, id: string | undefined, e: Hit, sr: number): LR {
  const P = dvals(p0, !!id), n = size(tailPad(p0, id), sr, e.cut), L = new Float32Array(n), R = new Float32Array(n), vel = Math.max(1, Math.min(127, e.v)) / 127, amp = (1 - P.vs / 100 + (P.vs / 100) * Math.pow(vel, 1.5)) * lin(P.vo); let st = true;
  if (id) {
    const s = sampleOf(id); if (!s) return [L, R]; const ratio = (Math.pow(2, P.tn / 12) * s.sr) / sr, q = ratio > 1.35 ? Math.min(6, Math.round(Math.log2(ratio) + 0.2)) : 0, X = mip(s, q), z = 1 / (1 << q), N = s.ch[0].length, A = (P.st / 100) * N, Z = (Math.max(P.st, P.en) / 100) * N, D = P.dc >= 9999 ? 0 : P.dc / 1000, g = Math.tan(Math.PI * Math.min(0.45, P.hc / sr)), F = [new Svf(), new Svf()]; st = X.length > 1;
    for (let i = 0; i < n; i++) { const y = A + i * ratio; if (y >= Z) break; const w = Math.min(1, (Z - y) / (0.003 * sr)) * (D ? Math.max(0, 1 - i / sr / D) ** 1.5 : 1), r = (P.rv ? A + Z - y : y) * z; for (let c = 0; c < X.length; c++) { let v = rd(X[c], r); if (P.hc < 19900) v = F[c].run(v, g, 1.414, 0); (c ? R : L)[i] = v * w; } }
  } else {
    const f0 = P.tu, sw = P.sw, sd = P.sd / 1000 / 4, bd = P.bd / 1000, nd = P.nd / 1000, bl = (P.bl / 100) * 2, nl = (P.nl / 100) * (P.ns ? 1.1 : 1.3), sdn = e.p * 7919, g = Math.tan(Math.PI * Math.min(0.45, P.nf / sr)), mode = P.nt, F = [new Svf(), new Svf(), new Svf(), new Svf()], mt = METAL.map(() => 0); let x = 0; st = nl > 0 && !P.ns;
    for (let i = 0; i < n; i++) {
      const t = i / sr; let l = 0, r = 0;
      if (bl) { const f = f0 * Math.pow(2, sw * Math.exp(-t / sd)), en = Math.exp((-6.9 * t) / bd) * Math.min(1, t / 0.0006); l = r = look(P.bw ? table(P.bw === 1 ? 1 : 2, f) : SIN, x) * en * bl * (P.bw ? 1.5 : 0.424); if (P.bw === 2) l = r = (look(table(2, f), x) - look(table(2, f), x + 0.5)) * 0.8 * en * bl; x += Math.min(f, sr * 0.4) / sr; }
      if (nl) {
        const en = P.cl ? (t < 0.027 ? Math.exp(-((t % 0.009) / 0.003)) : Math.exp((-6.9 * (t - 0.027)) / nd)) : Math.exp((-6.9 * t) / nd); let a = 0, b = 0;
        if (P.ns) { for (let j = 0; j < 6; j++) { const f = METAL[j] * 1.9, T = table(2, f); a += look(T, mt[j]) - look(T, mt[j] + 0.5); mt[j] += f / sr; } a *= 0.4; a = F[1].run(F[0].run(a, g, 1.2, mode), g, 1.2, mode); b = a; }
        else { a = F[0].run(white(i, sdn), g, 1.2, mode); b = F[1].run(white(i, sdn + 13), g, 1.2, mode); if (mode === 1) { a = F[2].run(a, g, 1.2, 1); b = F[3].run(b, g, 1.2, 1); } }
        l += a * en * nl; r += b * en * nl;
      }
      if (P.ck && t < 0.02) { const c = white(i >> 1, sdn + 5) * Math.exp(-t / 0.0015) * (P.ck / 100); l += c; r += c; }
      L[i] = l; R[i] = r;
    }
  }
  const dr = P.dr ? lin(P.dr) : 0, bk = dr ? 1 / Math.pow(dr, 0.6) : 1, pn = P.pn / 100, gl = amp * Math.min(1, 1 - pn), gr = amp * Math.min(1, 1 + pn);
  for (let i = 0; i < n; i++) { let l = L[i], r = st ? R[i] : l; if (dr) { l = Math.tanh(l * dr) * bk; r = st ? Math.tanh(r * dr) * bk : l; } L[i] = l * gl; R[i] = r * gr; }
  // 最後をなめらかに消す
  if (e.cut == null) { const m = Math.min(n, Math.round(sr * 0.002)); for (let i = 0; i < m; i++) { const w = i / m; L[n - 1 - i] *= w; R[n - 1 - i] *= w; } }
  return fade([L, R], sr, e.cut);
}
