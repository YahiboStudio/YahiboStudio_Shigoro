// 弾いた音をすぐに鳴らす。押した長さが決まっていないので、頭だけをその場で作って鳴らし、
// 続きは別の所で作って、同じ波形の途中からつなぐ
import { S, track } from './state';
import * as PL from './player';
import { isDrum, live, only, padOf, renderNote, smpsOf, type Inst } from '../core/inst';
import { svals, pvals, type Hit, type LR } from '../core/voice';
import { instOf } from '../core/synth';
import { sampleOf } from '../core/samples';
import type { Ask } from './notework';

interface Seg { src: AudioBufferSourceNode; g: GainNode }
interface Tone { id: number; tr: string; p: number; out: GainNode; seg: Seg | null; t: number; end: number; inst: Inst; e: Hit; rel: number; hold: boolean; grp: number; off: boolean }
const HEAD = 0.45, LONG = 20;
const tones = new Set<Tone>(); let seq = 0, wk: Worker | null | undefined; const given = new Set<string>();
/** 押している鍵（ピアノロールの鍵盤を光らせる） */
export const down = new Set<number>();
function worker(): Worker | null {
  if (wk === undefined) try { const w = new Worker(new URL('./notework.ts', import.meta.url), { type: 'module' }); wk = w; w.onmessage = ({ data }: MessageEvent<{ k: string; r: LR }>) => { const [id, last] = data.k.split(':').map(Number), n = [...tones].find((x) => x.id === id); if (n) join(n, data.r, !!last); }; w.onerror = () => { wk = null; }; } catch { wk = null; }
  return wk || null;
}
function ask(n: Tone, sr: number): void {
  const w = worker(); if (!w) return; const m = (x: Ask): void => w.postMessage(x); for (const i of smpsOf(n.inst)) if (!given.has(i)) { const s = sampleOf(i); if (s) { given.add(i); m({ smp: { id: i, name: s.name, sr: s.sr, ch: s.ch } }); } }
  m({ k: n.id + ':0', e: { inst: n.inst, ...n.e, lim: 3 }, sr }); m({ k: n.id + ':1', e: { inst: n.inst, ...n.e }, sr });
}
/** 作った波形を、いまの位置からつなぐ。last なら最後まで入っている */
function join(n: Tone, r: LR, last: boolean): void {
  const x = PL.port(n.tr).x, sr = x.sampleRate, b = x.createBuffer(2, r[0].length, sr); b.copyToChannel(r[0] as Float32Array<ArrayBuffer>, 0); b.copyToChannel(r[1] as Float32Array<ArrayBuffer>, 1);
  const k = n.seg ? Math.ceil((x.currentTime + 0.012 - n.t) * sr) : 0; if (!n.seg) n.t = Math.ceil((x.currentTime + 0.001) * sr) / sr; const at = n.t + k / sr; if (k >= r[0].length) { if (last) done(n); return; }
  const src = x.createBufferSource(), g = x.createGain(); src.buffer = b; src.connect(g); g.connect(n.out);
  if (n.seg) { const o = n.seg; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + 0.004); o.g.gain.setValueAtTime(1, at); o.g.gain.linearRampToValueAtTime(0, at + 0.004); o.src.stop(at + 0.006); }
  src.start(at, k / sr); const s = { src, g }; n.seg = s; n.end = last ? Infinity : n.t + r[0].length / sr; src.onended = () => { g.disconnect(); if (n.seg === s) done(n); };
}
function done(n: Tone): void { tones.delete(n); n.out.disconnect(); }
function fade(n: Tone, sec: number): void {
  const x = PL.port(n.tr).x, t = x.currentTime; n.off = true; n.out.gain.cancelScheduledValues(t); if (sec < 0.02) n.out.gain.setTargetAtTime(0, t, sec / 3); else n.out.gain.setValueCurveAtTime(Float32Array.from({ length: 65 }, (_, i) => (1 - i / 64) ** 2), t, sec);
  try { n.seg?.src.stop(t + sec + 0.03); } catch { /* 終わったあと */ }
}
/** 鳴らす。音を出せないときは false */
export function noteOn(p: number, v: number, from?: number): boolean {
  const t = track(); if (!t) return true; const { x, to } = PL.port(t.id); if (x.state !== 'running') return false;
  const inst = only(live(t.inst, S.song.bpm), p), dr = isDrum(inst), P = inst.k === 'synth' ? pvals(inst.p) : inst.k === 'sampler' ? svals(inst.p) : null, mono = !!P?.mo, grp = inst.k === 'kit' ? padOf(inst, p)?.p.ch || 0 : 0;
  for (const n of [...tones]) if (n.tr === t.id && !n.off && (n.p === p || mono || (grp && n.grp === grp))) { if (mono && from == null && down.has(n.p) && n.p !== p) from = n.p; fade(n, 0.008); }
  const out = x.createGain(); out.connect(to); const e: Hit = { p, v, d: LONG, ...(from != null ? { from } : {}) }, sr = x.sampleRate;
  const n: Tone = { id: ++seq, tr: t.id, p, out, seg: null, t: 0, end: 0, inst, e, rel: P ? P.r / 1000 : Math.max(0.005, inst.r ?? (instOf(inst).r || 0.1)), hold: dr || !!P?.hd, grp, off: false }; tones.add(n);
  // 同時に鳴る数が増えすぎたら、古い音から止める
  const L = [...tones].filter((q) => !q.off); if (L.length > 40) fade(L[0], 0.03);
  if (dr) { join(n, renderNote(inst, e, sr), true); return true; }
  const r = renderNote(inst, { ...e, lim: HEAD }, sr), all = r[0].length < Math.ceil(HEAD * sr); join(n, r, all); if (all) return true; ask(n, sr);
  // 続きが間に合わないときは、その場で作る
  const late = (): void => { if (!tones.has(n) || n.off || n.end === Infinity) return; const left = n.end - x.currentTime; if (left > 0.13) { window.setTimeout(late, (left - 0.1) * 1000); return; } join(n, renderNote(inst, { ...e, lim: n.end - n.t + 2 }, sr), false); late(); }; late(); return true;
}
export function noteOff(p: number): void { for (const n of tones) if (n.p === p && !n.off && !n.hold) fade(n, n.rel); }
export const isMono = (): boolean => { const i = track()?.inst; return !!i && (i.k === 'synth' || i.k === 'sampler') && !!i.p?.mo; };
export function quietAll(): void { for (const n of tones) if (!n.off) fade(n, 0.03); }
