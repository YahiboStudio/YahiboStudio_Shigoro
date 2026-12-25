import { describe, expect, it } from 'vitest';
import { FX, defaults, fmt, fromPos, toPos } from './fxdefs';
import { BLOCK, Chain, eqResponse, type Spec } from './fxdsp';
import { autoAt, fxTail, keysOf } from './fx';
import { mixdown } from './mixdown';
import { newFx, newSong, parseSong, writeSong, type Song } from './model';

const SR = 48000;
type LR = [Float32Array, Float32Array];
const sig = (n: number, f: (i: number) => number, g = f): LR => [Float32Array.from({ length: n }, (_, i) => f(i)), Float32Array.from({ length: n }, (_, i) => g(i))];
const sine = (hz: number, a = 0.5, n = SR): LR => sig(n, (i) => a * Math.sin((2 * Math.PI * hz * i) / SR));
function run(sp: Spec[], x: LR, bpm = 120, keys: LR[] = []): LR {
  const c = new Chain(SR), T = { b: 0, bpm, on: true }, y: LR = [x[0].slice(), x[1].slice()]; c.update(sp); c.start(T);
  for (let i = 0; i < y[0].length; i += BLOCK) { const m = Math.min(BLOCK, y[0].length - i); T.b = ((i / SR) * bpm) / 60; c.run(y[0].subarray(i, i + m), y[1].subarray(i, i + m), m, T, keys.map((k) => [k[0].subarray(i, i + m), k[1].subarray(i, i + m)])); }
  return y;
}
const sp = (k: string, p: Record<string, number> = {}, key = -1): Spec => ({ id: 'a', k, on: true, p: { ...defaults(k), ...p }, key });
const rms = (x: Float32Array, a = 0, b = x.length): number => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
const db = (x: number): number => 20 * Math.log10(x + 1e-12);
const peak = (x: Float32Array, a = 0, b = x.length): number => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i])); return m; };
/** hz の成分の大きさ */
const tone = (x: Float32Array, hz: number, a = SR / 2, n = SR / 2): number => { let c = 0, s = 0; for (let i = 0; i < n; i++) { const w = (2 * Math.PI * hz * i) / SR; c += x[a + i] * Math.cos(w); s += x[a + i] * Math.sin(w); } return (2 * Math.hypot(c, s)) / n; };

