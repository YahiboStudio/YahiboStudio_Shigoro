// MIDI キーボード：接続・演奏・録音
import { ACT, dialog, errText, esc, ib, toast } from './dom';
import { S, commit, draw, hooks, snapshot, touch, track } from './state';
import * as PL from './player';
import * as L from './live';
import { addPlayed, readMidi, type Played } from '../core/record';
import { barLen } from '../core/time';
import { loadCfg, saveCfg } from './midicfg';
import type { Note } from '../core/model';

const can = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
const cfg = loadCfg(); let acc: MIDIAccess | null = null, asking = false, told = false;
const inputs = (): MIDIInput[] => (acc ? [...acc.inputs.values()].filter((i) => i.state === 'connected') : []);
const used = (): MIDIInput[] => { const A = inputs(), B = A.filter((i) => i.id === cfg.dev); return cfg.dev && B.length ? B : A; };
export const midiReady = (): boolean => cfg.on && used().length > 0;
const names = (): string => used().map((i) => i.name || 'MIDI キーボード').join('・');
/** 上のバーのボタン。使えないブラウザでは出さない */
export const midiButton = (): string => (can ? ib('midi', midiReady() ? `MIDI キーボード：${esc(names())}` : 'MIDI キーボードを接続', 'midi', '', { on: midiReady() }) : '');
export const recButton = (): string => (midiReady() || rec ? ib('rec', rec ? '録音を停止' : '録音', 'rec', '', { on: !!rec, s: 20, cls: rec ? 'recon' : '' }) : '');

