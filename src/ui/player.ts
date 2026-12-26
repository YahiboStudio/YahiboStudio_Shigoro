// 再生。鳴らす音の一覧（core/mixdown.ts）から、少し先までを Web Audio の時計に並べる。
// 毎回「いま鳴るはずの音」と「並べた音」を比べて差だけを直すので、再生しながら編集できる
import { sampleOf } from '../core/samples';
import type { Ask } from './notework';
import { events, dbLin, NoteCache, trackGain, type Ev, type Snd } from '../core/mixdown';
import { isDrum, isNew, live, only, smpsOf } from '../core/inst';
import { songEnd } from '../core/edit';
import { barLen, toSec, unit } from '../core/time';
import { autoVals, keysOf, known, specs } from '../core/fx';
import type { Fx } from '../core/model';
import type { Msg } from './fxworklet';
import workletUrl from './fxworklet.ts?worker&url';
import { S, track } from './state';

interface Chain extends Rack { in: GainNode; L: GainNode; R: GainNode; an: AnalyserNode }
/** エフェクトをはさむ所。out までの間に、要るときだけ AudioWorklet を入れる */
interface Rack { in: GainNode; out: AudioNode; fx: AudioWorkletNode | null; sig: string; keys: string[] }
interface Voice { key: string; src: AudioBufferSourceNode; g: GainNode }
let ctx: AudioContext | null = null, bus: Rack, ready: Promise<void> | null = null, loaded = false, sent = 0, master: GainNode, meterIn: ChannelSplitterNode, metro: GainNode, anL: AnalyserNode, anR: AnalyserNode, cache: NoteCache, click: AudioBuffer[] = [];
const chains = new Map<string, Chain>(), voices = new Map<string, Voice>();
/** c：Web Audio の時刻、b：そのときの曲の位置（拍） */
let on = false, an = { c: 0, b: 0 }, pos = 0, rev = -1, sig = '', first: Ev[] = [], again: Ev[] = [], valid = new Set<string>(), timer = 0;

export const playing = (): boolean => on;
let endless = false;
/** 録音の間は、曲の終わりで止めない */
export const setEndless = (v: boolean): void => { endless = v; };
/** 弾いた音を出す所 */
export function port(id: string): { x: AudioContext; to: AudioNode } { const x = init(); if (rev !== S.rev && !on) gains(); return { x, to: chain(id).in }; }
/** 時刻 ts（performance.now と同じ基準）に聞こえていた位置（拍）。始まる少し前に弾いた音は始まりにそろえ、それより前は null */
export function beatAt(ts: number): number | null { if (!on || !ctx) return null; const c = ctx.currentTime - (ctx.outputLatency || 0) - Math.max(0, performance.now() - ts) / 1000; return c < an.c - 0.25 ? null : posAt(c).b; }
const looped = (): boolean => S.song.loop.on && an.b < S.song.loop.b - 1e-6;

function init(): AudioContext {
  if (ctx) return ctx;
  const x = (ctx = new AudioContext({ latencyHint: 'interactive' }));
  cache = new NoteCache(x.sampleRate); master = x.createGain(); master.channelCount = 2; master.channelCountMode = 'explicit'; master.connect(x.destination);
  const bi = x.createGain(); bi.channelCount = 2; bi.channelCountMode = 'explicit'; bi.connect(master); bus = { in: bi, out: master, fx: null, sig: '', keys: [] };
  const sp = x.createChannelSplitter(2); anL = x.createAnalyser(); anR = x.createAnalyser(); anL.fftSize = anR.fftSize = 2048; meterIn = sp; master.connect(sp); sp.connect(anL, 0); sp.connect(anR, 1);
  metro = x.createGain(); metro.gain.value = 0.35; metro.connect(x.destination);
  click = [1760, 1175].map((f) => { const n = Math.round(x.sampleRate * 0.05), b = x.createBuffer(1, n, x.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) { const t = i / x.sampleRate; d[i] = Math.sin(6.28318 * f * t) * Math.exp(-t / 0.01) * Math.min(1, t / 0.0005); } return b; });
  return x;
}
function chain(id: string): Chain {
  const x = init(); let c = chains.get(id); if (c) return c;
  const i = x.createGain(), sp = x.createChannelSplitter(2), L = x.createGain(), R = x.createGain(), m = x.createChannelMerger(2), a = x.createAnalyser();
  i.channelCount = 2; i.channelCountMode = 'explicit'; a.fftSize = 4096; a.smoothingTimeConstant = 0.7;
  i.connect(sp); sp.connect(L, 0); sp.connect(R, 1); L.connect(m, 0, 0); R.connect(m, 0, 1); m.connect(bus.in); m.connect(a);
  const t = track(id), g = t ? trackGain(S.song, t) : [0, 0]; L.gain.value = g[0]; R.gain.value = g[1];
  chains.set(id, (c = { in: i, out: sp, fx: null, sig: '', keys: [], L, R, an: a })); return c;
}
function gains(): void {
  if (!ctx) return; const t = ctx.currentTime;
  for (const [id, c] of [...chains]) {
    const tr = track(id); if (!tr) { drop(c); c.in.disconnect(); c.L.disconnect(); c.R.disconnect(); chains.delete(id); continue; }
    const g = trackGain(S.song, tr); c.L.gain.setTargetAtTime(g[0], t, 0.008); c.R.gain.setTargetAtTime(g[1], t, 0.008);
  }
  master.gain.setTargetAtTime(dbLin(S.song.master.vol), t, 0.008); racks();
}

