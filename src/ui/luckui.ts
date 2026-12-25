// さいころ・ルーレット・スロット・ポーカー・丁半の画面。
// 計算は core/luck.ts。試聴は、曲の写しに入れて書き出しと同じ計算で鳴らす（曲は「曲に入れる」まで変わらない）
import { $, ACT, bar, errText, esc, fitCanvas, ib, put, toast, type Bar } from './dom';
import { S, draw, edit, findClip, putSong, selClips, snapshot, track } from './state';
import { ic } from './icons';
import { C, still } from './look';
import { GROUPS, instName } from './insts';
import * as PL from './player';
import { wrap } from './exporter';
import { COLORS, clamp, parseSong, r5, type Song } from '../core/model';
import { barLen, snapDown } from '../core/time';
import { mixdown } from '../core/mixdown';
import { songEnd } from '../core/edit';
import { known } from '../core/fx';
import { FX } from '../core/fxdefs';
import { INSTS, drumOf, isDrum } from '../core/synth';
import { chordName, degree, fillSteps, readChords, type Step } from '../core/theory';
import * as K from '../core/luck';
import { chance, lufs } from '../core/loudness';

export type Tool = 'dice' | 'wheel' | 'slot' | 'poker' | 'blind';
export const TOOLS: [Tool, string, string][] = [['dice', 'さいころ', 'dice'], ['wheel', 'ルーレット', 'wheel'], ['slot', 'スロット', 'slot'], ['poker', 'ポーカー', 'card'], ['blind', '丁半', 'cup']];
export const isLuck = (): boolean => TOOLS.some((t) => t[0] === S.low);
type Mode = 'c' | 'm' | 'r' | 's' | 'n';
const MODES: [Mode, string][] = [['c', 'コード'], ['m', 'メロディー'], ['r', 'リズム'], ['s', '音色'], ['n', '少し変える']];
interface Hist { t: string; label: string; f?: number[]; s: string }
const init = () => ({
  v: 1, mode: 'c' as Mode, src: 'song' as 'song' | 'dice', all: false, ring: 0, hist: [] as Hist[], to: {} as Partial<Record<K.Role, string>>,
  c: { d: { ...K.newDice(4), f: [4, 5, 6, 1] }, mood: 0, odd: 20, rich: 0, clen: 1, style: 0, bass: true, up: false, pedal: false, stop: false } as K.ChordSet,
  m: { d: { ...K.newDice(4), f: [2, 3, 4, 1] }, dens: 45, reg: 72, rep: 70 } as K.MelSet,
  r: { d: { ...K.newDice(4), f: [2, 2, 2, 1] }, bars: 4, swing: 50, hum: 15, acc: 30 } as K.BeatSet,
  s: { d: { ...K.newDice(4), f: [1, 1, 3, 2] } }, n: { d: { ...K.newDice(4), f: [3, 2, 4, 2] }, amt: 50 },
  wheel: { rings: [{ p: 36, n: 16, hits: K.euclid(4, 16), rot: 0, lock: false }, { p: 38, n: 16, hits: K.euclid(2, 16), rot: 4, lock: false }, { p: 42, n: 12, hits: K.euclid(7, 12), rot: 0, lock: false }], par: false, grid: 0.25, bars: 4, swing: 50, hum: 15, acc: 30, seed: 0 } as K.Wheel,
  slot: { r: [0, 0, 0], lock: [false, false, false], fam: -1, cx: 45, swing: 50, bars: 4, fill: false, stab: false, seed: 0 } as K.Slot,
  poker: { c: [{ r: 5, s: 3 }, { r: 6, s: 2 }, { r: 7, s: 2 }, { r: 8, s: 0 }, { r: 9, s: 1 }], lock: Array(5).fill(false), form: 0, bars: 28, depth: 70, old: false, seed: 0, pure: false } as K.Poker,
  blind: { kind: 'fx' as 'fx' | 'inst' | 'mix' | 'mem', fx: '', inst: 'epiano', db: 3, range: '4', n: 5 },
});
let L = init();
const KEY = 'shigoro-luck';
try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && o.v === 1) { const d = init(); L = { ...d, ...o }; for (const k of ['c', 'm', 'r', 's', 'n', 'wheel', 'slot', 'poker', 'blind'] as const) Object.assign(L[k], { ...d[k], ...o[k] }); } } catch { L = init(); }

const bl = (): number => barLen(S.song.sig);
/** 入れる位置：再生位置のある小節の頭 */
const at = (): number => r5(snapDown(PL.position(), bl()));
const dice = (): K.Dice => L[L.mode].d;
/** コード進行：曲から読み取る。読み取れなければ、さいころのコード */
function prog(len: number, o = 0): { P: Step[]; song: boolean } { const q = L.src === 'song' ? readChords(S.song, at() + o, len, bl()) : []; return q.length ? { P: q, song: true } : { P: fillSteps(K.chordSteps(L.c, S.song.key, bl()), len), song: false }; }

/* ---------- 曲に入れるもの ---------- */
interface Plan { a: number; len: number; put: (s: Song) => { clips: string[]; tracks: string[] } }
const target = (): string => (S.open && findClip(S.open) ? S.open : selClips()[0]?.c.id || '');
function plan(): Plan | null {
  const a = at(), bar = bl(), k = S.song.key; let parts: K.Part[] = [], secs: K.Sec[] = [];
  if (S.low === 'dice' && L.mode === 's') {
    const t = track(); if (!t) return null; const c = t.clips.find((x) => x.at + x.len > PL.position() + 1e-6 && x.notes.length) || t.clips.find((x) => x.notes.length), f = [...L.s.d.f];
    return { a: c ? c.at : 0, len: c ? Math.min(c.len, bar * 8) : bar * 2, put(s) { const q = s.tracks.find((x) => x.id === t.id); if (q) K.putSound(q, f); return { clips: [], tracks: [t.id] }; } };
  }
  if (S.low === 'dice' && L.mode === 'n') {
    const id = target(), o = id ? findClip(id) : null; if (!o || !o.c.notes.length) return null; const dr = isDrum(o.tr.inst), N = K.nudge(o.c, L.n.d, L.n.amt, k, dr);
    return { a: o.c.at, len: o.c.len, put(s) { for (const t of s.tracks) for (const c of t.clips) if (c.id === id) c.notes = N.map((n) => ({ ...n })); return { clips: [id], tracks: [o.tr.id] }; } };
  }
  if (S.low === 'dice') { if (L.mode === 'c') parts = K.chordParts(L.c, k, bar); else if (L.mode === 'r') parts = K.beatParts(L.r, bar); else { const len = L.m.d.f.length * bar; parts = [{ role: 'mel', at: 0, len, notes: K.melody(L.m, prog(len).P, k, bar) }]; } }
  else if (S.low === 'wheel') parts = K.wheelParts(L.wheel, bar);
  else if (S.low === 'slot') parts = K.slotParts(L.slot, prog(L.slot.bars * bar).P, bar);
  else if (S.low === 'poker') { const r = K.pokerParts(L.poker, S.song, (n, o) => prog(n, o).P, L.slot, L.m); parts = r.parts; secs = r.secs; }
  if (!parts.length) return null; const to = { ...L.to };
  return { a, len: Math.max(...parts.map((p) => p.at + p.len)), put: (s) => K.apply(s, a, parts, to, secs) };
}