function hook(): void { const U = cfg.on ? used() : []; for (const i of inputs()) i.onmidimessage = U.includes(i) ? got : null; }
async function connect(quiet = false): Promise<void> {
  if (!can || asking) return; asking = true;
  try {
    acc ||= await navigator.requestMIDIAccess(); cfg.on = true; saveCfg(cfg); hook(); let was = inputs().map((i) => i.id).join();
    acc.onstatechange = () => { const now = inputs().map((i) => i.id).join(); if (now === was) return; const more = now.length > was.length; was = now; hook(); if (cfg.on) { if (more) toast(`「${names()}」を接続しました`); else { allOff(); toast('MIDI キーボードの接続が切れました', true); } } draw(); };
    if (!quiet) { await PL.wake(); if (midiReady()) toast(`「${names()}」を接続しました`); else toast('MIDI キーボードが見つかりません。つなぐと自動で接続します', true); } draw();
  } catch (e) { if (!quiet) toast((e as Error).name === 'SecurityError' || (e as Error).name === 'NotAllowedError' ? 'MIDI の使用が許可されていません。ブラウザのサイトの設定で許可してください' : 'MIDI キーボードに接続できませんでした：' + errText(e), true); } finally { asking = false; }
}
async function setup(): Promise<void> {
  if (!acc || !cfg.on || !midiReady()) { await connect(); return; }
  const o = (v: string, n: string, on: boolean): string => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(n)}</option>`, A = inputs();
  const r = await dialog('MIDI キーボード', `<label class="fl"><span>入力</span><select name="dev">${o('', 'すべて', !A.some((i) => i.id === cfg.dev))}${A.map((i) => o(i.id, i.name || 'MIDI キーボード', i.id === cfg.dev)).join('')}</select></label><label class="fl"><span>カウントイン</span><select name="count">${[[0, 'なし'], [1, '1 小節'], [2, '2 小節']].map(([v, n]) => o(String(v), String(n), v === cfg.count)).join('')}</select></label>`, [['', 'キャンセル'], ['off', '接続を解除'], ['ok', '設定']]);
  if (!r) return; allOff(); if (r.v === 'off') { recStop(); cfg.on = false; } else { cfg.dev = String(r.form.get('dev') || ''); cfg.count = Number(r.form.get('count')) || 0; } saveCfg(cfg); hook(); draw();
}

/* ---------- 演奏 ---------- */
let pedal = false; const kept = new Set<number>(), order: number[] = [];
function got(e: MIDIMessageEvent): void {
  if (!e.data || document.querySelector('dialog[open]')) return; const m = readMidi(e.data); if (!m) return; const ts = e.timeStamp || performance.now();
  if (m.k === 'pedal') { pedal = m.on; if (!pedal) { for (const p of [...kept]) up(p, ts); kept.clear(); } return; }
  if (m.k === 'quiet') { allOff(); return; }
  if (m.k === 'on') {
    if (L.down.has(m.p) || kept.has(m.p)) end(m.p, ts); kept.delete(m.p); if (!L.noteOn(m.p, m.v)) { if (!told) { told = true; toast('画面を一度押すと、音が出るようになります', true); } }
    L.down.add(m.p); order.push(m.p); begin(m.p, m.v, ts);
  } else if (L.down.has(m.p)) { L.down.delete(m.p); const i = order.lastIndexOf(m.p), top = i === order.length - 1; if (i >= 0) order.splice(i, 1); if (pedal) kept.add(m.p); else { if (top && order.length && L.isMono()) L.noteOn(order[order.length - 1], m.v || 90, m.p); up(m.p, ts); } }
  paintSoon();
}
function up(p: number, ts: number): void { L.noteOff(p); end(p, ts); }
function allOff(): void { for (const p of [...L.down, ...kept]) end(p, performance.now()); L.down.clear(); kept.clear(); order.length = 0; pedal = false; L.quietAll(); paintSoon(); }
let raf = 0; const paintSoon = (): void => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; onPaint(); }); }; let onPaint = (): void => {};

/* ---------- 録音 ---------- */
interface Rec { tr: string; before: string; mine: Set<string>; open: Map<number, { t: number; v: number; ts: number }>; notes: { c: string; n: Note }[] }
let rec: Rec | null = null;
export const recording = (): boolean => !!rec;
function begin(p: number, v: number, ts: number): void { if (!rec || !PL.playing()) return; const b = PL.beatAt(ts); if (b != null) rec.open.set(p, { t: b, v, ts }); }
function end(p: number, ts: number): void {
  const r = rec, o = r?.open.get(p); if (!r || !o) return; r.open.delete(p); const t = track(r.tr); if (!t) return; const l = S.song.loop;
  let d = Math.max(0.02, ((ts - o.ts) / 1000) * (S.song.bpm / 60)); if (l.on && o.t < l.b) d = Math.min(d, Math.max(0.02, l.b - o.t)); const q: Played = { p, v: o.v, t: o.t, d }, x = addPlayed(t, q, barLen(S.song.sig), r.mine); r.notes.push({ c: x.c.id, n: x.n }); touch();
}
async function recStart(): Promise<void> {
  const t = track(); if (!t) { toast('録音するトラックを選択してください', true); return; } if (rec || !midiReady()) return;
  const r: Rec = { tr: t.id, before: snapshot(), mine: new Set(), open: new Map(), notes: [] }; rec = r; PL.setEndless(true);
  try { if (!PL.playing()) await PL.play(cfg.count); } catch (e) { rec = null; PL.setEndless(false); toast('録音を始められませんでした：' + errText(e), true); } draw();
}
/** 録音を終える。1 回の操作で元に戻せる */
export function recStop(): void {
  const r = rec; if (!r) return; const now = performance.now(); for (const p of [...r.open.keys()]) end(p, now); rec = null; PL.setEndless(false); if (!r.notes.length) { draw(); return; }
  const id = r.notes[r.notes.length - 1].c; if (track(r.tr)) { S.tr = r.tr; S.open = id; S.clips = new Set([id]); const c = track(r.tr)?.clips.find((x) => x.id === id); S.notes = new Set(r.notes.map((x) => x.n).filter((n) => c?.notes.includes(n))); }
  commit(r.before); toast(`${r.notes.length} 個の音を録音しました`);
}
// 録音の途中でほかの編集をしたときは、そこから先を 1 回の操作にする
hooks.change.push(() => { if (rec) rec.before = snapshot(); });
export function initMidi(paint: () => void): void {
  onPaint = paint; if (!can) return; const w = (): void => { if (cfg.on && acc) { told = true; void PL.wake(); } }; addEventListener('pointerdown', w); addEventListener('keydown', w);
  if (cfg.on) void navigator.permissions?.query({ name: 'midi' as PermissionName }).then((s) => { if (s.state === 'granted') void connect(true); }, () => {});
}
Object.assign(ACT, { midi: () => void setup(), rec: () => { if (rec) { if (PL.playing()) PL.stop(); recStop(); draw(); } else void recStart(); } });