/* ---------- エフェクト ---------- */
const GR = new Map<string, number>();
/** 圧縮している量（dB。0 以下） */
export const reduction = (id: string): number => GR.get(id) || 0;
export const rate = (): number => (ctx ? ctx.sampleRate : 48000);
const send = (r: Rack, m: Msg): void => r.fx?.port.postMessage(m);
const chainOf = (id: string): Rack | undefined => (id ? chains.get(id) : bus);
const each = (f: (r: Rack, id: string, L: Fx[]) => void): void => { for (const [id, c] of chains) { const t = track(id); if (t) f(c, id, t.fx); } f(bus, '', S.song.master.fx); };
function drop(r: Rack): void { if (!r.fx) return; send(r, { end: true }); r.fx.disconnect(); r.fx.port.onmessage = null; for (const k of r.keys) try { chains.get(k)?.in.disconnect(r.fx); } catch { /* つながっていない */ } r.in.disconnect(r.fx); r.in.connect(r.out); r.fx = null; r.keys = []; r.sig = ''; }
const anyFx = (): boolean => [S.song.master, ...S.song.tracks].some((o) => known(o.fx).length > 0);
let onFail = (_e: unknown): void => {};
export const setOnFail = (f: (e: unknown) => void): void => { onFail = f; };
/** 曲のエフェクトに合わせて、つなぎ方と値を直す */
function racks(): void {
  if (!ctx) return; const x = ctx, b = position();
  if (!loaded) { if (anyFx() && !ready) loadFx().catch((e) => onFail(e)); return; }
  // きっかけにするトラックは、音がなくても先に用意する
  for (const o of [{ id: '', fx: S.song.master.fx }, ...S.song.tracks]) { if (known(o.fx).length && o.id && !chains.has(o.id)) chain(o.id); for (const k of keysOf(S.song, o.id, o.fx)) if (!chains.has(k)) chain(k); }
  each((r, id, L) => {
    if (!known(L).length) { drop(r); return; }
    const keys = keysOf(S.song, id, L);
    if (!r.fx) {
      const n = new AudioWorkletNode(x, 'shigoro-fx', { numberOfInputs: 5, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
      n.port.onmessage = (e: MessageEvent<Record<string, number>>) => { for (const f of (id ? track(id)?.fx : S.song.master.fx) || []) GR.set(f.id, e.data[f.id] || 0); };
      r.in.disconnect(r.out); r.fx = n; r.in.connect(n, 0, 0); n.connect(r.out); r.sig = '';
      // 再生の途中で足したときも、いまの位置から始める
      const t = x.currentTime + 0.005; send(r, { bpm: S.song.bpm, t: on ? { c: t, b: posAt(t).b } : null });
    }
    if (keys.join() !== r.keys.join()) { const n = r.fx as AudioWorkletNode; for (const k of r.keys) try { chains.get(k)?.in.disconnect(n); } catch { /* 済み */ } keys.forEach((k, i) => chains.get(k)?.in.connect(n, 0, i + 1)); r.keys = keys; }
    const g = JSON.stringify([L, keys, S.song.bpm]); if (g === r.sig) return; r.sig = g;
    send(r, { specs: specs(L, keys, b), bpm: S.song.bpm, clear: true }); sent = 0;
  });
}
/** 少し先までのオートメーションを、10 ミリ秒ごとに並べる */
function automate(now: number, to: number): void {
  const from = Math.max(sent, now); if (to - from < 0.01) return; let any = false;
  each((r, _id, L) => {
    if (!r.fx) return; const A = known(L).filter((f) => f.auto); if (!A.length) return; any = true;
    const q: NonNullable<Msg['q']> = []; for (let t = from; t < to; t += 0.01) { const b = posAt(t).b; for (const f of A) q.push([t, f.id, autoVals(f, b)]); } send(r, { q });
  });
  sent = any ? from + Math.ceil((to - from) / 0.01 - 1e-9) * 0.01 : 0;
}
/** 再生の始まり・位置の移動を伝える */
const transport = (): void => { sent = 0; each((r) => send(r, { clear: true, bpm: S.song.bpm, t: on ? an : null })); };
const spec = new Float32Array(2048);
/** いま鳴っている音の周波数ごとの強さ（dB） */
export function spectrum(id: string): { d: Float32Array; sr: number } | null { const a = id ? chains.get(id)?.an : anL; if (!a || !ctx) return null; const d = spec.subarray(0, a.frequencyBinCount); a.getFloatFrequencyData(d as Float32Array<ArrayBuffer>); return { d, sr: ctx.sampleRate }; }
export const hasRack = (id: string): boolean => !!chainOf(id)?.fx;
/** エフェクトの部品を読み込む。使えないときは Error */
export function loadFx(): Promise<void> {
  const x = init();
  return (ready ||= (x.audioWorklet ? x.audioWorklet.addModule(workletUrl) : Promise.reject(new Error('このブラウザでは、エフェクトの音を出せません'))).then(() => { loaded = true; gains(); }, (e) => { throw e; }));
}

/** 時刻 c での曲の位置と、ループの何周目か */
function posAt(c: number): { b: number; pass: number } {
  const x = an.b + ((c - an.c) * S.song.bpm) / 60, l = S.song.loop;
  if (!looped() || x < l.b) return { b: Math.max(an.b, x), pass: 0 };
  const w = l.b - l.a; return { b: l.a + ((x - l.b) % w), pass: 1 + Math.floor((x - l.b) / w) };
}
/** pass 周目の、曲の t 秒の時刻 */
function when(pass: number, t: number): number {
  const l = S.song.loop, q = S.song.bpm;
  return pass ? an.c + toSec(l.b - an.b + (pass - 1) * (l.b - l.a) - l.a, q) + t : an.c - toSec(an.b, q) + t;
}
/** いまの位置（拍）。聞こえている音に合わせて、出力の遅れを引く */
export function position(): number { return on && ctx ? posAt(ctx.currentTime - (ctx.outputLatency || 0)).b : pos; }

function kill(k: string, v: Voice): void { const t = (ctx as AudioContext).currentTime; voices.delete(k); v.g.gain.setTargetAtTime(0, t, 0.004); try { v.src.stop(t + 0.04); } catch { /* 終わったあと */ } }
const killAll = (): void => { for (const [k, v] of [...voices]) kill(k, v); };
function start(buf: AudioBuffer, at: number, off: number, to: AudioNode, k: string, key: string): void {
  const x = ctx as AudioContext, src = x.createBufferSource(), g = x.createGain(); src.buffer = buf; src.connect(g); g.connect(to);
  if (off > 0) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + 0.004); }
  const v = { key, src, g }; voices.set(k, v); src.onended = () => { g.disconnect(); if (voices.get(k) === v) voices.delete(k); }; src.start(at, off);
}
/* 重い音（シンセなど）は、少し先の分を別の所で作っておく。間に合わないときは、その場で作る */
let wk: Worker | null | undefined; const asked = new Set<string>(), given = new Set<string>();
function ask(e: Ev, k: string): void {
  if (asked.has(k) || asked.size > 24) return;
  if (wk === undefined) try {
    const w = new Worker(new URL('./notework.ts', import.meta.url), { type: 'module' }); wk = w;
    w.onmessage = ({ data }: MessageEvent<{ k: string; r: [Float32Array, Float32Array] }>) => { asked.delete(data.k); cache.put(data.k, data.r); }; w.onerror = () => { wk = null; asked.clear(); };
  } catch { wk = null; }
  if (!wk) return; const p = (m: Ask): void => (wk as Worker).postMessage(m);
  for (const i of smpsOf(e.inst)) if (!given.has(i)) { const s = sampleOf(i); if (s) { given.add(i); p({ smp: { id: i, name: s.name, sr: s.sr, ch: s.ch } }); } }
  asked.add(k); p({ k, e: { inst: e.inst, p: e.p, v: e.v, d: e.d, from: e.from, cut: e.cut }, sr: cache.sr });
}
function toBuf(e: Snd): AudioBuffer { const [L, R] = cache.get(e), b = (ctx as AudioContext).createBuffer(2, L.length, cache.sr); b.copyToChannel(L as Float32Array<ArrayBuffer>, 0); b.copyToChannel(R as Float32Array<ArrayBuffer>, 1); return b; }

