// 鳴らす音の一覧と、書き出しの音。再生（ui/player.ts）と書き出しは、同じ一覧・同じ音・同じ音量の計算を使う
import { MIN_DB, type Fx, type Song, type Track } from './model';
import { isDrum, isNew, live, noteTail, only, padOf, renderNote, type Inst } from './inst';
import { songEnd } from './edit';
import { toSec } from './time';
import { BLOCK, Chain } from './fxdsp';
import { autoVals, fxTail, keysOf, known, specs, usable } from './fx';

/** 鳴らす音 1 つ。t・d は秒、end は余韻を含む終わり（秒）。key は同じ音かどうかの印 */
export interface Ev { key: string; tr: string; inst: Inst; p: number; v: number; t: number; d: number; end: number; from?: number; cut?: number }

/** 曲の a〜b 拍で鳴り始める音の一覧（時刻の順）。クリップと範囲の外は切る。a より前から続く音は a から鳴らす */
export function events(s: Song, a = 0, b = Infinity): Ev[] {
  const out: Ev[] = [], seen = new Map<string, number>();
  for (const tr of s.tracks) {
    const dr = isDrum(tr.inst), nw = isNew(tr.inst), li = live(tr.inst, s.bpm), kit = tr.inst.k === 'kit', M = new Map<number, [Inst, string]>(), from = out.length;
    const of = (p: number): [Inst, string] => { const q = kit ? p : -1; let r = M.get(q); if (!r) { const i = only(li, p); M.set(q, (r = [i, tr.id + JSON.stringify(i)])); } return r; };
    for (const c of tr.clips) for (const n of c.notes) {
      const x0 = c.at + n.t - c.off, x = Math.max(x0, c.at, a), y = Math.min(c.at + n.t - c.off + n.d, c.at + c.len, b);
      // 打楽器は鳴り始めだけで決まるので、途中からは鳴らさない
      if (y - x < 1e-4 || (dr && x0 < x - 1e-4)) continue;
      const t = toSec(x, s.bpm), d = toSec(y - x, s.bpm), [inst, ik] = of(n.p), k = `${ik}|${n.p}|${n.v}|${t.toFixed(5)}|${dr ? 0 : d.toFixed(5)}`, q = seen.get(k) || 0;
      seen.set(k, q + 1);
      out.push({ key: k + '|' + q, tr: tr.id, inst, p: n.p, v: n.v, t, d, end: t + noteTail(inst, n.p, d) });
    }
    if (nw && (kit || li.p?.mo)) out.splice(from, Infinity, ...single(out.slice(from), li));
  }
  return out.sort((p, q) => p.t - q.t);
}

/** 1 音だけ鳴る音源・ドラムの同じグループ：次の音が鳴ったら、前の音を止める */
function single(L: Ev[], i: Inst): Ev[] {
  const last = new Map<number, Ev>(), out: Ev[] = [], kit = i.k === 'kit'; L.sort((p, q) => p.t - q.t || p.p - q.p);
  for (const e of L) {
    const g = kit ? padOf(i, e.p)?.p.ch || 0 : 1, l = g ? last.get(g) : undefined; if (g) last.set(g, e); out.push(e); if (!l) continue;
    // 同時に鳴る音は、高い方だけにする
    if (e.t - l.t < 1e-3) { if (!kit) { out.splice(out.indexOf(l), 1); if (l.from != null) e.from = l.from; } continue; }
    if (!kit && l.t + l.d > e.t - 0.03) e.from = l.p;
    if (l.end > e.t) { l.cut = e.t - l.t; l.end = e.t + 0.006; if (!kit) l.d = Math.min(l.d, l.cut); }
  }
  for (const e of out) { if (e.cut != null) e.key += '|c' + e.cut.toFixed(5); if (e.from != null) e.key += '|f' + e.from; } return out;
}

export const dbLin = (db: number): number => (db <= MIN_DB ? 0 : Math.pow(10, db / 20));
export const linDb = (x: number): number => (x > 0 ? 20 * Math.log10(x) : -Infinity);
/** トラックの左右の音量（フェーダー・左右・ミュート・ソロ） */
export function trackGain(s: Song, t: Track): [number, number] {
  if (t.mute || (!t.solo && s.tracks.some((x) => x.solo))) return [0, 0];
  const g = dbLin(t.vol);
  return [g * Math.min(1, 1 - t.pan), g * Math.min(1, 1 + t.pan)];
}

export type Snd = Pick<Ev, 'inst' | 'p' | 'v' | 'd' | 'from' | 'cut'>;
/** 音 1 つの波形。同じ高さ・強さ・長さの音は使い回す（合計 180 秒ぶんまで。古いものから捨てる） */
export class NoteCache {
  private m = new Map<string, [Float32Array, Float32Array]>();
  private n = 0;
  constructor(readonly sr: number) {}
  id(e: Snd): string { return `${JSON.stringify(e.inst)}|${e.p}|${e.v}|${isDrum(e.inst) ? 0 : Math.round(e.d * this.sr)}|${e.cut ?? ''}|${e.from ?? ''}`; }
  has(k: string): boolean { return this.m.has(k); }
  get(e: Snd): [Float32Array, Float32Array] {
    const k = this.id(e), h = this.m.get(k);
    if (h) { this.m.delete(k); this.m.set(k, h); return h; }
    return this.put(k, renderNote(e.inst, e, this.sr));
  }
  put(k: string, r: [Float32Array, Float32Array]): [Float32Array, Float32Array] {
    if (this.m.has(k)) return r; this.m.set(k, r); this.n += r[0].length;
    for (const [q, x] of this.m) { if (this.n <= this.sr * 180 || q === k) break; this.m.delete(q); this.n -= x[0].length; }
    return r;
  }
}

