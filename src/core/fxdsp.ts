// エフェクトの計算。再生（AudioWorklet。ui/fxworklet.ts）と書き出し（mixdown.ts）が同じものを使う。
// EQ・コンプレッサー・リミッター・ゲート・ダッキングは YahiboStudioApp（3c34793）の core/fxdsp.ts と同じ計算。
// 1 回に計算するのは BLOCK サンプルまで。原音との割合・出力・オンオフのなめらかな切り替えは Chain が受け持つ
import { FX, SYNC } from './fxdefs';

export const BLOCK = 128;
type A = Float32Array;
type P = Record<string, number>;
/** b 曲の拍（ループしても戻らない）・bpm・on 再生中 */
export interface Time { b: number; bpm: number; on: boolean }
export interface Spec { id: string; k: string; on: boolean; p: P; key?: number }
interface Dsp { set(p: P): void; run(L: A, R: A, n: number, T: Time, KL: A | null, KR: A | null): void; reset(): void; start?(T: Time): void; gr?: number }

const TAU = Math.PI * 2, R2 = Math.SQRT1_2;
const db2 = (d: number): number => Math.pow(10, d / 20);
const linDb = (x: number): number => 20 * Math.log10(x + 1e-9);
const wrap = (x: number): number => x - Math.floor(x);

export function bqCoefs(t: string, f: number, g: number, q: number, SR: number): number[] {
  const w = (TAU * Math.min(Math.max(f, 10), SR * 0.49)) / SR, s = Math.sin(w), c = Math.cos(w), a = Math.pow(10, g / 40), al = s / (2 * Math.max(q, 0.05)), sa = 2 * Math.sqrt(a) * (s / 2) * Math.SQRT2;
  const k = t === 'hp' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al]
    : t === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al]
    : t === 'peak' ? [1 + al * a, -2 * c, 1 - al * a, 1 + al / a, -2 * c, 1 - al / a]
    : t === 'ls' ? [a * (a + 1 - (a - 1) * c + sa), 2 * a * (a - 1 - (a + 1) * c), a * (a + 1 - (a - 1) * c - sa), a + 1 + (a - 1) * c + sa, -2 * (a - 1 + (a + 1) * c), a + 1 + (a - 1) * c - sa]
    : [a * (a + 1 + (a - 1) * c + sa), -2 * a * (a - 1 + (a + 1) * c), a * (a + 1 + (a - 1) * c - sa), a + 1 - (a - 1) * c + sa, 2 * (a - 1 - (a + 1) * c), a + 1 - (a - 1) * c - sa];
  return [k[0] / k[3], k[1] / k[3], k[2] / k[3], k[4] / k[3], k[5] / k[3]];
}
class Bq {
  k = [1, 0, 0, 0, 0]; z = [0, 0, 0, 0]; on = false; private sig = '';
  constructor(private SR: number) {}
  set(t: string, f: number, g = 0, q = R2): void { this.on = true; const s = t + f + ',' + g + ',' + q; if (s !== this.sig) { this.sig = s; this.k = bqCoefs(t, f, g, q, this.SR); } }
  run(ch: number, x: number): number { const k = this.k, z = this.z, i = ch * 2, y = k[0] * x + z[i]; z[i] = k[1] * x - k[3] * y + z[i + 1]; z[i + 1] = k[2] * x - k[4] * y; return y; }
  reset(): void { this.z = [0, 0, 0, 0]; }
}
/** 遅らせる線。r(d) は d サンプル前（小数なら間をなめらかに補う） */
class Ring {
  b: A; i = 0;
  constructor(readonly n: number) { this.b = new Float32Array(n); }
  w(x: number): void { this.b[this.i] = x; if (++this.i >= this.n) this.i = 0; }
  at(d: number): number { let j = this.i - d; if (j < 0) j += this.n; return this.b[j]; }
  r(d: number): number {
    const x = Math.min(Math.max(d, 2), this.n - 3), k = Math.floor(x), f = x - k, a = this.at(k - 1), b = this.at(k), c = this.at(k + 1), e = this.at(k + 2);
    const c1 = 0.5 * (c - a), c2 = a - 2.5 * b + 2 * c - 0.5 * e, c3 = 0.5 * (e - a) + 1.5 * (b - c); return ((c3 * f + c2) * f + c1) * f + b;
  }
  reset(): void { this.b.fill(0); }
}
/** 1 次のローパス */
const lp1 = (f: number, SR: number): number => 1 - Math.exp((-TAU * Math.min(f, SR * 0.49)) / SR);