/* ---------- 試聴 ---------- */
let hear = '', busy = false, turn = 0, wait = 0;
const copy = (): Song => JSON.parse(snapshot()) as Song;
const pause = async (): Promise<boolean> => { await new Promise((ok) => setTimeout(ok)); return true; };
const sigOf = (): string => JSON.stringify([S.low, L.mode, L.all, L.src, S.low === 'dice' ? L[L.mode] : [L[S.low as 'slot'], L.c], S.rev, S.low === 'dice' && L.mode === 's' ? S.tr : at()]);
export function quiet(): void { turn++; busy = false; hear = ''; clearTimeout(wait); PL.silence(); }
async function listen(): Promise<void> {
  const p = plan(); if (!p) { quiet(); return; } const me = ++turn, key = sigOf(); hear = key; busy = true; draw();
  try {
    const s = copy(), r = p.put(s);
    if (!L.all) s.tracks = s.tracks.filter((t) => r.tracks.includes(t.id)).map((t) => ({ ...t, mute: false, solo: false }));
    // 音色の試聴：音のないトラックには、短いフレーズを入れる
    if (S.low === 'dice' && L.mode === 's') { const t = s.tracks.find((x) => r.tracks.includes(x.id)); if (t && !t.clips.some((c) => c.at < p.a + p.len && c.at + c.len > p.a && c.notes.length)) t.clips = [{ id: 'try', at: p.a, len: p.len, off: 0, notes: K.roleOf(t) === 'drums' ? K.drums(K.STYLES[5].d, p.len, bl(), 50) : K.roleOf(t) === 'bass' ? [40, 40, 47, 45].map((q, i) => ({ p: q, t: i, d: 0.9, v: 100 })) : [60, 64, 67, 72].map((q, i) => ({ p: q, t: i, d: 1.5, v: 95 })) }]; }
    await PL.wake(); const x = await mixdown(s, PL.rate(), p.a, p.a + p.len, true, async () => (await pause()) && me === turn); if (!x || me !== turn) return;
    busy = false; PL.stop(); PL.listen([wrap(x, Math.round(((p.len * 60) / s.bpm) * PL.rate()))], [1], 0); draw();
  } catch (e) { if (me === turn) { quiet(); draw(); toast('試聴できませんでした：' + errText(e), true); } }
}
/** 設定が変わったら、同じ位置から新しい結果を鳴らす */
function relisten(): void { if (!hear || S.low === 'blind') return; if (rolling()) return; if (sigOf() !== hear) { clearTimeout(wait); wait = window.setTimeout(() => { if (hear && sigOf() !== hear) void listen(); }, 120); } }

/* ---------- 振る・回す（見た目の動き） ---------- */
let anim = 0, fake: number[] | null = null, spin = [0, 0, 0], reelT: number[] = [], wheelT = 0, face = [true, true, true, true, true];
const rolling = (): boolean => !!fake || spin.some(Boolean) || !!wheelT || face.includes(false);
function settle(): void { clearInterval(anim); reelT.forEach(clearTimeout); reelT = []; fake = null; spin = [0, 0, 0]; wheelT = 0; face = face.map(() => true); }
function log(h: Omit<Hist, 't' | 's'>): void { const t = S.low === 'dice' ? 'dice:' + L.mode : S.low, s = JSON.stringify(S.low === 'dice' ? L[L.mode] : L[S.low as 'slot']); L.hist = [{ ...h, t, s }, ...L.hist.filter((x) => x.t !== t || x.s !== s)].filter((x, i, A) => A.slice(0, i).filter((y) => y.t === x.t).length < 12); }
function roll(seed: number): void {
  settle(); const q = still();
  if (S.low === 'dice') {
    const o = dice(), m = L.mode; if (o.lock.every(Boolean)) { toast('すべて固定されています'); return; }
    if (m === 'c') L.c.d = K.rollChords(o, seed, L.c.mood, L.c.odd); else L[m].d = K.rollPlain(o, seed); log({ label: '', f: [...dice().f] });
    if (!q) { let n = 0; const lk = dice().lock, fin = dice().f; const step = () => { fake = fin.map((x, i) => (lk[i] ? x : 1 + Math.floor(Math.random() * 6))); }; step(); anim = window.setInterval(() => { if (++n > 7) { settle(); draw(); } else { step(); draw(); } }, 60); }
  } else if (S.low === 'wheel') { if (L.wheel.rings.every((r) => r.lock)) { toast('すべて固定されています'); return; } L.wheel = K.spinWheel(L.wheel, seed); log({ label: 'No. ' + K.seedText(seed) }); if (!q) wheelT = performance.now(); }
  else if (S.low === 'slot') {
    if (L.slot.lock.every(Boolean)) { toast('すべて固定されています'); return; } L.slot = K.spinSlot(L.slot, seed); log({ label: L.slot.r.map((x) => K.STYLES[x].n).join('・') });
    if (!q) { const t = performance.now(); spin = L.slot.lock.map((x) => (x ? 0 : t)); spin.forEach((x, i) => { if (x) reelT[i] = window.setTimeout(() => stopReel(i), 1100 + i * 650); }); }
  } else if (S.low === 'poker') { if (L.poker.lock.every(Boolean)) { toast('すべて固定されています'); return; } L.poker = K.deal(L.poker, seed); log({ label: (K.hand(L.poker.c).n || '役なし') + ' ' + L.poker.c.map((c) => K.RANK(c.r)).join('') }); if (!q) { face = L.poker.lock.map(Boolean); L.poker.lock.forEach((x, i) => { if (!x) reelT[i] = window.setTimeout(() => { face[i] = true; draw(); }, 160 + i * 110); }); } }
  draw();
}
function stopReel(i: number): void { clearTimeout(reelT[i]); if (!spin[i]) return; spin[i] = 0; draw(); }
/** 新しい結果にする（R キーでも） */
export function rollNow(): void { if (S.low === 'blind') { void blindStart(); return; } if (S.low === 'slot' && spin.some(Boolean)) { stopReel(spin.findIndex(Boolean)); return; } roll(Math.floor(Math.random() * K.SEEDS)); }