/** a〜b 拍を書き出す長さ（秒）。tail なら余韻の終わりまで（エフェクトの響きは目安） */
export function mixLen(s: Song, a: number, b: number, tail: boolean): number {
  const t0 = toSec(a, s.bpm), end = toSec(b, s.bpm); if (!tail) return end - t0;
  const T = new Map(s.tracks.map((t) => { const g = trackGain(s, t); return [t.id, g[0] || g[1] ? fxTail(t.fx, s.bpm) : -1]; }));
  return events(s, a, b).reduce((m, e) => { const x = T.get(e.tr) as number; return x < 0 ? m : Math.max(m, e.end + x); }, end) + fxTail(s.master.fx, s.bpm) - t0;
}
export const hasFxTail = (s: Song): boolean => [s.master, ...s.tracks].some((x) => fxTail(x.fx, s.bpm) > 0);

type LR = [Float32Array, Float32Array];
/** a〜b 拍の音を作る。少しずつ作り、step（0〜1）を呼ぶ。step が false を返したら中止して null */
export async function mixdown(s: Song, sr: number, a = 0, b = songEnd(s), tail = true, step?: (k: number) => Promise<boolean>): Promise<LR | null> {
  const n = Math.max(1, Math.ceil(mixLen(s, a, b, tail) * sr - 1e-6)), out: LR = [new Float32Array(n), new Float32Array(n)], t0 = toSec(a, s.bpm), C = new NoteCache(sr);
  const by = new Map<string, Ev[]>(s.tracks.map((t) => [t.id, []])); for (const e of events(s, a, b)) by.get(e.tr)?.push(e);
  const on = s.tracks.filter((t) => trackGain(s, t).some((x) => x)), total = on.length + (usable(s.master.fx) ? 1 : 0) || 1;
  let last = Date.now(), done = 0;
  const wait = async (k: number): Promise<boolean> => { if (!step || Date.now() - last < 40) return true; const r = await step((done + k) / total); last = Date.now(); return r; };
  const dry = async (id: string, to: LR, gl: number, gr: number, w: number): Promise<boolean> => {
    const L = by.get(id) || [];
    for (let i = 0; i < L.length; i++) {
      const [x, y] = C.get(L[i]), o = Math.round((L[i].t - t0) * sr), c = Math.min(x.length, n - o);
      for (let j = 0; j < c; j++) { to[0][o + j] += x[j] * gl; to[1][o + j] += y[j] * gr; }
      if (!(await wait((w * i) / L.length))) return false;
    }
    return true;
  };
  const wet = async (fx: Fx[], own: string, x: LR, w: number): Promise<boolean> => {
    const ks = keysOf(s, own, fx), K: LR[] = [];
    for (const k of ks) { const z: LR = [new Float32Array(n), new Float32Array(n)]; if (!(await dry(k, z, 1, 1, w))) return false; K.push(z); }
    const c = new Chain(sr), au = known(fx).filter((f) => f.auto), T = { b: a, bpm: s.bpm, on: true }; c.update(specs(fx, ks, a)); c.start(T);
    for (let i = 0, q = 0; i < n; i += BLOCK, q++) {
      const m = Math.min(BLOCK, n - i); T.b = a + (i / sr / 60) * s.bpm;
      if (!(q & 3)) for (const f of au) c.param(f.id, autoVals(f, T.b));
      c.run(x[0].subarray(i, i + m), x[1].subarray(i, i + m), m, T, K.map((z) => [z[0].subarray(i, i + m), z[1].subarray(i, i + m)]));
      if (!(q & 63) && !(await wait(w + ((1 - w) * i) / n))) return false;
    }
    return true;
  };
  for (const t of on) {
    const [gl, gr] = trackGain(s, t);
    if (!usable(t.fx)) { if (!(await dry(t.id, out, gl, gr, 1))) return null; }
    else {
      const x: LR = [new Float32Array(n), new Float32Array(n)]; if (!(await dry(t.id, x, 1, 1, 0.3)) || !(await wet(t.fx, t.id, x, 0.3))) return null;
      for (let i = 0; i < n; i++) { out[0][i] += x[0][i] * gl; out[1][i] += x[1][i] * gr; }
    }
    done++;
  }
  if (usable(s.master.fx) && !(await wet(s.master.fx, '', out, 0))) return null;
  const m = dbLin(s.master.vol); if (m !== 1) for (const c of out) for (let i = 0; i < n; i++) c[i] *= m;
  if (!tail || !hasFxTail(s)) return out;
  // 響きの長さは目安なので、聞こえなくなったあと（−80 dB より小さいところ）を切る
  let e = n; const lo = Math.min(n, Math.ceil((toSec(b, s.bpm) - t0) * sr)); while (e > lo && Math.abs(out[0][e - 1]) < 1e-4 && Math.abs(out[1][e - 1]) < 1e-4) e--;
  return [out[0].slice(0, e), out[1].slice(0, e)];
}
export function peakOf(x: Float32Array[]): number { let m = 0; for (const c of x) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > m) m = a; } return m; }