function refresh(): void {
  const s = S.song, l = s.loop, k = `${s.bpm}|${s.sig}|${l.on}|${l.a}|${l.b}`;
  if (k !== sig) {
    // テンポ・ループが変わった：いまの位置から並べ直す
    if (sig && on) { an = { c: (ctx as AudioContext).currentTime, b: pos }; killAll(); transport(); }
    sig = k;
  }
  if (rev !== S.rev) {
    rev = S.rev; gains(); first = events(s, 0, looped() ? l.b : Infinity); again = looped() ? events(s, l.a, l.b) : [];
    valid = new Set([...first, ...again].map((e) => e.key));
    for (const [q, v] of [...voices]) if (v.key && !valid.has(v.key)) kill(q, v);
  }
}
function tick(): void {
  if (!on || !ctx) return;
  const now = ctx.currentTime, ahead = document.hidden ? 1.6 : 0.2;
  if (rev !== S.rev) refresh();
  const p = posAt(now), q = posAt(now + ahead); pos = p.b;
  if (!looped() && !endless && now > an.c && an.b < songEnd(S.song) && p.b > songEnd(S.song) + barLen(S.song.sig)) { stop(); return; }
  automate(now, now + ahead);
  const t0 = performance.now();
  for (let k = p.pass; k <= q.pass; k++) for (const e of k ? again : first) {
    const at = when(k, e.t); if (at > now + 3) break; const nw = isNew(e.inst); if (at > now + ahead && !nw) continue;
    const drum = isDrum(e.inst); if (drum ? at < now - 0.03 : at + e.d < now + 0.01) continue;
    // 前の位置からの再生では、始めた位置より前の打楽器を鳴らさない
    const id = k + '|' + e.key; if (voices.has(id) || (drum && k === 0 && e.t < toSec(an.b, S.song.bpm) - 1e-4)) continue;
    if (nw) { const q = cache.id(e); if (!cache.has(q)) { ask(e, q); if (at > now + (wk ? 0.07 : ahead)) continue; } else if (at > now + ahead) continue; }
    const b = toBuf(e), c = Math.max(at, ctx.currentTime + 0.003), off = c - at; if (off < b.duration) start(b, c, off > 0.0005 ? off : 0, chain(e.tr).in, id, e.key);
    // 音を作りすぎて画面を止めない。すぐに鳴らす音は必ず作る
    if (performance.now() - t0 > 24 && at > now + 0.08) break;
  }
  if (S.metro) {
    const u = unit(S.song.sig), l = S.song.loop;
    for (let k = p.pass; k <= q.pass; k++) {
      const from = k === p.pass ? p.b : l.a, to = k === q.pass ? q.b : l.b;
      for (let i = Math.max(0, Math.ceil(from / u - 0.05)); i * u <= to; i++) {
        if (looped() && i * u >= l.b - 1e-6) break;
        const at = when(k, toSec(i * u, S.song.bpm)), id = `${k}|m${i}`; if (at < now - 0.01 || voices.has(id)) continue;
        start(click[i % S.song.sig[0] ? 1 : 0], Math.max(at, now), 0, metro, id, '');
      }
    }
  }
}
/** 始める位置のすぐ後の音を先に作っておく（1 つ目の音が遅れないように） */
function warm(): void { const a = toSec(pos, S.song.bpm), t0 = performance.now(); for (const e of events(S.song)) { if (e.t > a + 0.4 || performance.now() - t0 > 300) break; if (e.t + e.d > a) cache.get(e); } }
/** count：始める前に数える小節 */
export async function play(count = 0): Promise<void> {
  if (on) return; silence();
  const x = init(); if (x.state !== 'running') await x.resume();
  if (!loaded && anyFx()) { if (ready) await ready.catch(() => {}); else await loadFx().catch((e) => onFail(e)); }
  if (on) return;
  warm(); on = true; an = { c: x.currentTime + 0.06, b: pos }; const u = toSec(unit(S.song.sig), S.song.bpm), k = count * S.song.sig[0]; for (let i = 0; i < k; i++) start(click[i % S.song.sig[0] ? 1 : 0], an.c + i * u, 0, metro, 'c|' + i, ''); an.c += k * u;
  rev = -1; sig = ''; refresh(); transport(); tick(); timer = window.setInterval(tick, 25);
}
export function stop(): void { if (!on) return; pos = position(); on = false; clearInterval(timer); killAll(); transport(); GR.clear(); onStop(); }
let onStop = (): void => {};
export const setOnStop = (f: () => void): void => { onStop = f; };
export function seek(b: number): void { pos = Math.max(0, b); if (on && ctx) { killAll(); warm(); an = { c: ctx.currentTime + 0.02, b: pos }; rev = -1; refresh(); transport(); tick(); } }

