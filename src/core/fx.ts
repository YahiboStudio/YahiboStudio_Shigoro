// エフェクトとオートメーション（画面・再生・書き出しで使う計算）
import type { Fx, Pt, Song } from './model';
import { FX, SYNC, fromPos, toPos, type Param } from './fxdefs';
import type { Spec } from './fxdsp';

/** この版で使えるエフェクトだけ */
export const known = (L: Fx[]): Fx[] => L.filter((f) => Object.hasOwn(FX, f.k));
export const usable = (L: Fx[]): boolean => L.some((f) => f.on && Object.hasOwn(FX, f.k));
/** b 拍での値。点と点の間は、つまみの目盛りの上でまっすぐつなぐ */
export function autoAt(d: Param, L: Pt[], b: number): number {
  if (b <= L[0].t) return L[0].v;
  let lo = 0, hi = L.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m].t <= b) lo = m; else hi = m; }
  const p = L[lo], q = L[lo + 1]; if (!q || d.o) return p.v;
  const k = (b - p.t) / Math.max(1e-9, q.t - p.t), x = toPos(d, p.v) + (toPos(d, q.v) - toPos(d, p.v)) * k;
  return d.int ? fromPos(d, x) : d.log ? d.a * Math.pow(d.b / d.a, x) : d.a + (d.b - d.a) * x;
}
export function autoVals(f: Fx, b: number): Record<string, number> { const o: Record<string, number> = {}, D = FX[f.k].p; for (const q in f.auto) if (D[q] && f.auto[q].length) o[q] = autoAt(D[q], f.auto[q], b); return o; }
/** ダッキングのきっかけにするトラックの一覧（自分自身と、ないトラックは除く） */
export const keysOf = (s: Song, own: string, L: Fx[]): string[] => [...new Set(known(L).flatMap((f) => (f.k === 'duck' && f.src && f.src !== own && s.tracks.some((t) => t.id === f.src) ? [f.src] : [])))].slice(0, 4);
export const specs = (L: Fx[], keys: string[], b: number): Spec[] => known(L).map((f) => ({ id: f.id, k: f.k, on: f.on, p: { ...f.p, ...autoVals(f, b) }, key: f.src ? keys.indexOf(f.src) : -1 }));
/** 音が止まってから残る響きの長さ（秒）の目安 */
export function fxTail(L: Fx[], bpm: number): number {
  let t = 0;
  for (const f of known(L)) {
    if (!f.on) continue; const hi = (q: string): number => Math.max(f.p[q], ...(f.auto?.[q] || []).map((x) => x.v));
    if (f.k === 'rev') t += hi('dc') + hi('pd') / 1000;
    else if (f.k === 'dly') { const g = hi('fb') / 100, d = f.auto?.sy ? 240 / bpm : ((SYNC[Math.round(f.p.sy)] || 0) * 60) / bpm || hi('tm') / 1000; t += d * (1 + (g > 0.01 ? Math.log(0.001) / Math.log(g) : 0)); }
    else t += 0.1;
  }
  return Math.min(t, 30);
}
