// エフェクトを鳴らす AudioWorklet。計算は core/fxdsp.ts（書き出しと同じ）
import { BLOCK, Chain, type Spec, type Time } from '../core/fxdsp';

declare const sampleRate: number, currentTime: number;
declare class AudioWorkletProcessor { port: MessagePort }
declare function registerProcessor(n: string, c: unknown): void;
/** specs：今のエフェクト。t：時刻 c に b 拍から（再生の始まり）。q：時刻順のオートメーション。clear：先の分を取り消す */
export interface Msg { specs?: Spec[]; bpm?: number; t?: { c: number; b: number } | null; q?: [number, string, Record<string, number>][]; clear?: boolean; end?: boolean }

registerProcessor('shigoro-fx', class extends AudioWorkletProcessor {
  c = new Chain(sampleRate); T: Time = { b: 0, bpm: 120, on: false }; at: { c: number; b: number } | null = null; q: NonNullable<Msg['q']> = []; end = false; n = 0; had = false;
  L = new Float32Array(BLOCK); R = new Float32Array(BLOCK);
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Msg>) => {
      const d = e.data; if (d.end) this.end = true; if (d.clear) this.q = []; if (d.bpm) this.T.bpm = d.bpm; if (d.specs) this.c.update(d.specs);
      if (d.t) { this.at = d.t; this.T.on = false; } else if (d.t === null) { this.at = null; this.T.on = false; } if (d.q) this.q.push(...d.q);
    };
  }
  process(I: Float32Array[][], O: Float32Array[][]): boolean {
    if (this.end) return false;
    const o = O[0], n = o[0].length, x = I[0], { L, R, T } = this;
    if (x.length) { L.set(x[0]); R.set(x[1] || x[0]); } else { L.fill(0); R.fill(0); }
    if (this.at && currentTime + n / sampleRate > this.at.c) { T.on = true; T.b = this.at.b + ((currentTime - this.at.c) * T.bpm) / 60; this.at = null; this.c.start(T); }
    while (this.q.length && this.q[0][0] <= currentTime) { const [, id, p] = this.q.shift() as [number, string, Record<string, number>]; this.c.param(id, p); }
    this.c.run(L, R, n, T, I.slice(1).map((k) => (k.length ? [k[0], k[1] || k[0]] : null)));
    T.b += (n / sampleRate / 60) * T.bpm; o[0].set(L); o[1]?.set(R);
    // 圧縮している量を、画面のメーターに送る
    if (++this.n % 12 === 0) { const g = this.c.gr(), has = Object.keys(g).length > 0; if (has || this.had) this.port.postMessage(g); this.had = has; }
    return true;
  }
});