/* ---------- 試聴・聞き比べ：作った音を繰り返し鳴らす ---------- */
let aud: { src: AudioBufferSourceNode[]; g: GainNode[]; k: number[]; t: number; len: number } | null = null;
export async function wake(): Promise<void> { const x = init(); if (x.state !== 'running') await x.resume(); }
/** 鳴らしている位置（0〜1）。鳴っていなければ -1 */
export function listening(): number { if (!aud || !ctx) return -1; const x = (ctx.currentTime - (ctx.outputLatency || 0) - aud.t) / aud.len; return x < 0 ? 0 : x % 1; }
export function silence(): void { if (!aud || !ctx) return; const a = aud, t = ctx.currentTime; aud = null; a.g.forEach((g) => g.gain.setTargetAtTime(0, t, 0.006)); a.src.forEach((s) => s.stop(t + 0.05)); }
/** X を同時に鳴らし始め、one だけを聞かせる。同じ長さを鳴らしている途中なら、その位置から続ける */
export function listen(X: [Float32Array, Float32Array][], gain: number[], one: number): void {
  const x = init(), len = X[0][0].length / x.sampleRate, t = x.currentTime + 0.02, off = aud && Math.abs(aud.len - len) < 1e-3 ? (((t - aud.t) % len) + len) % len : 0; silence();
  const g = X.map((_, i) => { const n = x.createGain(); n.gain.setValueAtTime(0, t); n.gain.linearRampToValueAtTime(i === one ? gain[i] : 0, t + 0.012); n.connect(x.destination); n.connect(meterIn); return n; });
  const src = X.map((c, i) => { const b = x.createBuffer(2, c[0].length, x.sampleRate), s = x.createBufferSource(); b.copyToChannel(c[0] as Float32Array<ArrayBuffer>, 0); b.copyToChannel(c[1] as Float32Array<ArrayBuffer>, 1); s.buffer = b; s.loop = true; s.connect(g[i]); s.onended = () => g[i].disconnect(); s.start(t, off); return s; });
  aud = { src, g, k: gain, t: t - off, len };
}
/** 同じ位置のまま、聞かせるものを切り替える */
export function hearOne(one: number): void { if (!aud || !ctx) return; const t = ctx.currentTime, a = aud; a.g.forEach((g, i) => g.gain.setTargetAtTime(i === one ? a.k[i] : 0, t, 0.006)); }