describe('エフェクト', () => {
  it('どの種類も、どの値でも、壊れた値や大きすぎる音にならない', () => {
    let q = 1; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647, x = sig(SR / 2, () => rnd() - 0.5, () => rnd() - 0.5);
    for (const k in FX) for (const way of [0, 1, 2]) {
      const p = Object.fromEntries(Object.entries(FX[k].p).map(([n, d]) => [n, way === 0 ? d.d : n === 'out' ? 0 : fromPos(d, way === 1 ? 1 : rnd())])), y = run([sp(k, p)], x);
      expect(y[0].every(isFinite) && y[1].every(isFinite), k).toBe(true); expect(peak(y[0]), k + way).toBeLessThan(40);
    }
  });
  it('原音との割合が 0 なら元の音のまま、オフでも元の音のまま', () => {
    const x = sine(440, 0.5, 4800);
    for (const k in FX) { if (FX[k].p.mx) { const y = run([sp(k, { mx: 0 })], x); expect(Math.max(...y[0].map((v, i) => Math.abs(v - x[0][i]))), k).toBeLessThan(1e-6); } expect(run([{ ...sp(k), on: false }], x)[0]).toEqual(x[0]); }
  });
  it('EQ は、画面の線と同じだけ音量を変える', () => {
    const p = { ...defaults('eq'), p1f: 1000, p1g: 9, hsg: -6, lc: 100 };
    for (const f of [60, 1000, 12000]) expect(db(tone(run([sp('eq', p)], sine(f, 0.2))[0], f) / 0.2)).toBeCloseTo(eqResponse(p, [f], SR)[0], 1);
  });
  it('フィルターは、種類ごとに正しい側を弱める', () => {
    const g = (ty: number, f: number) => db(tone(run([sp('filt', { ty, f: 1000, q: 25 })], sine(f, 0.2))[0], f) / 0.2);
    expect(g(0, 100)).toBeGreaterThan(-1); expect(g(0, 8000)).toBeLessThan(-50); expect(g(1, 100)).toBeLessThan(-50); expect(g(1, 8000)).toBeGreaterThan(-2); expect(g(3, 1000)).toBeLessThan(-30);
  });
  it('コンプレッサーは比率どおりに下げ、リミッターは上限を超えない', () => {
    const y = run([sp('comp', { th: -20, ra: 4, kn: 0, at: 1, re: 2000 })], sine(1000, 1)); expect(db(peak(y[0], SR / 2))).toBeCloseTo(-15, 0);
    expect(peak(run([sp('lim', { gn: 24, ce: -1 })], sine(100, 1))[0])).toBeLessThanOrEqual(Math.pow(10, -1 / 20) + 1e-6);
  });
  it('帯域別コンプレッサーは、圧縮しなければ音の高さごとの音量を変えない', () => {
    for (const f of [50, 200, 700, 2500, 9000]) expect(db(tone(run([sp('mb', { t1: 0, t2: 0, t3: 0, ra: 1 })], sine(f, 0.2))[0], f) / 0.2)).toBeCloseTo(0, 1);
  });
  it('ダッキングは、きっかけの音が鳴っている間だけ下げる', () => {
    const x = sine(440, 0.5), k = sig(SR, (i) => (i < SR / 2 ? 0.8 * Math.sin(i / 20) : 0)), y = run([sp('duck', { am: -12, at: 1, re: 50 }, 0)], x, 120, [k]);
    expect(db(rms(y[0], 12000, 20000) / rms(x[0], 12000, 20000))).toBeCloseTo(-12, 0); expect(db(rms(y[0], 44000) / rms(x[0], 44000))).toBeCloseTo(0, 0);
  });
  it('ディレイはテンポに合い、リバーブは指定の長さで 60 dB 小さくなる', () => {
    const imp = sig(SR * 4, (i) => (i === 0 ? 1 : 0)), d = run([sp('dly', { sy: 4, fb: 0, mx: 100, tn: 20000, lo: 20 })], imp, 120)[0]; let at = 0; d.forEach((v, i) => { if (Math.abs(v) > Math.abs(d[at])) at = i; });
    expect(Math.abs(at - 24000)).toBeLessThan(4);
    for (const ty of [0, 1, 2]) { const r = run([sp('rev', { ty, dc: 2, pd: 0, dm: 20000, mx: 100 })], imp)[0], a = db(rms(r, 0.3 * SR, 0.5 * SR)), b = db(rms(r, 1.3 * SR, 1.5 * SR)); expect(a - b, '種類 ' + ty).toBeGreaterThan(24); expect(a - b, '種類 ' + ty).toBeLessThan(38); }
  });
  it('ひずみは、折り返しの雑音が倍音よりずっと小さい', () => {
    const f = 5000, y = run([sp('sat', { dr: 24, tn: 20000 })], sine(f, 0.5))[0];
    // 5 kHz の 7・9・11 倍音（35・45・55 kHz）が折り返すと 13・3・7 kHz に出る
    for (const a of [13000, 3000, 7000]) expect(db(tone(y, a) / tone(y, f)), String(a)).toBeLessThan(-50);
    for (const h of [100, 5000, 15000]) expect(db(tone(run([sp('sat', { dr: 0, tn: 20000 })], sine(h, 0.02))[0], h) / 0.02), String(h)).toBeGreaterThan(-3); expect(db(tone(y, 15000) / tone(y, f))).toBeGreaterThan(-20);
  });
  it('ピッチシフトは高さを変え、広がり 0 はモノラルになる', () => {
    const y = run([sp('pitch', { st: 12, mx: 100 })], sine(440))[0], e = (h: number) => Math.max(...Array.from({ length: 41 }, (_, i) => tone(y, h - 40 + i * 2))); expect(e(880)).toBeGreaterThan(e(440) * 5);
    const z = run([sp('wide', { w: 0 })], sig(4800, (i) => Math.sin(i / 9), (i) => Math.sin(i / 5))); expect(peak(z[0].map((v, i) => v - z[1][i]), 0)).toBeLessThan(1e-6);
  });
  it('グリッチは、同じ番号なら同じ音、違う番号なら違う音になる', () => {
    const x = sig(SR * 2, (i) => Math.sin(i / 30 + (i * i) / 4e8)), g = (sd: number) => run([sp('glit', { pr: 100, sd })], x)[0]; expect(g(3)).toEqual(g(3)); expect(g(3)).not.toEqual(g(4)); expect(g(3)).not.toEqual(x[0]);
  });
  it('つまみの位置と値は、行き来しても変わらない', () => {
    for (const k in FX) for (const [n, d] of Object.entries(FX[k].p)) { expect(d.d, k + n).toBeGreaterThanOrEqual(d.a); expect(d.d, k + n).toBeLessThanOrEqual(d.b); expect(fromPos(d, toPos(d, d.d)), k + '.' + n).toBeCloseTo(d.d, 5); expect(fmt(d, d.d), k + n).not.toMatch(/undefined|NaN/); }
  });
});