/** 2 倍の細かさで計算するためのフィルター（位相だけを変える部品 2 組で、上半分の周波数を消す） */
class Half {
  private z = new Float64Array(32); private static A = [[0.07711507983241622, 0.4820706250610472, 0.7968204713315797, 0.9412514277740471], [0.2659685265210946, 0.6651041532634957, 0.8841015085506159, 0.9820054141886075]];
  private path(k: number, o: number, x: number): number { const z = this.z, a = Half.A[k]; for (let i = 0; i < 4; i++) { const j = o + k * 8 + i * 2, y = z[j] + a[i] * (x - z[j + 1]); z[j] = x; z[j + 1] = y; x = y; } return x; }
  /** f を 2 倍の細かさで通す */
  run(x: number, f: (x: number) => number): number { const a = f(this.path(0, 0, x)), b = f(this.path(1, 0, x)); return 0.5 * (this.path(1, 16, a) + this.path(0, 16, b)); }
  reset(): void { this.z.fill(0); }
}

function kit(SR: number): Record<string, () => Dsp> {
  const coef = (ms: number): number => (ms <= 0 ? 0 : Math.exp(-1 / (ms * 0.001 * SR)));
  /** 揺れ：テンポに合わせるときは曲の位置から、自由なときは積み上げで位相を出す */
  const lfo = () => {
    let sy = 0, hz = 1, ph = 0;
    return {
      set(p: P) { sy = SYNC[Math.round(p.sy)] || 0; hz = p.hz; },
      start(T: Time) { ph = wrap(((T.b * 60) / T.bpm) * hz); },
      /** ブロックの始めの位相と、1 サンプルの進み */
      block(T: Time, n: number): [number, number] { if (sy) return [wrap(T.b / sy), T.bpm / 60 / sy / SR]; const a = ph, d = hz / SR; ph = wrap(ph + d * n); return [a, d]; },
    };
  };
  const curve = (x: number, th: number, ra: number, kn: number): number => { const d = x - th, y = 2 * d < -kn ? x : kn > 0 && 2 * Math.abs(d) <= kn ? x + ((1 / ra - 1) * Math.pow(d + kn / 2, 2)) / (2 * kn) : th + d / ra; return Math.min(0, y - x); };
  /** ひずみの折り返し雑音を減らす計算（関数 f と、その積分 F の差分） */
  const adaa = (f: (x: number) => number, F: (x: number) => number) => { const p = [0, 0]; return { run(c: number, x: number): number { const d = x - p[c], y = Math.abs(d) < 1e-4 ? f((x + p[c]) / 2) : (F(x) - F(p[c])) / d; p[c] = x; return y; }, reset() { p[0] = p[1] = 0; } }; };
  const lncosh = (x: number): number => { const a = Math.abs(x); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2; };

  return {
    eq() {
      const f = Array.from({ length: 6 }, () => new Bq(SR));
      return {
        set(p) { eqBands(p).forEach((x, i) => { if (x.on) f[i].set(x.t, x.f, x.g, x.q); else { f[i].on = false; f[i].reset(); } }); },
        run(L, R, n) { for (const b of f) if (b.on) for (let i = 0; i < n; i++) { L[i] = b.run(0, L[i]); R[i] = b.run(1, R[i]); } },
        reset() { f.forEach((b) => b.reset()); },
      };
    },
    filt() {
      let ty = 0, sl = 1, f = 1000, q = 0, dp = 0; const o = lfo(), z = new Float64Array(8);
      return {
        set(p) { ty = Math.round(p.ty); sl = Math.round(p.sl); f = p.f; q = p.q; dp = p.dp; o.set(p); }, start: o.start,
        run(L, R, n, T) {
          const [a, d] = o.block(T, n), k = 2 - (q / 100) * 1.92; let g = 0, a1 = 0, a2 = 0, a3 = 0;
          const pole = (i: number, x: number, k: number): number => { const v3 = x - z[i + 1], v1 = a1 * z[i] + a2 * v3, v2 = z[i + 1] + a2 * z[i] + a3 * v3; z[i] = 2 * v1 - z[i]; z[i + 1] = 2 * v2 - z[i + 1]; return ty === 0 ? v2 : ty === 1 ? x - k * v1 - v2 : ty === 2 ? k * v1 : x - k * v1; };
          const coefs = (k: number) => { a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; };
          for (let i = 0; i < n; i++) {
            if (!(i & 15)) g = Math.tan((Math.PI * Math.min(Math.max(f * Math.pow(2, dp * Math.sin(TAU * (a + d * i))), 16), SR * 0.45)) / SR);
            coefs(k); let l = pole(0, L[i], k), r = pole(2, R[i], k);
            if (sl) { coefs(1.6); l = pole(4, l, 1.6); r = pole(6, r, 1.6); }
            L[i] = l; R[i] = r;
          }
        },
        reset() { z.fill(0); },
      };
    },
    comp() {
      let p: P = {}, at = 0, re = 0, env = 0;
      return { gr: 0, set(q) { p = { ...q }; at = coef(p.at); re = coef(p.re); }, run(L, R, n) { for (let i = 0; i < n; i++) { const g = curve(linDb(Math.max(Math.abs(L[i]), Math.abs(R[i]))), p.th, p.ra, p.kn), c = g < env ? at : re; env = c * env + (1 - c) * g; const x = db2(env + p.mu); L[i] *= x; R[i] *= x; } this.gr = env; }, reset() { env = 0; } };
    },
    mb() {
      let p: P = {}, at = 0, re = 0; const env = [0, 0, 0], B = Array.from({ length: 10 }, () => new Bq(SR)), y = [0, 0, 0, 0, 0, 0];
      return {
        gr: 0,
        set(q) { p = { ...q }; at = coef(p.at); re = coef(p.re); ['lp', 'lp', 'hp', 'hp', 'lp', 'lp', 'hp', 'hp', 'lp', 'hp'].forEach((t, i) => B[i].set(t, i < 4 ? p.f1 : p.f2)); },
        run(L, R, n) {
          for (let i = 0; i < n; i++) {
            for (let c = 0; c < 2; c++) {
              const x = c ? R[i] : L[i], h = B[3].run(c, B[2].run(c, x)), l = B[1].run(c, B[0].run(c, x));
              // 低域も、中・高の境目と同じだけ位相を回す（足したときに元の音に戻るように）
              const k = B[8].k, a = B[8].z, q = c * 2, w = l - k[3] * a[q] - k[4] * a[q + 1], ap = k[4] * w + k[3] * a[q] + a[q + 1]; a[q + 1] = a[q]; a[q] = w;
              y[c] = ap; y[2 + c] = B[5].run(c, B[4].run(c, h)); y[4 + c] = B[7].run(c, B[6].run(c, h));
            }
            let l = 0, r = 0;
            for (let b = 0; b < 3; b++) { const g = curve(linDb(Math.max(Math.abs(y[b * 2]), Math.abs(y[b * 2 + 1]))), b ? (b > 1 ? p.t3 : p.t2) : p.t1, p.ra, 6), c = g < env[b] ? at : re; env[b] = c * env[b] + (1 - c) * g; const x = db2(env[b] + (b ? (b > 1 ? p.g3 : p.g2) : p.g1)); l += y[b * 2] * x; r += y[b * 2 + 1] * x; }
            L[i] = l; R[i] = r;
          }
          this.gr = Math.min(...env);
        },
        reset() { B.forEach((b) => b.reset()); env.fill(0); },
      };
    },
    lim() {
      let gn = 1, ce = 1, re = 0, g = 1;
      return { gr: 0, set(p) { gn = db2(p.gn); ce = db2(p.ce); re = coef(p.re); }, run(L, R, n) { for (let i = 0; i < n; i++) { const l = L[i] * gn, r = R[i] * gn, pk = Math.max(Math.abs(l), Math.abs(r)), need = pk > ce ? ce / pk : 1; g = need < g ? need : re * g + (1 - re) * need; L[i] = l * g; R[i] = r * g; } this.gr = linDb(g); }, reset() { g = 1; } };
    },
    gate() {
      let th = 0, fl = 0, at = 0, re = 0, ho = 0, det = 0, cnt = 0, g = 0; const dr = coef(10);
      return { gr: 0, set(p) { th = db2(p.th); fl = db2(-p.rg); at = coef(p.at); re = coef(p.re); ho = Math.floor(p.ho * 0.001 * SR); }, run(L, R, n) { for (let i = 0; i < n; i++) { const lv = Math.max(Math.abs(L[i]), Math.abs(R[i])); let t = fl; det = lv > det ? lv : dr * det; if (det > th) { cnt = ho; t = 1; } else if (cnt > 0) { cnt--; t = 1; } const c = t > g ? at : re; g = c * g + (1 - c) * t; L[i] *= g; R[i] *= g; } this.gr = Math.max(-80, linDb(g)); }, reset() { det = 0; cnt = 0; g = 0; } };
    },
    trans() {
      let at = 0, su = 0, f = 0, s = 0, a = 0, b = 0, g = 0; const c = [coef(0.5), coef(15), coef(40), coef(40), coef(400)], sm = coef(1);
      return {
        set(p) { at = p.at / 100; su = p.su / 100; },
        run(L, R, n) {
          for (let i = 0; i < n; i++) {
            const x = Math.max(Math.abs(L[i]), Math.abs(R[i]));
            f = x > f ? c[0] * f + (1 - c[0]) * x : c[2] * f; s = x > s ? c[1] * s + (1 - c[1]) * x : c[2] * s;
            a = x > a ? x : c[3] * a; b = x > b ? x : c[4] * b;
            const t = x < 1e-6 && b < 1e-5 ? 0 : at * Math.min(18, Math.max(0, linDb(f) - linDb(s))) + su * Math.min(18, Math.max(0, linDb(b) - linDb(a)) * 0.7);
            g = sm * g + (1 - sm) * t; const y = db2(g); L[i] *= y; R[i] *= y;
          }
        },
        reset() { f = s = a = b = g = 0; },
      };
    },
    duck() {
      let am = 0, th = 0, at = 0, re = 0, det = 0, g = 0; const dr = coef(50);
      return { gr: 0, set(p) { am = p.am; th = db2(p.th); at = coef(p.at); re = coef(p.re); }, run(L, R, n, _T, KL, KR) { for (let i = 0; i < n; i++) { const lv = KL && KR ? Math.max(Math.abs(KL[i]), Math.abs(KR[i])) : 0; det = lv > det ? lv : dr * det; const t = det > th ? am : 0, c = t < g ? at : re; g = c * g + (1 - c) * t; const x = db2(g); L[i] *= x; R[i] *= x; } this.gr = g; }, reset() { det = 0; g = 0; } };
    },
    sat() {
      let g = 1, bi = 0, k = 1, comp = 1; const s = adaa(Math.tanh, lncosh), z = [0, 0], dc = [0, 0, 0, 0], hp = Math.exp((-TAU * 8) / SR), H = [new Half(), new Half()];
      return {
        set(p) { g = db2(p.dr); bi = (p.bi / 100) * 0.8; k = lp1(p.tn, SR); comp = Math.pow(g, -0.55); },
        run(L, R, n) { for (let c = 0; c < 2; c++) { const X = c ? R : L, f = (x: number) => s.run(c, x); for (let i = 0; i < n; i++) { const y = H[c].run(X[i] * g + bi, f) * comp, h = y - dc[c] + hp * dc[c + 2]; dc[c] = y; dc[c + 2] = h; z[c] += k * (h - z[c]); X[i] = z[c]; } } },
        reset() { s.reset(); H[0].reset(); H[1].reset(); z.fill(0); dc.fill(0); },
      };
    },
    dist() {
      let ty = 0, g = 1; const hp = new Bq(SR), lp = new Bq(SR), dc = [0, 0, 0, 0], kd = Math.exp((-TAU * 12) / SR), H = [new Half(), new Half()];
      const S = [adaa((x) => Math.max(-1, Math.min(1, x)), (x) => (Math.abs(x) < 1 ? (x * x) / 2 : Math.abs(x) - 0.5)), adaa(Math.sin, (x) => -Math.cos(x)), adaa((x) => (x > 0 ? 1 - Math.exp(-x) : Math.tanh(0.5 * x)), (x) => (x > 0 ? x + Math.exp(-x) - 1 : 2 * lncosh(0.5 * x)))];
      return {
        set(p) { ty = Math.round(p.ty); g = db2(p.dr); hp.set('hp', p.lo); lp.set('lp', p.tn); },
        run(L, R, n) { const s = S[ty], v = ty === 1 ? 0.5 : 0.45; for (let c = 0; c < 2; c++) { const X = c ? R : L, f = (x: number) => s.run(c, x); for (let i = 0; i < n; i++) { const y = H[c].run(hp.run(c, X[i]) * g, f), h = y - dc[c] + kd * dc[c + 2]; dc[c] = y; dc[c + 2] = h; X[i] = lp.run(c, h) * v; } } },
        reset() { S.forEach((s) => s.reset()); H[0].reset(); H[1].reset(); hp.reset(); lp.reset(); dc.fill(0); },
      };
    },
    crush() {
      let q = 128, st = 1, ph = 1, l = 0, r = 0;
      return { set(p) { q = Math.pow(2, p.bt - 1); st = Math.min(1, p.sr / SR); }, run(L, R, n) { for (let i = 0; i < n; i++) { ph += st; if (ph >= 1) { ph -= Math.floor(ph); l = Math.round(L[i] * q) / q; r = Math.round(R[i] * q) / q; } L[i] = l; R[i] = r; } }, reset() { ph = 1; l = r = 0; } };
    },
    cho() {
      let dp = 0, wd = 1; const o = lfo(), D = [new Ring(Math.ceil(SR * 0.05)), new Ring(Math.ceil(SR * 0.05))], base = SR * 0.012;
      return {
        set(p) { dp = (p.dp / 100) * SR * 0.008; wd = p.wd / 100; o.set(p); }, start: o.start,
        run(L, R, n, T) { const [a, d] = o.block(T, n); for (let c = 0; c < 2; c++) { const X = c ? R : L; for (let i = 0; i < n; i++) { const ph = a + d * i + c * wd * 0.25; D[c].w(X[i]); X[i] = 0.7 * (D[c].r(base + dp * Math.sin(TAU * ph)) + D[c].r(base * 1.43 + dp * 0.8 * Math.sin(TAU * (ph + 0.37)))); } } },
        reset() { D.forEach((x) => x.reset()); },
      };
    },
    flan() {
      let dp = 0, fb = 0, wd = 0; const o = lfo(), D = [new Ring(Math.ceil(SR * 0.02)), new Ring(Math.ceil(SR * 0.02))];
      return {
        set(p) { dp = (p.dp / 100) * SR * 0.0035; fb = p.fb / 100; wd = p.wd / 100; o.set(p); }, start: o.start,
        run(L, R, n, T) { const [a, d] = o.block(T, n); for (let c = 0; c < 2; c++) { const X = c ? R : L; for (let i = 0; i < n; i++) { const y = D[c].r(SR * 0.0004 + dp * (1 - Math.cos(TAU * (a + d * i + c * wd * 0.5)))); D[c].w(X[i] + y * fb + 1e-20); X[i] = y; } } },
        reset() { D.forEach((x) => x.reset()); },
      };
    },
    phas() {
      let dp = 0, f = 800, fb = 0, wd = 0; const o = lfo(), z = new Float64Array(12), y = [0, 0];
      return {
        set(p) { dp = (p.dp / 100) * 2; f = p.f; fb = p.fb / 100; wd = p.wd / 100; o.set(p); }, start: o.start,
        run(L, R, n, T) {
          const [a, d] = o.block(T, n);
          for (let c = 0; c < 2; c++) { const X = c ? R : L; let k = 0; for (let i = 0; i < n; i++) { if (!(i & 15)) { const t = Math.tan((Math.PI * Math.min(f * Math.pow(2, dp * Math.sin(TAU * (a + d * i + c * wd * 0.5))), SR * 0.45)) / SR); k = (t - 1) / (t + 1); } let x = X[i] + y[c] * fb + 1e-20; for (let s = c * 6; s < c * 6 + 6; s++) { const v = k * x + z[s]; z[s] = x - k * v; x = v; } y[c] = x; X[i] = x; } }
        },
        reset() { z.fill(0); y.fill(0); },
      };
    },
    trem() {
      let sh = 0, dp = 0, of = 0; const o = lfo(), g = [1, 1], sm = coef(1.5);
      return {
        set(p) { sh = Math.round(p.sh); dp = p.dp / 100; of = p.ph / 360; o.set(p); }, start: o.start,
        run(L, R, n, T) { const [a, d] = o.block(T, n); for (let c = 0; c < 2; c++) { const X = c ? R : L; for (let i = 0; i < n; i++) { const ph = wrap(a + d * i + c * of), v = sh === 1 ? (ph < 0.5 ? 0 : 1) : sh === 2 ? ph : 0.5 - 0.5 * Math.cos(TAU * ph); g[c] = sm * g[c] + (1 - sm) * (1 - dp * v); X[i] *= g[c]; } } },
        reset() { g[0] = g[1] = 1; },
      };
    },
    dly() {
      let sy = 0, tm = 300, fb = 0, pp = 0, k = 1, d = 0; const N = Math.ceil(SR * 6.2), D = [new Ring(N), new Ring(N)], hp = new Bq(SR), z = [0, 0];
      return {
        set(p) { sy = SYNC[Math.round(p.sy)] || 0; tm = p.tm; fb = p.fb / 100; pp = Math.round(p.pp); hp.set('hp', p.lo); k = lp1(p.tn, SR); },
        run(L, R, n, T) {
          const to = Math.min(Math.max(sy ? (sy * 60 * SR) / T.bpm : tm * 0.001 * SR, 3), N - 4); if (!d) d = to;
          for (let i = 0; i < n; i++) {
            d += (to - d) * 0.0004; if (Math.abs(to - d) < 0.01) d = to;
            let a = D[0].r(d), b = D[1].r(d); z[0] += k * (a - z[0]); z[1] += k * (b - z[1]); a = hp.run(0, z[0]); b = hp.run(1, z[1]);
            if (pp) { D[0].w((L[i] + R[i]) * 0.5 + b * fb + 1e-20); D[1].w(a * fb); } else { D[0].w(L[i] + a * fb + 1e-20); D[1].w(R[i] + b * fb + 1e-20); }
            L[i] = a; R[i] = b;
          }
        },
        reset() { D.forEach((x) => x.reset()); hp.reset(); z.fill(0); d = 0; },
      };
    },
    rev() {
      // 8 本の遅れを混ぜ合わせる残響（FDN）。種類ごとに遅れの長さが違う
      const BASE = [[11.3, 13.7, 17.1, 19.9, 23.3, 26.9, 29.3, 31.7], [37.1, 43.3, 49.7, 53.9, 61.3, 67.9, 73.1, 79.7], [15.1, 18.7, 21.7, 25.3, 28.9, 33.1, 36.7, 41.9]], AP = [[4.1, 5.3, 7.3, 9.7], [5.9, 8.3, 11.9, 15.7], [2.3, 3.7, 5.1, 7.9]];
      const D = Array.from({ length: 8 }, () => new Ring(Math.ceil(SR * 0.09))), Q = Array.from({ length: 8 }, () => new Ring(Math.ceil(SR * 0.02))), pre = [new Ring(Math.ceil(SR * 0.27)), new Ring(Math.ceil(SR * 0.27))], hp = new Bq(SR), z = new Float64Array(8), x = new Float64Array(8), g = new Float64Array(8), dl = new Float64Array(8), ap = new Int32Array(8);
      let ty = -1, k = 1, pd = 0, wd = 1, ph = 0;
      return {
        set(p) { ty = Math.round(p.ty); pd = Math.max(1, Math.round(p.pd * 0.001 * SR)); k = lp1(p.dm, SR); wd = p.wd / 100; hp.set('hp', p.lo); for (let i = 0; i < 8; i++) { dl[i] = BASE[ty][i] * 0.001 * SR; g[i] = Math.pow(10, (-3 * BASE[ty][i] * 0.001) / p.dc); ap[i] = Math.round(AP[ty][i & 3] * (i > 3 ? 1.13 : 1) * 0.001 * SR); } },
        run(L, R, n) {
          for (let i = 0; i < n; i++) {
            ph += 0.7 / SR; if (ph >= 1) ph -= 1; const m = Math.sin(TAU * ph) * SR * 0.00025; let l = 0, r = 0, sum = 0;
            for (let c = 0; c < 2; c++) { pre[c].w(hp.run(c, c ? R[i] : L[i])); let v = pre[c].at(pd); for (let q = c * 4; q < c * 4 + 4; q++) { const o = Q[q].at(ap[q]), w = v + o * 0.6; Q[q].w(w + 1e-20); v = o - w * 0.6; } if (c) r = v; else l = v; }
            for (let j = 0; j < 8; j++) { const y = j < 2 ? D[j].r(dl[j] + (j ? -m : m)) : D[j].at(dl[j] | 0); z[j] += k * (y - z[j]); x[j] = z[j] * g[j]; sum += x[j]; }
            sum *= 0.25; for (let j = 0; j < 8; j++) D[j].w((j & 1 ? r : l) * 0.5 + x[j] - sum + 1e-20);
            const a = x[0] - x[2] + x[4] - x[6], b = x[1] - x[3] + x[5] - x[7], M = (a + b) * 0.5, S = (a - b) * 0.5 * wd; L[i] = M + S; R[i] = M - S;
          }
        },
        reset() { [...D, ...Q, ...pre].forEach((q) => q.reset()); hp.reset(); z.fill(0); },
      };
    },
    wide() {
      let w = 1, on = false; const hp = new Bq(SR);
      return { set(p) { w = p.w / 100; on = p.mb >= 10; if (on) hp.set('hp', p.mb); }, run(L, R, n) { for (let i = 0; i < n; i++) { const m = (L[i] + R[i]) * 0.5, d = (L[i] - R[i]) * 0.5; let s = d * w; if (on) s = hp.run(0, s); L[i] = m + s; R[i] = m - s; } }, reset() { hp.reset(); } };
    },
    pitch() {
      let r = 1, ph = 0; const W = SR * 0.07, D = [new Ring(Math.ceil(SR * 0.08)), new Ring(Math.ceil(SR * 0.08))];
      return {
        set(p) { r = Math.pow(2, (p.st + p.ct / 100) / 12); },
        run(L, R, n) { for (let i = 0; i < n; i++) { D[0].w(L[i]); D[1].w(R[i]); ph = wrap(ph + (1 - r) / W); const q = wrap(ph + 0.5), a = Math.sin(Math.PI * ph), g = a * a, h = 1 - g; L[i] = D[0].r(ph * W + 2) * g + D[0].r(q * W + 2) * h; R[i] = D[1].r(ph * W + 2) * g + D[1].r(q * W + 2) * h; } },
        reset() { D.forEach((x) => x.reset()); ph = 0; },
      };
    },
    glit() {
      // 間隔ごとに、番号から決まる乱数で「何をするか」を選ぶ。同じ番号なら、いつも同じ結果になる
      const LEN = [4, 2, 1, 0.5, 0.25], N = Math.ceil(SR * 13), D = [new Ring(N), new Ring(N)]; let p: P = {}, step = -1, mode = 0, sl = 1, t = 0, w = 0;
      const rnd = (a: number, b: number): number => { let h = (Math.imul(a + 1, 374761393) + Math.imul(b + 7, 668265263) + Math.imul(Math.round(p.sd), 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
      return {
        set(q) { p = { ...q }; },
        run(L, R, n, T) {
          const u = LEN[Math.round(p.sy)], d = T.bpm / 60 / SR, len = (u * 60 * SR) / T.bpm;
          for (let i = 0; i < n; i++) {
            D[0].w(L[i]); D[1].w(R[i]); const b = T.b + d * i, s = T.on ? Math.floor(b / u + 1e-6) : -1;
            if (s !== step) { step = s; t = s < 0 ? 0 : Math.max(0, Math.round((b - s * u) / d)); mode = 0; if (s >= 0 && rnd(s, 1) * 100 < p.pr) { const W = [p.rp, p.rv, p.st], x = rnd(s, 2) * (W[0] + W[1] + W[2]); mode = W[0] + W[1] + W[2] <= 0 ? 0 : x < W[0] ? 1 : x < W[0] + W[1] ? 2 : 3; sl = Math.max(64, Math.round(len / [2, 3, 4, 8][Math.floor(rnd(s, 3) * 4)])); } }
            let back = 0, g = 1;
            if (mode === 1) { back = t - (t % sl); const q = t % sl; g = t < sl ? 1 : Math.min(1, q / 96, (sl - q) / 96); }
            else if (mode === 2) { back = 2 * t; g = Math.min(1, t / 96, Math.max(0, len - t) / 96); }
            else if (mode === 3) { back = Math.min(t, len) ** 2 / (2 * len); g = Math.min(1, Math.max(0, len - t) / 400); }
            // 繰り返しなどに入る・戻るときの「プチッ」を防ぐ
            w += ((mode ? 1 : 0) - w) * 0.02; t++;
            if (w > 1e-3 && back < N - 4) { const e = back + 1; L[i] = L[i] * (1 - w) + D[0].r(e) * g * w; R[i] = R[i] * (1 - w) + D[1].r(e) * g * w; }
          }
        },
        reset() { D.forEach((x) => x.reset()); step = -1; mode = 0; w = 0; },
      };
    },
  };
}

/** EQ の 6 つの帯域 */
export function eqBands(p: P): { on: boolean; t: string; f: number; g: number; q: number }[] {
  return [{ on: p.lc >= 10, t: 'hp', f: p.lc, g: 0, q: R2 }, { on: Math.abs(p.lsg) > 0.01, t: 'ls', f: p.lsf, g: p.lsg, q: 1 }, { on: Math.abs(p.p1g) > 0.01, t: 'peak', f: p.p1f, g: p.p1g, q: p.p1q }, { on: Math.abs(p.p2g) > 0.01, t: 'peak', f: p.p2f, g: p.p2g, q: p.p2q }, { on: Math.abs(p.hsg) > 0.01, t: 'hs', f: p.hsf, g: p.hsg, q: 1 }, { on: p.hc >= 10, t: 'lp', f: p.hc, g: 0, q: R2 }];
}
/** EQ の周波数特性（dB）。画面の線を描く */
export function eqResponse(p: P, fs: number[], SR = 48000): number[] {
  const out = fs.map(() => 0);
  for (const x of eqBands(p)) {
    if (!x.on) continue; const k = bqCoefs(x.t, x.f, x.g, x.q, SR);
    fs.forEach((f, i) => { const w = (TAU * f) / SR, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w), nr = k[0] + k[1] * c1 + k[2] * c2, ni = k[1] * s1 + k[2] * s2, dr = 1 + k[3] * c1 + k[4] * c2, di = k[3] * s1 + k[4] * s2; out[i] += 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di) + 1e-12); });
  }
  return out;
}