/** 1 つの音を試しに鳴らす（トラックの音量を通す） */
let tap: Voice | null = null;
export function preview(id: string, p: number, v = 100, d = 0.35): void {
  const t = track(id), x = init(); if (!t) return; if (x.state !== 'running') void x.resume();
  if (tap) kill('tap', tap);
  if (rev !== S.rev && !on) gains();
  start(toBuf({ inst: only(live(t.inst, S.song.bpm), p), p, v, d }), x.currentTime + 0.003, 0, chain(id).in, 'tap', ''); tap = voices.get('tap') || null;
}
const buf = new Float32Array(4096);
const peak = (a: AnalyserNode): number => { const b = buf.subarray(0, a.fftSize > 2048 ? 2048 : a.fftSize); a.getFloatTimeDomainData(b); let m = 0; for (let i = 0; i < b.length; i++) m = Math.max(m, Math.abs(b[i])); return m; };
/** いまの大きさ（0〜）。id がなければ全体 */
export function level(id?: string): number { if (!ctx) return 0; if (!id) return Math.max(peak(anL), peak(anR)); const c = chains.get(id); return c ? peak(c.an) : 0; }
/** 画面を閉じずに曲だけ入れ替えたとき */
export function reset(): void { stop(); pos = 0; }
/** 止まっている間のフェーダーの動きも、余韻と試し弾きに効かせる */
export const syncGains = (): void => { if (!on) gains(); };
