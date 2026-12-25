// 鳴らす音の一覧と、書き出しの音。再生（ui/player.ts）と書き出しは、同じ一覧・同じ音・同じ音量の計算を使う
import { MIN_DB, type Song, type Track } from './model';
import { addNote, isDrum, noteTail, type Inst } from './synth';
import { songEnd } from './edit';
import { toSec } from './time';

/** 鳴らす音 1 つ。t・d は秒、end は余韻を含む終わり（秒）。key は同じ音かどうかの印 */
export interface Ev { key: string; tr: string; inst: Inst; p: number; v: number; t: number; d: number; end: number }

/** 曲の a〜b 拍で鳴り始める音の一覧（時刻の順）。クリップと範囲の外は切る。a より前から続く音は a から鳴らす */
export function events(s: Song, a = 0, b = Infinity): Ev[] {
  const out: Ev[] = [], seen = new Map<string, number>();
  for (const tr of s.tracks) {
    const dr = isDrum(tr.inst), ik = tr.id + JSON.stringify(tr.inst);
    for (const c of tr.clips) for (const n of c.notes) {
      const x0 = c.at + n.t - c.off, x = Math.max(x0, c.at, a), y = Math.min(c.at + n.t - c.off + n.d, c.at + c.len, b);
      // 打楽器は鳴り始めだけで決まるので、途中からは鳴らさない
      if (y - x < 1e-4 || (dr && x0 < x - 1e-4)) continue;
      const t = toSec(x, s.bpm), d = toSec(y - x, s.bpm), k = `${ik}|${n.p}|${n.v}|${t.toFixed(5)}|${dr ? 0 : d.toFixed(5)}`, q = seen.get(k) || 0;
      seen.set(k, q + 1);
      out.push({ key: k + '|' + q, tr: tr.id, inst: tr.inst, p: n.p, v: n.v, t, d, end: t + noteTail(tr.inst, n.p, d) });
    }
  }
  return out.sort((p, q) => p.t - q.t);
}

export const dbLin = (db: number): number => (db <= MIN_DB ? 0 : Math.pow(10, db / 20));
export const linDb = (x: number): number => (x > 0 ? 20 * Math.log10(x) : -Infinity);
/** トラックの左右の音量（フェーダー・左右・ミュート・ソロ） */
export function trackGain(s: Song, t: Track): [number, number] {
  if (t.mute || (!t.solo && s.tracks.some((x) => x.solo))) return [0, 0];
  const g = dbLin(t.vol);
  return [g * Math.min(1, 1 - t.pan), g * Math.min(1, 1 + t.pan)];
}

/** 音 1 つの波形。同じ高さ・強さ・長さの音は使い回す（合計 120 秒ぶんまで。古いものから捨てる） */
export class NoteCache {
  private m = new Map<string, [Float32Array, Float32Array]>();
  private n = 0;
  constructor(readonly sr: number) {}
  get(e: Pick<Ev, 'inst' | 'p' | 'v' | 'd'>): [Float32Array, Float32Array] {
    const len = Math.round(e.d * this.sr), k = `${JSON.stringify(e.inst)}|${e.p}|${e.v}|${isDrum(e.inst) ? 0 : len}`, h = this.m.get(k);
    if (h) { this.m.delete(k); this.m.set(k, h); return h; }
    const n = Math.max(1, Math.ceil(noteTail(e.inst, e.p, e.d) * this.sr)), L = new Float32Array(n), R = new Float32Array(n);
    addNote(e.inst, e.p, e.v, e.d, 0, 0, L, R, n, this.sr);
    const r: [Float32Array, Float32Array] = [L, R];
    this.m.set(k, r); this.n += n;
    for (const [q, x] of this.m) { if (this.n <= this.sr * 120 || q === k) break; this.m.delete(q); this.n -= x[0].length; }
    return r;
  }
}

/** a〜b 拍を書き出す長さ（秒）。tail なら余韻の終わりまで */
export function mixLen(s: Song, a: number, b: number, tail: boolean): number {
  const t0 = toSec(a, s.bpm), end = toSec(b, s.bpm);
  return (tail ? events(s, a, b).reduce((m, e) => { const g = trackGain(s, s.tracks.find((t) => t.id === e.tr) as Track); return g[0] || g[1] ? Math.max(m, e.end) : m; }, end) : end) - t0;
}
/** a〜b 拍の音を作る。少しずつ作り、step（0〜1）を呼ぶ。step が false を返したら中止して null */
export async function mixdown(s: Song, sr: number, a = 0, b = songEnd(s), tail = true, step?: (k: number) => Promise<boolean>): Promise<[Float32Array, Float32Array] | null> {
  const n = Math.max(1, Math.ceil(mixLen(s, a, b, tail) * sr - 1e-6)), L = new Float32Array(n), R = new Float32Array(n), t0 = toSec(a, s.bpm);
  const G = new Map(s.tracks.map((t) => [t.id, trackGain(s, t)])), m = dbLin(s.master.vol), C = new NoteCache(sr), ev = events(s, a, b);
  let last = Date.now();
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i], [gl, gr] = G.get(e.tr) as [number, number];
    if (gl || gr) {
      const [x, y] = C.get(e), o = Math.round((e.t - t0) * sr), c = Math.min(x.length, n - o);
      for (let j = 0; j < c; j++) { L[o + j] += x[j] * gl * m; R[o + j] += y[j] * gr * m; }
    }
    if (step && Date.now() - last > 40) { if (!(await step(i / ev.length))) return null; last = Date.now(); }
  }
  return [L, R];
}
export function peakOf(x: Float32Array[]): number { let m = 0; for (const c of x) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > m) m = a; } return m; }