interface Slot { id: string; k: string; on: boolean; key: number; d: Dsp; to: P; cur: P; w: number; g: number; m: number }
/** エフェクトの列。同じ id・種類のものは、鳴っている途中の状態を引き継ぐ */
export class Chain {
  private fx: Slot[] = []; private K: Record<string, () => Dsp>; private DL = new Float32Array(BLOCK); private DR = new Float32Array(BLOCK); private first = true;
  constructor(readonly SR: number) { this.K = kit(SR); }
  update(specs: Spec[]): void {
    const old = new Map(this.fx.map((f) => [f.id + '|' + f.k, f]));
    this.fx = specs.filter((s) => this.K[s.k]).map((s) => {
      let f = old.get(s.id + '|' + s.k);
      if (!f) { f = { id: s.id, k: s.k, on: s.on, key: s.key ?? -1, d: this.K[s.k](), to: { ...s.p }, cur: { ...s.p }, w: this.first && s.on ? 1 : 0, g: outGain(s.p), m: mixOf(s.p) }; f.d.set(f.cur); }
      f.on = s.on; f.key = s.key ?? -1; f.to = { ...s.p }; return f;
    });
    this.first = false;
  }
  /** 一部の項目だけを変える（オートメーション） */
  param(id: string, p: P): void { const f = this.fx.find((x) => x.id === id); if (f) Object.assign(f.to, p); }
  start(T: Time): void { this.fx.forEach((f) => f.d.start?.(T)); }
  /** 圧縮している量（dB） */
  gr(): Record<string, number> { const o: Record<string, number> = {}; for (const f of this.fx) if (f.d.gr != null && f.w > 0) o[f.id] = f.d.gr; return o; }
  get active(): boolean { return this.fx.some((f) => f.on || f.w > 0); }
  run(L: A, R: A, n: number, T: Time, keys: ([A, A] | null)[] = []): void {
    for (const f of this.fx) {
      if (!f.on && f.w <= 0) continue;
      // 値はゆっくり近づける（つまみを動かしたときの雑音を防ぐ）。選択肢はすぐに切り替える
      let ch = false; const D = FX[f.k].p;
      for (const q in f.to) { const a = f.cur[q], b = f.to[q]; if (a === b) continue; ch = true; const d = D[q]; f.cur[q] = !d || d.o || d.int || Math.abs(b - a) < (d.b - d.a) * 1e-4 ? b : a + (b - a) * 0.3; }
      if (ch) f.d.set(f.cur);
      const { DL, DR } = this; DL.set(n === L.length ? L : L.subarray(0, n)); DR.set(n === R.length ? R : R.subarray(0, n));
      const k = f.key >= 0 ? keys[f.key] : null; f.d.run(L, R, n, T, k ? k[0] : null, k ? k[1] : null);
      if (!isFinite(L[n - 1] + R[n - 1])) { f.d.reset(); L.set(DL.subarray(0, n)); R.set(DR.subarray(0, n)); continue; }
      const w1 = f.on ? Math.min(1, f.w + n / (this.SR * 0.012)) : Math.max(0, f.w - n / (this.SR * 0.012)), g1 = outGain(f.cur), m1 = mixOf(f.cur);
      for (let i = 0; i < n; i++) { const x = (i + 1) / n, w = f.w + (w1 - f.w) * x, m = f.m + (m1 - f.m) * x, g = f.g + (g1 - f.g) * x, a = w * m * g, b = 1 - w + w * (1 - m) * g; L[i] = DL[i] * b + L[i] * a; R[i] = DR[i] * b + R[i] * a; }
      f.w = w1; f.g = g1; f.m = m1; if (!f.on && !f.w) f.d.reset();
    }
  }
}
const outGain = (p: P): number => (p.out == null ? 1 : p.out <= -60 ? 0 : db2(p.out));
const mixOf = (p: P): number => (p.mx == null ? 1 : p.mx / 100);