describe('曲とエフェクト', () => {
  const song = (): Song => { const s = newSong(); s.tracks.forEach((t) => { t.clips = [{ id: t.id + 'c', at: 0, len: 4, off: 0, notes: [{ p: t.inst.k === 'drums' ? 36 : 60, t: 0, d: 1, v: 100 }] }]; }); return s; };
  it('エフェクトのない曲は、前の保存から開いても同じ音になる', async () => {
    const s = song(), old = JSON.parse(writeSong(s)); old.tracks.forEach((t: Record<string, unknown>) => { delete t.fx; }); delete old.master.fx; const p = parseSong(JSON.stringify(old)); expect(p).toEqual(s);
    expect(await mixdown(p, 8000)).toEqual(await mixdown(s, 8000));
  });
  it('保存して開いても、値・オートメーション・知らないエフェクトが残る', () => {
    const s = song(), f = newFx('filt'); f.auto = { f: [{ t: 0, v: 200 }, { t: 4, v: 8000 }] }; s.tracks[2].fx = [f, { id: 'zz', k: '未来の種類', on: true, p: { a: 1 } }]; s.master.fx = [newFx('lim')]; expect(parseSong(writeSong(s))).toEqual(s);
    const b = JSON.parse(writeSong(s)); b.tracks[2].fx[0].p = { f: 1e9, ty: 'x' }; b.tracks[2].fx[0].auto = { f: [{ t: 'a' }], no: [{ t: 0, v: 1 }] }; const q = parseSong(JSON.stringify(b)).tracks[2].fx[0]; expect(q.p.f).toBe(20000); expect(q.p.ty).toBe(0); expect(q.auto).toBeUndefined();
  });
  it('オートメーションは、点の間をつまみの目盛りでつなぐ', () => {
    const d = FX.filt.p.f, L = [{ t: 0, v: 200 }, { t: 4, v: 20000 }]; expect(autoAt(d, L, -1)).toBe(200); expect(autoAt(d, L, 2)).toBeCloseTo(2000, 0); expect(autoAt(d, L, 9)).toBe(20000); expect(autoAt(FX.dly.p.sy, [{ t: 0, v: 3 }, { t: 4, v: 5 }], 3)).toBe(3);
  });
  it('書き出しに効き、響きの終わりまで書き出す', async () => {
    const s = song(); s.tracks = [s.tracks[2]]; const a = (await mixdown(s, 16000)) as LR; s.tracks[0].fx = [newFx('rev')]; s.tracks[0].fx[0].p.dc = 8; const b = (await mixdown(s, 16000)) as LR; expect(fxTail(s.tracks[0].fx, 120)).toBeGreaterThan(1.9); expect(b[0].length).toBeGreaterThan(a[0].length);
    s.tracks[0].fx = [newFx('eq')]; s.tracks[0].fx[0].auto = { out: [{ t: 0, v: 0 }, { t: 0.4, v: -60 }] }; const c = (await mixdown(s, 16000)) as LR; expect(rms(c[0], 100, 1000)).toBeGreaterThan(0.001); expect(peak(c[0], 5000)).toBeLessThan(2e-4);
  });
  it('ダッキングのきっかけは、自分自身とないトラックを除く', () => { const s = song(), f = newFx('duck'), t = s.tracks[1]; f.src = t.id; expect(keysOf(s, t.id, [f])).toEqual([]); f.src = 'ない'; expect(keysOf(s, t.id, [f])).toEqual([]); f.src = s.tracks[0].id; expect(keysOf(s, t.id, [f])).toEqual([f.src]); });
});