/* ---------- つまみ ---------- */
const pc = (v: number): string => v + ' %';
type BD = { n: string; a: number; b: number; d: number; s?: number; t: (v: number) => string; g?: () => number; w?: (v: number) => void };
const ring = (): K.Ring => L.wheel.rings[Math.min(L.ring, L.wheel.rings.length - 1)];
const feelB = (o: () => K.Feel): Record<string, BD> => ({ swing: { n: 'ノリ', a: 50, b: 75, d: 50, t: pc, g: () => o().swing, w: (v) => { o().swing = v; } }, hum: { n: 'ばらつき', a: 0, b: 100, d: 15, t: pc, g: () => o().hum, w: (v) => { o().hum = v; } }, acc: { n: '強弱', a: 0, b: 100, d: 30, t: pc, g: () => o().acc, w: (v) => { o().acc = v; } } });
const bars = (n: string, o: () => { bars: number }, b = 16): BD => ({ n, a: 1, b, d: 4, t: (v) => v + ' 小節', g: () => o().bars, w: (v) => { o().bars = v; } });
const pre = (p: string, o: Record<string, BD>): Record<string, BD> => Object.fromEntries(Object.entries(o).map(([k, v]) => [p + '.' + k, v]));
const B: Record<string, BD> = {
  'c.odd': { n: '意外さ', a: 0, b: 100, d: 20, t: pc, g: () => L.c.odd, w: (v) => { L.c.odd = v; } },
  'm.dens': { n: '細かさ', a: 0, b: 100, d: 45, t: pc, g: () => L.m.dens, w: (v) => { L.m.dens = v; } }, 'm.reg': { n: '高さ', a: 55, b: 88, d: 72, t: (v) => 'C C# D D# E F F# G G# A A# B'.split(' ')[v % 12] + (Math.floor(v / 12) - 1), g: () => L.m.reg, w: (v) => { L.m.reg = v; } }, 'm.rep': { n: '繰り返し', a: 0, b: 100, d: 70, t: pc, g: () => L.m.rep, w: (v) => { L.m.rep = v; } },
  ...pre('r', feelB(() => L.r)), 'r.bars': bars('長さ', () => L.r), 'n.amt': { n: '変える量', a: 5, b: 100, d: 50, s: 5, t: pc, g: () => L.n.amt, w: (v) => { L.n.amt = v; } },
  'w.n': { n: 'ポケット', a: 2, b: 32, d: 16, t: String, g: () => ring().n, w: (v) => K.resize(ring(), v) }, 'w.k': { n: '印', a: 0, b: 32, d: 4, t: String, g: () => K.marks(ring()), w: (v) => { const r = ring(), k = Math.min(v, r.n); if (k !== K.marks(r)) r.hits = K.euclid(k, r.n); } }, 'w.rot': { n: '回転', a: 0, b: 31, d: 0, t: String, g: () => ring().rot, w: (v) => { ring().rot = Math.min(v, ring().n - 1); } },
  ...pre('w', feelB(() => L.wheel)), 'w.bars': bars('長さ', () => L.wheel),
  's.cx': { n: '複雑さ', a: 0, b: 100, d: 45, s: 5, t: pc, g: () => L.slot.cx, w: (v) => { L.slot.cx = v; } }, 's.swing': { n: 'ノリ', a: 50, b: 75, d: 50, t: pc, g: () => L.slot.swing, w: (v) => { L.slot.swing = v; } }, 's.bars': bars('長さ', () => L.slot),
  'p.bars': { n: '全体', a: 5, b: 64, d: 28, t: () => K.split(L.poker.form, L.poker.bars).reduce((a, b) => a + b, 0) + ' 小節', g: () => L.poker.bars, w: (v) => { L.poker.bars = v; } }, 'p.depth': { n: '起伏', a: 0, b: 100, d: 70, s: 5, t: pc, g: () => L.poker.depth, w: (v) => { L.poker.depth = v; } },
  'b.n': { n: '回数', a: 1, b: 15, d: 5, t: (v) => v + ' 回', g: () => L.blind.n, w: (v) => { L.blind.n = v; } }, 'b.db': { n: '案 2 の音量', a: -12, b: 12, d: 3, t: (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + ' dB', g: () => L.blind.db, w: (v) => { L.blind.db = v; } },
};
export function luckBar(k: string): Bar | null {
  const d = B[k]; if (!d || !d.g || !d.w) return null; const { g, w } = d, hi = (): number => (k === 'w.k' ? ring().n : k === 'w.rot' ? ring().n - 1 : d.b), st = d.s || 1, sp = (v: number): number => (v - d.a) / Math.max(1, hi() - d.a);
  return { name: d.n, pos: () => sp(g()), set: (p) => w(clamp(Math.round((d.a + p * (hi() - d.a)) / st) * st, d.a, hi())), def: sp(Math.min(d.d, hi())), step: st / Math.max(1, hi() - d.a), text: () => d.t(g()) };
}
const bb = (...k: string[]): string => k.map((x) => bar('lk:' + x)).join('');

/* ---------- 部品 ---------- */
const PIP: number[][][] = [[], [[2, 2]], [[1, 1], [3, 3]], [[1, 1], [2, 2], [3, 3]], [[1, 1], [3, 1], [1, 3], [3, 3]], [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]], [[1, 1], [1, 2], [1, 3], [3, 1], [3, 2], [3, 3]]];
export const die = (f: number, s = 0): string => `<svg ${s ? `width="${s}" height="${s}"` : ''} viewBox="0 0 4 4" aria-hidden="true"><path d="M0 0H4V4H0z" fill="var(--die)"/>${PIP[f].map(([x, y]) => `<circle cx="${x === 1 ? 1.02 : x === 3 ? 2.98 : 2}" cy="${y === 1 ? 1.02 : y === 3 ? 2.98 : 2}" r=".4" fill="var(--pip)"/>`).join('')}</svg>`;
const SU = ['<path d="M12 2c3 5 9 8 9 13a4.500 4.500 0 0 1-7.500 3.300L15 22H9l1.500-3.700A4.500 4.500 0 0 1 3 15C3 10 9 7 12 2z"/>', '<path d="M12 21C5 15 2 12 2 8a5 5 0 0 1 10-1.500A5 5 0 0 1 22 8c0 4-3 7-10 13z"/>', '<path d="M12 1l8 11-8 11-8-11z"/>', '<path d="M12 2a4.800 4.800 0 0 1 4.200 7.200A4.800 4.800 0 1 1 13.500 17L15 22H9l1.500-5A4.800 4.800 0 1 1 7.800 9.200 4.800 4.800 0 0 1 12 2z"/>'];
const suit = (s: number, z: number): string => `<svg width="${z}" height="${z}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SU[s]}</svg>`;
const seg = (act: string, cur: string | number, L: [string | number, string][], name: string): string => `<div class="seg" role="group" aria-label="${name}">${L.map(([v, t]) => `<button data-a="${act}" data-v="${v}" data-k="${act}:${v}" class="${v === cur ? 'on' : ''}" aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;
const chk = (act: string, v: string, on: boolean, t: string, hot = false): string => `<button class="ckb ${on ? 'on' : ''} ${hot ? 'hot' : ''}" data-a="${act}" data-v="${v}" data-k="${act}:${v}" aria-pressed="${on}"><i>${on ? '✓' : ''}</i>${t}</button>`;
const lock = (i: number, on: boolean): string => ib(on ? 'lock' : 'open', on ? '固定を解除' : '固定', 'lkLock', String(i), { on, s: 15, cls: 's lkb' });
const big = (icon: string, t: string, off = false): string => `<button class="big1" data-a="lkRoll" data-k="lkRoll" title="${t}（R）"${off ? ' disabled' : ''}>${ic(icon, 40)}<b>${t}</b></button>`;
const sel = (id: string, name: string, cur: string, L: [string, string][]): string => `<label class="ob"><span>${name}</span><select data-lk="${id}">${L.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
const toSel = (r: K.Role): string => { const T = S.song.tracks.filter((t) => isDrum(t.inst) === (r === 'drums')), c = K.roleTrack(S.song, r, L.to[r]); return sel('to:' + r, '入れるトラック', c?.id || '', [...T.map((t) => [t.id, t.name] as [string, string]), ...(c ? [] : [['', '新しいトラック'] as [string, string]])]); };
function progRow(len: number): string { const { P, song } = prog(len), N = P.map((x) => chordName(x.c)), t = N.slice(0, 8).join(' ') + (N.length > 8 ? ' …' : ''); return `<h4>コード進行</h4><div class="row1">${seg('lkSrc', L.src, [['song', '曲'], ['dice', 'さいころ']], 'コード進行')}<span class="n pg" title="${esc(t)}">${L.src === 'song' && !song ? 'さいころ：' : ''}${t}</span></div>`; }

/* ---------- 組み立て ---------- */
const DEV: Record<string, [string, string]> = { シゴロ: ['up', '転調して繰り返す'], ゾロ目: ['pedal', 'ベースの音を固定する'], ヒフミ: ['stop', '終わりにブレイクを入れる'] };
/** 幅が狭いときは、切り替えと役の名前をタブの下の行に出す */
export const slim = (): boolean => $('#low').clientWidth < 1080;
export function luckHead(): string {
  let r = '', l = '';
  if (S.low === 'dice') { l = seg('lkMode', L.mode, MODES, 'さいころで作るもの'); const y = L.mode === 'c' && !fake ? K.yaku(L.c.d.f) : ''; if (y) { const [k, t] = DEV[y]; r = `<b class="win">${y}</b>${chk('lkDev', k, L.c[k as 'up'], t)}`; } }
  else if (S.low === 'wheel') { const N = [...new Set(L.wheel.rings.map((x) => x.n))]; if (N.length > 1 && !wheelT) r = `<b class="win">${L.wheel.par ? 'ポリリズム' : 'ポリメーター'}</b><span class="n">${N.join('・')} の輪が重なっています</span>`; }
  else if (S.low === 'slot') { const h = spin.some(Boolean) ? '' : K.slotHit(L.slot); if (h) r = `<b class="win">そろい</b><span class="n">${h}</span>${chk('lkSlot', 'fill', L.slot.fill, 'おかず')}${chk('lkSlot', 'stab', L.slot.stab, '決め')}`; }
  else if (S.low === 'poker') { const h = K.hand(L.poker.c); if (h.n && !face.includes(false)) r = `<b class="win">${h.n}</b><span class="n">${h.t}</span>`; }
  else if (run) r = `<span class="n">${run.i < run.ord.length ? `${run.i + 1} 回目 / ${run.ord.length} 回` : '結果'}</span>`;
  return l + '<div class="g"></div>' + r;
}
function diceBody(): string {
  const d = dice(), m = L.mode, F = fake || d.f, k = S.song.key, t = track(), dr = t ? K.roleOf(t) === 'drums' : false; let names: [string, string][] = [], side = '';
  if (m === 'c') {
    const Q = K.chordList(L.c, k); names = F.map((f, i) => [fake ? '…' : chordName(Q[i]), fake ? '' : `${degree(f, k) + 1} 番目`]);
    side = `<h4>雰囲気</h4>${seg('lkMood', L.c.mood, K.MOODS.map((x, i) => [i, x]), '雰囲気')}<h4>響き</h4>${seg('lkRich', L.c.rich, [[0, '3 和音'], [1, 'セブンス'], [2, 'ナインス']], '響き')}<h4>1 つの長さ</h4>${seg('lkLen', L.c.clen, [[0, '半小節'], [1, '1 小節'], [2, '2 小節']], '1 つの長さ')}<h4>弾き方</h4>${seg('lkStyle', L.c.style, K.CSTYLE.map((x, i) => [i, x[0]]), '弾き方')}<div class="gap"></div>${bb('c.odd')}<h4>展開</h4><div class="cks">${chk('lkDev', 'up', L.c.up, '転調')}${chk('lkDev', 'pedal', L.c.pedal, 'ベース固定')}${chk('lkDev', 'stop', L.c.stop, 'ブレイク')}${chk('lkDev', 'bass', L.c.bass, 'ベースも作る')}</div><h4>数</h4>${seg('lkNum', d.f.length, [[4, '4'], [8, '8']], 'さいころの数')}${toSel('chord')}`;
  } else if (m === 'm') { names = F.map((f, i) => [fake ? '…' : K.SHAPE[f - 1], `${i + 1} 小節目`]); side = `${bb('m.dens', 'm.reg', 'm.rep')}${progRow(d.f.length * bl())}<h4>数</h4>${seg('lkNum', d.f.length, [[4, '4'], [8, '8']], 'さいころの数')}${toSel('mel')}`; }
  else if (m === 'r') { names = F.map((_f, i) => [['キック', 'スネア', 'ハイハット', 'おかず'][i], fake ? '' : i === 3 && F[3] === 1 ? 'なし' : `型 ${F[i]}`]); side = `${bb('r.swing', 'r.hum', 'r.acc', 'r.bars')}${toSel('drums')}`; }
  else if (m === 's') {
    const ins = t ? K.soundOf(F, K.roleOf(t), t.inst).inst.k : 'piano', N = [['音源', dr ? 'ドラム' : instName(ins)], ['音の長さ', dr ? 'そのまま' : K.ENV[F[1] - 1][0]], ['空間', K.SPACE[F[2] - 1][0]], ['色づけ', K.TINT[F[3] - 1][0]]]; names = N.map(([a, b]) => [fake ? '…' : b, a]);
    side = sel('tr', 'トラック', S.tr, S.song.tracks.map((x) => [x.id, x.name]));
  } else { names = F.map((f, i) => [K.NUDGE[i], fake ? '' : f === 1 ? '変えない' : `${Math.round((f - 1) / 5 * L.n.amt)} %`]); const o = target() ? findClip(target()) : null; side = `${bb('n.amt')}<h4>クリップ</h4><div class="n">${o ? esc(o.tr.name) + '・' + (Math.floor(o.c.at / bl()) + 1) + ' 小節目から' : 'クリップが選択されていません'}</div>`; }
  return `${big('dice', '振る')}<div class="vis dcs ${d.f.length > 4 ? 'd8' : ''}">${F.map((f, i) => `<div class="dc ${d.lock[i] ? 'on' : ''}"><button class="df" data-a="lkFace" data-v="${i}" data-k="lkFace:${i}" title="次の目にする" aria-label="${i + 1} つ目のさいころ：${f}。次の目にする">${die(f)}</button><div><b>${names[i][0]}</b>${lock(i, d.lock[i])}</div><small>${names[i][1]}</small></div>`).join('')}</div><div class="side">${side}</div>`;
}
const drumOpts = (): [string, string][] => Object.keys(INSTS.drums.drum || {}).map((p) => [p, drumOf(+p)?.n || p]);
function wheelBody(): string {
  const w = L.wheel, st = 32, r = ring();
  return `${big('wheel', '回す')}<div class="vis whl"><canvas id="lkcv" aria-label="ルーレット"></canvas></div><div class="rgs"><h4>輪</h4>${w.rings.map((x, i) => `<div class="rg ${x === r ? 'on' : ''}" style="--c:${COLORS[i % COLORS.length]}"><button class="rgn" data-a="lkRing" data-v="${i}" data-k="lkRing:${i}" aria-pressed="${x === r}"><i class="sw"></i><span>${drumOf(x.p)?.n || x.p}</span><b>${x.n}</b></button><span class="str" aria-hidden="true">${Array.from({ length: w.par ? x.n : st }, (_, j) => `<i class="${K.hitAt(x, j) ? 'h' : ''}"></i>`).join('')}</span>${lock(i, x.lock)}</div>`).join('')}<div class="rowb" style="margin-top:6px"><button class="b" data-a="lkRadd" data-k="lkRadd"${w.rings.length > 5 ? ' disabled' : ''}>＋ 輪を追加</button>${ib('trash', '輪を削除', 'lkRdel', '', { off: w.rings.length < 2, s: 16 })}</div></div>
  <div class="side">${sel('drum', '音', String(r.p), drumOpts())}${bb('w.n', 'w.k', 'w.rot')}<h4>重ね方</h4>${seg('lkPar', w.par ? 1 : 0, [[0, 'マスをそろえる'], [1, '1 周をそろえる']], '重ね方')}${w.par ? '' : sel('grid', '1 マス', String(w.grid), [['0.5', '8 分音符'], ['0.25', '16 分音符'], [String(1 / 3), '3 連 8 分音符'], ['0.125', '32 分音符']])}<h4>全体</h4>${bb('w.swing', 'w.hum', 'w.acc', 'w.bars')}${toSel('drums')}</div>`;
}
const REEL: [string, string][] = [['ドラム', 'drum'], ['ベース', 'str'], ['コード', 'key']];
function slotBody(): string {
  const s = L.slot, sp = spin.some(Boolean);
  return `${big('slot', sp ? '止める' : '回す')}<div class="vis sls">${REEL.map(([n, i], j) => `<div class="rl ${s.lock[j] ? 'on' : ''}" style="--c:${COLORS[j]}"><div class="rlh">${ic(i, 15)}<b>${n}</b><span class="g"></span>${ib('up', '前の型', 'lkUp', String(j), { s: 14, cls: 's' })}${ib('down', '次の型', 'lkDn', String(j), { s: 14, cls: 's' })}${lock(j, s.lock[j])}</div><button class="rlb" data-a="lkStop" data-v="${j}" data-k="lkStop:${j}" aria-label="${n}：${spin[j] ? '止める' : K.STYLES[s.r[j]].n}"><canvas data-reel="${j}"></canvas></button></div>`).join('')}</div>
  <div class="side"><h4>系統</h4>${seg('lkFam', s.fam, [[-1, 'すべて'], ...K.FAM.map((x, i) => [i, x] as [number, string])], '系統')}<div class="gap"></div>${bb('s.cx', 's.swing', 's.bars')}${progRow(s.bars * bl())}<h4>最後の小節</h4><div class="cks">${chk('lkSlot', 'fill', s.fill, 'おかず')}${chk('lkSlot', 'stab', s.stab, '決め')}</div></div>`;
}
function pokerBody(): string {
  const p = L.poker, Z = K.split(p.form, p.bars), N = K.FORMS[p.form][1], mx = Z.reduce((a, b) => a + b, 0);
  return `${big('card', p.lock.some(Boolean) ? '交換' : '配る')}<div class="vis pks">${p.c.map((c, i) => `<div class="pk ${p.lock[i] ? 'on' : ''}"><button class="cd ${c.s === 1 || c.s === 2 ? 'red' : ''} ${face[i] ? '' : 'bk'}" data-a="lkLock" data-v="${i}" data-k="cd:${i}" aria-pressed="${p.lock[i]}" title="${p.lock[i] ? '固定を解除' : '固定'}" aria-label="${['スペード', 'ハート', 'ダイヤ', 'クラブ'][c.s]}の ${K.RANK(c.r)}">${face[i] ? `<b>${K.RANK(c.r)}</b>${suit(c.s, 15)}<span>${suit(c.s, 44)}</span>` : ''}</button><div><b>${N[i]}</b>${lock(i, p.lock[i])}</div><small>${Z[i]} 小節・${face[i] ? K.SUIT[c.s][0] : '…'}</small></div>`).join('')}</div>
  <div class="side"><h4>盛り上がり</h4><div class="eng">${p.c.map((c, i) => `<i style="flex:${Z[i] / mx};height:${face[i] ? 12 + K.energy(c, p.depth) * 88 : 6}%" title="${N[i]}"></i>`).join('')}</div><h4>曲の型</h4>${seg('lkForm', p.form, K.FORMS.map((x, i) => [i, x[0]]), '曲の型')}<div class="gap"></div>${bb('p.bars', 'p.depth')}<h4>演奏</h4>${seg('lkOld', p.old ? 1 : 0, [[0, '新しく作る'], [1, '今のクリップ']], '演奏')}${p.old ? '' : `<div class="ob"><span>型</span><span class="n pg">${p.old ? '' : L.slot.r.map((x) => K.STYLES[x].n).join('・')}</span></div>${progRow(16)}`}<div class="rowb" style="margin-top:8px"><button class="b" data-a="lkSort" data-k="lkSort">数字の順に並べる</button></div></div>`;
}

/* ---------- 丁半（聞き比べ） ---------- */
/** ord：丁が案 1 なら 0、案 2 なら 1。pk：選んだ案 */
interface Run { ord: number[]; pk: number[]; i: number; side: number; names: string[]; lu: number; use: ((s: Song) => void)[]; busy: boolean }
let run: Run | null = null, mem = '';
type Case = { name: string; do: (s: Song) => void };
const allFx = (): [string, string][] => [...S.song.tracks.map((t) => [t.name, t.fx] as const), ['全体', S.song.master.fx] as const].flatMap(([n, F]) => known(F).map((f) => [f.id, `${n}：${FX[f.k].n}`] as [string, string]));
function cases(): [Case, Case] | null {
  const b = L.blind, t = track();
  if (b.kind === 'fx') { const F = allFx(), c = F.find((x) => x[0] === b.fx) || F[0]; if (!c) return null; const set = (on: boolean) => (s: Song) => { for (const o of [s.master, ...s.tracks]) for (const f of o.fx) if (f.id === c[0]) f.on = on; }; return [{ name: c[1] + ' なし', do: set(false) }, { name: c[1] + ' あり', do: set(true) }]; }
  if (b.kind === 'mem') return mem ? [{ name: '覚えた状態', do: (s) => { const m = JSON.parse(mem) as Song; for (const k of Object.keys(s)) delete (s as unknown as Record<string, unknown>)[k]; Object.assign(s, m); } }, { name: '今の状態', do: () => {} }] : null;
  if (!t) return null; const on = (f: (x: Song['tracks'][number]) => void) => (s: Song) => { const x = s.tracks.find((y) => y.id === t.id); if (x) f(x); };
  if (b.kind === 'inst') return isDrum(t.inst) ? null : [{ name: instName(t.inst.k), do: () => {} }, { name: instName(b.inst), do: on((x) => { x.inst = { ...(x.inst.oct ? { oct: x.inst.oct } : {}), k: b.inst }; }) }];
  return [{ name: '今の音量', do: () => {} }, { name: `${b.db > 0 ? '+' : '−'}${Math.abs(b.db)} dB`, do: on((x) => { x.vol = clamp(Math.round((x.vol + b.db) * 10) / 10, -60, 6); }) }];
}
function ranges(): [string, string, number, number][] { const g = bl(), a = at(), l = S.song.loop; return [['4', '再生位置から 4 小節', a, a + 4 * g], ['8', '再生位置から 8 小節', a, a + 8 * g], ...(l.on ? [['loop', 'ループの範囲', l.a, l.b] as [string, string, number, number]] : []), ...S.song.sections.map((s) => [s.id, s.name, s.at, s.at + s.len] as [string, string, number, number])]; }
async function blindStart(): Promise<void> {
  if (run) { run = null; quiet(); draw(); return; }
  const c = cases(); if (!c) { toast(L.blind.kind === 'fx' ? '比べるエフェクトがありません' : L.blind.kind === 'mem' ? '先に「今の状態を覚える」を押してください' : '音源のあるトラックを選択してください', true); return; }
  const R = ranges(), [, , a, b] = R.find((x) => x[0] === L.blind.range) || R[0]; if (a >= songEnd(S.song)) { toast('範囲の中に音がありません', true); return; }
  quiet(); const me = ++turn, r: Run = { ord: Array.from({ length: L.blind.n }, () => (Math.random() < 0.5 ? 0 : 1)), pk: [], i: 0, side: 0, names: c.map((x) => x.name), lu: 0, use: c.map((x) => x.do), busy: true }; run = r; draw();
  try {
    await PL.wake(); const sr = PL.rate(), X: [Float32Array, Float32Array][] = [];
    for (const k of c) { const s = copy(); k.do(s); const x = await mixdown(s, sr, a, b, true, async () => (await pause()) && me === turn); if (!x || me !== turn) return; X.push(wrap(x, Math.round((((b - a) * 60) / s.bpm) * sr))); }
    const l = X.map((x) => lufs(x, sr)); if (!l.every(isFinite)) { run = null; draw(); toast('範囲の中に音がありません', true); return; }
    // 小さいほうに合わせて、音量の差で選ばれないようにする
    const lo = Math.min(...l); r.lu = lo; r.busy = false; PL.stop(); PL.listen(X, l.map((v) => Math.pow(10, (lo - v) / 20)), r.ord[0]); draw();
  } catch (e) { if (me === turn) { run = null; quiet(); draw(); toast('聞き比べを始められませんでした：' + errText(e), true); } }
}
function blindBody(): string {
  const b = L.blind, c = cases(), dis = run ? ' inert' : '', done = run && run.i >= run.ord.length; let mid = '';
  if (run && done) {
    const n = run.ord.length, k = run.pk.filter((x) => x === 1).length, w = k * 2 > n ? 1 : k * 2 < n ? 0 : -1, z = Math.max(k, n - k);
    mid = `<div class="vis res"><h3>${w < 0 ? '引き分け' : `案 ${w + 1}「${esc(run.names[w])}」`}</h3><p>${n} 回中 ${z} 回選びました${w < 0 ? '' : chance(n, z) < 0.1 ? '。はっきりした差があります' : '。差は小さめです'}</p><div class="rs">${run.pk.map((x, i) => `<span class="${x === w ? 'on' : ''}">${i + 1}<b>案 ${x + 1}</b></span>`).join('')}</div><div class="rowb">${run.names.map((x, i) => `<button class="${i === w ? 'go' : 'b'}" data-a="lkUse" data-v="${i}" data-k="lkUse:${i}">案 ${i + 1}「${esc(x)}」にする</button>`).join('')}</div></div>`;
  } else mid = `<div class="vis chs">${['丁', '半'].map((x, i) => { const on = !!run && !run.busy && run.side === i; return `<div class="ch ${on ? 'on' : ''}"><button class="chb" data-a="lkSide" data-v="${i}" data-k="lkSide:${i}"${run && !run.busy ? '' : ' disabled'} aria-pressed="${on}" aria-label="${x}を聞く"><span class="kj">${x}</span><small>${ic(on ? 'mix' : 'play', 14)}${run?.busy ? '準備中…' : on ? '再生中' : '聞く'}</small><i class="pr"><i></i></i></button><button class="${on ? 'go' : 'b'}" data-a="lkPick" data-v="${i}" data-k="lkPick:${i}"${run && !run.busy ? '' : ' disabled'}>${x}にする</button></div>`; }).join('')}</div>`;
  const what = b.kind === 'fx' ? (allFx().length ? sel('b:fx', 'エフェクト', b.fx, allFx()) : '<div class="n">エフェクトがありません</div>') : b.kind === 'mem' ? `<div class="rowb"><button class="b" data-a="lkMem" data-k="lkMem">今の状態を覚える</button><span class="n" style="align-self:center">${mem ? '覚えています' : ''}</span></div>` : sel('tr', 'トラック', S.tr, S.song.tracks.map((x) => [x.id, x.name])) + (b.kind === 'inst' ? sel('b:inst', '案 2 の音源', b.inst, GROUPS.slice(1).flatMap(([, G]) => G.map(([k]) => [k, instName(k)] as [string, string]))) : bb('b.db'));
  return `${big('cup', run ? (done ? 'もう一度' : 'やめる') : '伏せる')}${mid}<div class="side"${dis}><h4>比べるもの</h4>${seg('lkKind', b.kind, [['fx', 'エフェクト'], ['inst', '音色'], ['mix', '音量'], ['mem', '前の状態']], '比べるもの')}<div class="gap"></div>${what}${c ? `<div class="ob"><span>案 1</span><span class="pg">${esc(c[0].name)}</span></div><div class="ob"><span>案 2</span><span class="pg">${esc(c[1].name)}</span></div>` : ''}<h4>聞き方</h4>${sel('b:range', '範囲', b.range, ranges().map((x) => [x[0], x[1]]))}${bb('b.n')}${run && !run.busy ? `<div class="ob"><span>そろえた音量</span><span class="pg">${run.lu.toFixed(1).replace('-', '−')} LUFS</span></div>` : ''}</div>`;
}
let was = '', saved = '', grown = false, thin = false;
/** 大きさが変わったとき */
export function sizeLuck(): void { if (!isLuck()) return; if (slim() !== thin) { thin = slim(); draw(); } else paintLuck(); }
export function drawLuck(): void {
  const el = $('#luck'), on = isLuck(); el.hidden = !on; const tab = on ? S.low + (S.low === 'dice' ? L.mode : '') : '';
  if (tab !== was) { was = tab; settle(); if (hear || run) { run = null; quiet(); } }
  if (!on) return; if (hear && PL.playing()) quiet();
  const head = slim() ? luckHead() : '', H0 = $('#lkh'); H0.hidden = !head || head === '<div class="g"></div>'; put(H0, head);
  if (innerWidth <= 700 && !grown) { grown = true; S.lowH = Math.max(S.lowH, Math.round(innerHeight * 0.52)); $('#low').style.height = S.lowH + 'px'; }
  put($('#lkm'), S.low === 'dice' ? diceBody() : S.low === 'wheel' ? wheelBody() : S.low === 'slot' ? slotBody() : S.low === 'poker' ? pokerBody() : blindBody()); $('#lkf').hidden = S.low === 'blind';
  if (S.low !== 'blind') {
    const t = S.low === 'dice' ? 'dice:' + L.mode : S.low, H = L.hist.filter((h) => h.t === t), cur = JSON.stringify(S.low === 'dice' ? L[L.mode] : L[S.low as 'slot']), seed = S.low === 'dice' ? (dice().pure ? dice().seed : -1) : S.low === 'poker' ? (L.poker.pure ? L.poker.seed : -1) : (S.low === 'slot' ? L.slot : L.wheel).seed, ok = !!plan(), sound = S.low === 'dice' && (L.mode === 's' || L.mode === 'n');
    put($('#lkf'), `<label class="num"><span>番号</span><input id="lkseed" inputmode="numeric" maxlength="9" value="${seed >= 0 && !rolling() ? K.seedText(seed) : ''}" placeholder="—" aria-label="番号"></label><div class="hs" aria-label="記録">${H.map((h) => { const i = L.hist.indexOf(h), n = h.f ? h.f.map((f) => die(f, 14)).join('') : esc(h.label); return `<button class="hb ${h.s === cur ? 'on' : ''}" data-a="lkHist" data-v="${i}" data-k="lkHist:${i}" title="この結果に戻す" aria-label="${h.f ? h.f.join('・') : esc(h.label)} に戻す">${n}</button>`; }).join('')}</div>${chk('lkAll', '', L.all, '曲と合わせる')}<button class="b" data-a="lkHear" data-k="lkHear"${ok ? '' : ' disabled'}>${ic(hear ? 'stop' : 'play', 15)}${busy ? '準備中…' : hear ? '停止' : '試聴'}</button><button class="go" data-a="lkPut" data-k="lkPut"${ok && !rolling() ? '' : ' disabled'}>${sound ? '曲に反映する' : `${Math.floor(at() / bl() + 1e-6) + 1} 小節目に入れる`}</button>`);
  }
  paintLuck(); relisten(); const j = JSON.stringify(L); if (j !== saved) { saved = j; try { localStorage.setItem(KEY, j); } catch { /* 保存できないときは、閉じるまで覚える */ } }
}

/* ---------- 描く ---------- */
const TOP = -Math.PI / 2, TAU = Math.PI * 2;
let geo = { c: 0, R: 0, w: 0 };
function spinA(): number { if (!wheelT) return 0; const x = (performance.now() - wheelT) / 1300; if (x >= 1) { wheelT = 0; setTimeout(draw); return 0; } return TAU * 3 * (1 - x) ** 3; }
export function paintLuck(): void {
  if (S.low === 'wheel') {
    const cv = $<HTMLCanvasElement>('#lkcv'); if (!cv) return; const box = cv.parentElement as HTMLElement, s = Math.floor(Math.min(box.clientWidth, box.clientHeight, 420)); if (s < 90) return; const g = fitCanvas(cv, s, s), w = L.wheel, c = s / 2, R = c - 5, wd = Math.min(30, (R * 0.66) / w.rings.length), a0 = spinA(); geo = { c, R, w: wd };
    const pos = PL.listening(), beat = pos < 0 || !hear ? -1 : pos * w.bars * bl();
    w.rings.forEach((r, i) => {
      const o = R - i * wd, da = TAU / r.n, gap = Math.min(0.03, da * 0.12), col = COLORS[i % COLORS.length], sg = r === ring();
      for (let j = 0; j < r.n; j++) { g.beginPath(); g.arc(c, c, o - 1, TOP + a0 * (i % 2 ? -1 : 1) + j * da + gap, TOP + a0 * (i % 2 ? -1 : 1) + (j + 1) * da - gap); g.arc(c, c, o - wd + 2, TOP + a0 * (i % 2 ? -1 : 1) + (j + 1) * da - gap, TOP + a0 * (i % 2 ? -1 : 1) + j * da + gap, true); g.closePath(); g.fillStyle = K.hitAt(r, j) ? col : sg ? C.bg4 : C.bg3; g.fill(); }
      // 玉：いま通っているポケット
      const st = K.pocket(w, r, bl()), u = beat < 0 ? 0 : (beat / st / r.n) % 1, x = TOP - a0 * 1.7 * (i % 2 ? 1 : -1) + u * TAU + (beat < 0 ? da / 2 : 0), rr = o - wd / 2, bz = Math.max(3, Math.min(6, wd * 0.22)); g.beginPath(); g.arc(c + Math.cos(x) * rr, c + Math.sin(x) * rr, bz, 0, TAU); g.fillStyle = C.wt; g.fill(); g.strokeStyle = C.bg0; g.lineWidth = 1.5; g.stroke(); g.lineWidth = 1;
    });
    g.fillStyle = C.tx; g.textAlign = 'center'; g.font = '600 20px "Noto Sans JP","Noto Sans CJK JP",sans-serif'; g.fillText(beat >= 0 ? String(Math.floor(beat / bl()) + 1) : String(w.rings.length), c, c + 1); g.textAlign = 'left';
  }
  if (S.low === 'slot') document.querySelectorAll<HTMLCanvasElement>('[data-reel]').forEach((cv) => reel(cv, +(cv.dataset.reel as string)));
}
function reel(cv: HTMLCanvasElement, i: number): void {
  const b = cv.parentElement as HTMLElement, w = b.clientWidth, h = b.clientHeight; if (w < 40 || h < 60) return; const g = fitCanvas(cv, w, h), n = K.STYLES.length, rh = h / 2.2, off = spin[i] ? ((performance.now() - spin[i]) / 70) % n : 0;
  g.fillStyle = C.bg0; g.fillRect(0, 0, w, h); g.fillStyle = C.bg3; g.fillRect(0, h / 2 - rh / 2, w, rh);
  for (let k = -2; k <= 2; k++) { const f = off - Math.floor(off), y = h / 2 - rh / 2 + (k - f) * rh, j = (L.slot.r[i] + k + Math.floor(off) + n * 9) % n, mid = Math.abs(k - f) < 0.5; if (y > h || y + rh < 0) continue; g.globalAlpha = mid ? 1 : 0.32; sym(g, j, i, 10, y, w - 20, rh, mid); }
  g.globalAlpha = 1; g.fillStyle = C.wt; g.fillRect(0, Math.round(h / 2 - rh / 2) - 1, w, 2); g.fillRect(0, Math.round(h / 2 + rh / 2) - 1, w, 2);
}
/** 型の図：ドラムは楽器ごとの行、ベースは高さ、コードは長さ */
function sym(g: CanvasRenderingContext2D, j: number, i: number, x: number, y: number, w: number, h: number, on: boolean): void {
  const s = K.STYLES[j], q = w / 16, t = y + 26, H = h - 34; g.fillStyle = C.tx; g.font = `${on ? 700 : 400} 12px "Noto Sans JP","Noto Sans CJK JP",sans-serif`; g.fillText(s.n, x, y + 14); g.fillStyle = COLORS[i]; if (H < 8) return;
  if (!i) { const D = Object.values(s.d), rh = H / D.length; D.forEach((p, r) => { for (let k = 0; k < 16; k++) if (p[k] !== '.' && !(p[k] === '+' && L.slot.cx < 70) && !(p[k] === 'o' && L.slot.cx < 40)) g.fillRect(x + k * q, t + r * rh, Math.max(3, q * 0.62), Math.min(5, rh * 0.7)); }); return; }
  const p = i === 1 ? s.b : s.c; for (let k = 0; k < 16; k++) { const c = p[k]; if (c === '.' || c === '-') continue; let d = 1; while (p[k + d] === '-') d++; if (i === 1) { const l = { '0': 0, a: 1, '3': 1.5, '5': 2, '8': 3 }[c] ?? 0; g.fillRect(x + k * q, t + (1 - l / 3) * (H - 5), d * q - 2, 5); } else if (/\d/.test(c)) g.fillRect(x + k * q, t + (1 - +c / 3) * (H - 5), d * q - 2, 5); else for (let r = 0; r < 3; r++) g.fillRect(x + k * q, t + (r * H) / 3, d * q - 2, 5); }
}
export function moveLuck(): void {
  if (!isLuck()) return; if (S.low === 'wheel' && (wheelT || hear)) paintLuck(); else if (S.low === 'slot' && spin.some(Boolean)) paintLuck();
  if (S.low === 'blind' && run) document.querySelectorAll<HTMLElement>('.pr>i').forEach((e) => { e.style.width = Math.max(0, PL.listening()) * 100 + '%'; });
}

/* ---------- 操作 ---------- */
export function initLuck(): void {
  $('#luck').addEventListener('pointerdown', (e) => {
    const cv = e.target as HTMLCanvasElement; if (cv.id !== 'lkcv' || e.button) return; const x = e.offsetX - geo.c, y = e.offsetY - geo.c, i = Math.floor((geo.R - Math.hypot(x, y)) / geo.w), r = L.wheel.rings[i]; if (i < 0 || !r || wheelT) return;
    const j = Math.floor((((Math.atan2(y, x) - TOP) / TAU + 1) % 1) * r.n), h = [...r.hits], k = (((j - r.rot) % r.n) + r.n) % r.n; h[k] = !h[k]; r.hits = h; L.ring = i; draw();
  });
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLSelectElement, k = el.dataset.lk, v = el.value;
    if (el.id === 'lkseed') { const n = v.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\D/g, ''); if (!n) { draw(); return; } const o: { lock: boolean[] } | null = S.low === 'dice' ? dice() : S.low === 'slot' ? L.slot : S.low === 'poker' ? L.poker : null; if (o) o.lock = o.lock.map(() => false); if (S.low === 'wheel') L.wheel.rings.forEach((r) => { r.lock = false; }); roll(+n % K.SEEDS); return; }
    if (!k) return;
    if (k.startsWith('to:')) L.to[k.slice(3) as K.Role] = v; else if (k === 'tr') S.tr = v; else if (k === 'drum') ring().p = +v; else if (k === 'grid') L.wheel.grid = +v; else if (k === 'b:fx') L.blind.fx = v; else if (k === 'b:inst') L.blind.inst = v; else if (k === 'b:range') L.blind.range = v; draw();
  });
}
const set = (f: (v: string) => void) => (v: string): void => { f(v); draw(); };
const turnReel = (d: number) => set((v) => { const i = +v, n = K.STYLES.length, s = L.slot; stopReel(i); do s.r[i] = (s.r[i] + d + n) % n; while (s.fam >= 0 && K.STYLES[s.r[i]].g !== s.fam); s.r = [...s.r]; });
Object.assign(ACT, {
  lkRoll: rollNow, lkMode: set((v) => { L.mode = v as Mode; }),
  lkLock: set((v) => { const i = +v; if (S.low === 'wheel') { L.wheel.rings[i].lock = !L.wheel.rings[i].lock; return; } const o: { lock: boolean[] } = S.low === 'dice' ? dice() : S.low === 'slot' ? L.slot : L.poker; o.lock = o.lock.map((x, j) => (j === i ? !x : x)); }),
  lkFace: set((v) => { settle(); const d = dice(); d.f = d.f.map((x, i) => (i === +v ? (x % 6) + 1 : x)); d.x = d.x.map((x, i) => (i === +v ? 1 : x)); d.pure = false; }),
  lkMood: set((v) => { L.c.mood = +v; }), lkRich: set((v) => { L.c.rich = +v; }), lkLen: set((v) => { L.c.clen = +v; }), lkStyle: set((v) => { L.c.style = +v; }), lkSrc: set((v) => { L.src = v as 'song'; }), lkAll: set(() => { L.all = !L.all; }),
  lkDev: set((v) => { const k = v as 'up'; L.c[k] = !L.c[k]; }), lkSlot: set((v) => { const k = v as 'fill'; L.slot[k] = !L.slot[k]; }),
  lkNum: set((v) => { settle(); const d = dice(), n = +v, x = K.rollPlain({ ...K.newDice(n) }, Math.floor(Math.random() * K.SEEDS)); Object.assign(d, { f: x.f.map((q, i) => d.f[i] ?? (L.mode === 'c' ? d.f[i % 4] : q)), x: x.x.map((q, i) => d.x[i] ?? q), lock: x.lock.map((_, i) => d.lock[i] ?? false), pure: false }); }),
  lkRing: set((v) => { L.ring = +v; }), lkPar: set((v) => { L.wheel.par = v === '1'; }), lkRdel: set(() => { const R = L.wheel.rings; R.splice(R.indexOf(ring()), 1); L.ring = Math.max(0, L.ring - 1); }),
  lkRadd: set(() => { const R = L.wheel.rings, p = [42, 46, 70, 37, 39, 56, 54, 51].find((x) => !R.some((r) => r.p === x)) || 42, n = [16, 12, 7, 5, 9, 11][R.length] || 16; R.push({ p, n, hits: K.euclid(Math.ceil(n / 3), n), rot: 0, lock: false }); L.ring = R.length - 1; }),
  lkFam: set((v) => { L.slot.fam = +v; }), lkUp: turnReel(-1), lkDn: turnReel(1), lkStop: (v: string) => { if (spin[+v]) stopReel(+v); },
  lkForm: set((v) => { L.poker.form = +v; }), lkOld: set((v) => { L.poker.old = v === '1'; }), lkSort: set(() => { settle(); const p = L.poker, o = p.c.map((c, i) => [c, p.lock[i]] as const).sort((a, b) => a[0].r - b[0].r); p.c = o.map((x) => x[0]); p.lock = o.map((x) => x[1]); p.pure = false; }),
  lkHist: set((v) => { settle(); const h = L.hist[+v]; if (!h) return; const o = JSON.parse(h.s); if (h.t.startsWith('dice')) (L as unknown as Record<string, unknown>)[L.mode] = o; else (L as unknown as Record<string, unknown>)[h.t] = o; }),
  lkHear: () => { if (hear) { quiet(); draw(); } else void listen(); },
  lkPut: () => {
    const p = plan(); if (!p) return; const both = S.low === 'dice' && (L.mode === 's' || L.mode === 'n'); quiet(); let r = { clips: [] as string[], tracks: [] as string[] };
    edit(() => { r = p.put(S.song); S.notes.clear(); if (r.clips.length) S.clips = new Set(r.clips); if (r.tracks.length && !both) S.tr = r.tracks[0]; });
    const a = Math.floor(p.a / bl() + 1e-6) + 1, z = Math.ceil((p.a + p.len) / bl() - 1e-6); toast(both ? '曲に反映しました' : `${a === z ? a : `${a}〜${z}`} 小節目に入れました`);
  },
  lkKind: set((v) => { L.blind.kind = v as 'fx'; }), lkMem: set(() => { mem = JSON.stringify(parseSong(snapshot())); }),
  lkSide: (v: string) => { if (!run || run.busy) return; run.side = +v; PL.hearOne(run.side ? 1 - run.ord[run.i] : run.ord[run.i]); draw(); },
  lkPick: (v: string) => { const r = run; if (!r || r.busy) return; r.pk.push(+v ? 1 - r.ord[r.i] : r.ord[r.i]); r.i++; r.side = 0; if (r.i >= r.ord.length) PL.silence(); else PL.hearOne(r.ord[r.i]); draw(); },
  lkUse: (v: string) => { const r = run; if (!r) return; run = null; quiet(); edit(() => { const s = copy(); r.use[+v](s); putSong(s); }); toast(`案 ${+v + 1} にしました`); },
});
