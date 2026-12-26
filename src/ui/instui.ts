// 音源の画面：シンセ・ドラムマシン・サンプラーのつまみとグラフ
import { $, ACT, bar, dialog, drag, errText, esc, fitCanvas, ib, isDbl, put, toast, type Bar } from './dom';
import { S, draw, edit, track } from './state';
import { ic } from './icons';
import { C } from './look';
import * as PL from './player';
import { instIcon, instName, kindName, makeInst } from './insts';
import { COLORS, clamp, newTrack, uid, type Track } from '../core/model';
import { PADK, isNew, padOf, renderNote, rowName, type Inst, type Pad } from '../core/inst';
import { PAD, PADS, SMP, SYN, flat, type Group } from '../core/instdefs2';
import { KITS, SYNS, kitInst, synInst } from '../core/presets';
import { fmt, fromPos, toPos, type Param } from '../core/fxdefs';
import { MAX_SEC, onsetOf, pitchOf, putSample, sampleOf, secOf } from '../core/samples';
import { adsr } from '../core/voice';
import { noteName } from '../core/time';
import { roleOf } from '../core/luck';

let sel = 36;
const cur = (): Track | null => { const t = track(); return t && isNew(t.inst) ? t : null; };
const padIn = (i: Inst): Pad => (i.pads ||= {})[sel] || (i.pads[sel] = JSON.parse(JSON.stringify(KITS[0][2][sel])) as Pad);
const groups = (i: Inst): Group[] => (i.k === 'synth' ? SYN : i.k === 'sampler' ? SMP : padOf(i, sel)?.smp ? PADS : PAD);
const vals = (i: Inst): Record<string, number> => (i.k === 'kit' ? padOf(i, sel)?.p || {} : i.p || {});
const val = (i: Inst, q: string): number => vals(i)[q] ?? flat(groups(i))[q].d;
const setVal = (i: Inst, q: string, v: number): void => { if (i.k === 'kit') padIn(i).p[q] = v; else (i.p ||= {})[q] = v; };
const text = (d: Param, v: number): string => (d.u === 'note' ? noteName(Math.round(v)) : fmt(d, v));
export function insBar(id: string, q: string): Bar | null {
  const t = track(id), d = t && isNew(t.inst) ? flat(groups(t.inst))[q] : null; if (!t || !d) return null; const I = (): Inst => (track(id) || t).inst;
  return { name: d.n, pos: () => toPos(d, val(I(), q)), set: (p) => setVal(I(), q, fromPos(d, p)), def: toPos(d, d.d), step: d.int ? 1 / (d.b - d.a) : 0.01, text: () => text(d, val(I(), q)) };
}

/* ---------- 自分のプリセット ---------- */
const KEY = 'shigoro-presets';
const mine = (): Inst[] => { try { const L = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(L) ? L.filter((x) => x && x.n && (x.k === 'synth' || x.k === 'kit')) : []; } catch { return []; } };
const store = (L: Inst[]): void => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) { toast('プリセットを保存できませんでした：' + errText(e), true); } };
function presetSel(i: Inst): string {
  const U = mine().filter((x) => x.k === i.k), own = U.some((x) => x.n === i.n), o = (v: string, n: string, on: boolean) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(n)}</option>`, G = i.k === 'synth' ? [...new Set(SYNS.map((x) => x[2]))].map((g) => `<optgroup label="${g}">${SYNS.filter((x) => x[2] === g).map((x) => o(x[0], x[1], !own && x[1] === i.n)).join('')}</optgroup>`).join('') : KITS.map((x) => o(x[0], x[1], !own && x[1] === i.n)).join('');
  return `<select id="insps" aria-label="プリセット" title="プリセット">${i.n ? '' : o('', 'プリセット…', true)}${U.length ? `<optgroup label="保存したもの">${U.map((x) => o('u:' + x.n, x.n as string, x.n === i.n)).join('')}</optgroup>` : ''}${G}</select>${ib('save', 'プリセットを保存', 'insSave', '', { s: 16 })}${own ? ib('trash', '保存したプリセットを削除', 'insDel', '', { s: 16 }) : ''}`;
}

/* ---------- 組み立て ---------- */
export function insHead(): string {
  const t = cur(); if (!t) return ''; const i = t.inst, s = i.k === 'sampler' ? sampleOf(i.smp) : null;
  return `<b class="cn">${esc(t.name)}</b><span class="sp"></span>${i.k === 'sampler' ? `<button class="b" data-a="insFile" data-k="insFile">ファイルを開く</button>${s ? `<span class="n cn">${esc(s.name)}・${secOf(s).toFixed(2)} 秒</span>` : ''}` : presetSel(i)}<span class="sp"></span><button class="b" data-a="insHear" data-k="insHear"${i.k === 'sampler' && !s ? ' disabled' : ''}>${ic('play', 13)} 試聴</button>`;
}
export function drawInst(): void {
  const el = $('#ins'); el.hidden = S.low !== 'inst'; if (el.hidden) return; const t = cur(), i = t?.inst, none = !i || (i.k === 'sampler' && !sampleOf(i.smp));
  $('#insemp').hidden = !none;
  put($('#insemp'), !i ? (track() ? `<div class="pk3">${['synth', 'kit', 'sampler'].map((k) => `<button class="tile" data-a="inst" data-v="${k}" data-k="pk:${k}">${ic(instIcon(k), 18)}<span>${kindName(k)}</span></button>`).join('')}</div>` : '') : none ? `<div class="pk3 one"><button class="go" data-a="insFile">音のファイルを開く</button>${i.smp ? '<span class="n">この曲のサンプルが見つかりません</span>' : ''}</div>` : '');
  el.classList.toggle('kit', i?.k === 'kit'); if (!t || !i || none) { put($('#insp'), ''); put($('#insl'), ''); return; }
  put($('#insp'), i.k !== 'kit' ? '' : PADK.map((p) => `<button class="tile ${p === sel ? 'on' : ''}" data-a="insPad" data-v="${p}" data-k="insPad:${p}" aria-pressed="${p === sel}"><span class="pn">${padOf(i, p)?.smp ? ic('wave', 13) : ''}${esc(rowName(i, p))}</span></button>`).join(''));
  const V = vals(i), row = (q: string, d: Param): string => (d.if && V[d.if] ? '' : d.o ? `<label class="ob"><span>${d.n}</span><select data-insq="${q}">${d.o.map((o, k) => `<option value="${k}"${k === Math.round(val(i, q)) ? ' selected' : ''}>${o}</option>`).join('')}</select></label>` : bar(`ins:${t.id}:${q}`));
  const pad = i.k === 'kit' ? padOf(i, sel) : null, src = pad ? `<section><h4>音の元</h4><div class="rowb"><button class="b" data-a="insFile" data-k="insFile">サンプルを開く</button>${pad.smp ? '<button class="b" data-a="insSyn" data-k="insSyn">サンプルを解除</button>' : ''}</div>${pad.smp ? `<div class="n" style="margin-top:6px">${esc(sampleOf(pad.smp)?.name || 'サンプルが見つかりません')}</div>` : ''}</section>` : '';
  put($('#insl'), src + groups(i).map(([n, D]) => `<section><h4>${n}</h4>${Object.entries(D).map(([q, d]) => row(q, d)).join('')}</section>`).join('')); paintInst();
}

/* ---------- グラフ ---------- */
type Box = { k: 'wave' | 'filt' | 'fenv' | 'env' | 'smp' | 'hit'; x: number; y: number; w: number; h: number };
let W = 0, H = 0, memo = { k: '', a: [] as [number, number][] };
const boxes = (i: Inst): Box[] => {
  const K: Box['k'][] = i.k === 'kit' ? ['hit'] : i.k === 'sampler' ? ['smp', 'filt', 'fenv', 'env'] : ['wave', 'filt', 'fenv', 'env'], two = K.length > 1 && W < 720, n = two ? 2 : K.length, h = two ? H / 2 : H;
  const fr = !two && i.k === 'sampler' ? [2.2, 1, 1, 1] : K.map(() => 1), tot = two ? 2 : fr.reduce((a, b) => a + b, 0); let x = 0; return K.map((k, j) => { if (two && j === 2) x = 0; const w = (W * fr[j]) / tot, b = { k, x, y: two ? Math.floor(j / n) * h : 0, w: w - 1, h: h - 1 }; x += w; return b; });
};
const FL = 20, FH = 20000, fx = (b: Box, f: number): number => b.x + (Math.log(clamp(f, FL, FH) / FL) / Math.log(FH / FL)) * b.w, fy = (b: Box, d: number): number => b.y + b.h * 0.42 - (d / 30) * b.h * 0.42;
const EQ: Record<string, [string, string, string, string]> = { env: ['a', 'd', 's', 'r'], fenv: ['a2', 'd2', 's2', 'r2'] };
/** 変化のグラフの点：立ち上がり・減衰と保つ高さ・余韻。横は、つまみの位置に合わせる */
function pts(i: Inst, b: Box): { D: Param[]; X: number[]; Y: (v: number) => number } {
  const A = flat(groups(i)), D = EQ[b.k].map((q) => A[q]), u = (b.w - 20) / 3.5, v = (j: number): number => toPos(D[j], val(i, EQ[b.k][j])) * u, x0 = b.x + 8, x1 = x0 + v(0), x2 = x1 + v(1), x3 = x2 + u * 0.5; return { D, X: [x0, x1, x2, x3, x3 + v(3)], Y: (z) => b.y + b.h - 10 - z * (b.h - 32) };
}
function filtDb(i: Inst, f: number): number {
  const s = f / val(i, 'fc'), ty = val(i, 'ft'), H2 = (k: number, m: number): number => { const re = 1 - s * s, im = k * s, n = m === 0 ? 1 : m === 1 ? s ** 4 : im * im; return 10 * Math.log10(n / (re * re + im * im) + 1e-9); };
  return H2(2 - 1.94 * (val(i, 'fr') / 100), ty < 2 ? 0 : ty === 2 ? 1 : 2) + (ty === 0 ? H2(1.3, 0) : 0);
}
/** 左右をまとめた、列ごとの下と上 */
function peaks(x: Float32Array[], n: number): [number, number][] { const L = x[0].length; return Array.from({ length: n }, (_, j) => { let lo = 0, hi = 0; const a = Math.floor((j * L) / n), b = Math.max(a + 1, Math.floor(((j + 1) * L) / n)), st = Math.max(1, Math.floor((b - a) / 200)); for (const c of x) for (let k = a; k < b && k < L; k += st) { if (c[k] < lo) lo = c[k]; if (c[k] > hi) hi = c[k]; } return [lo, hi]; }); }
const MK = ['st', 'ls', 'en'];
const mx = (i: Inst, b: Box, q: string): number => { const A = val(i, 'st'), Z = val(i, 'en'); return b.x + ((q === 'ls' ? A + (val(i, 'ls') / 100) * Math.max(0, Z - A) : q === 'st' ? A : Z) / 100) * b.w; };
export function paintInst(): void {
  if (S.low !== 'inst') return; const t = cur(), box = $('#insg'); if (!t) return; const i = t.inst; W = box.clientWidth; H = box.clientHeight; if (W < 80 || H < 40) return;
  const g = fitCanvas($('#inscv'), W, H), col = COLORS[t.color], dot = (x: number, y: number) => { g.fillStyle = C.wt; g.fillRect(x - 4, y - 4, 8, 8); };
  for (const b of boxes(i)) {
    g.save(); g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip(); g.fillStyle = C.bg0; g.fillRect(b.x, b.y, b.w, b.h); const mid = b.y + b.h / 2 + 5, amp = b.h / 2 - 14, name = { wave: '波形', filt: 'フィルター', fenv: 'フィルターの変化', env: '音量の変化', smp: 'サンプル', hit: rowName(i, sel) }[b.k];
    if (b.k === 'wave') {
      const q: Record<string, number> = { a: 1, s: 100, vs: 0, fc: 20000, un: 1 }; for (const x of ['w1', 't1', 'l1', 'pw', 'fm', 'w2', 't2', 'f2', 'l2', 'sb', 'nl']) q[x] = val(i, x); const k = JSON.stringify(q) + Math.round(b.w);
      if (memo.k !== k) { const [z] = renderNote({ k: 'synth', p: q }, { p: 45, v: 100, d: 0.1 }, 48000), n = Math.round(b.w), len = (48000 / 110) * 2; let m = 0.2; for (let j = 0; j < len; j++) m = Math.max(m, Math.abs(z[960 + j])); memo = { k, a: Array.from({ length: n }, (_, j) => { const v = z[960 + Math.floor((j / n) * len)] / m; return [v, v]; }) }; }
      g.fillStyle = C.lane; g.fillRect(b.x, mid, b.w, 1); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); memo.a.forEach(([v], j) => (j ? g.lineTo(b.x + j, mid - v * amp) : g.moveTo(b.x + j, mid - v * amp))); g.stroke();
    } else if (b.k === 'filt') {
      g.fillStyle = C.lane; for (const f of [100, 1000, 10000]) g.fillRect(Math.round(fx(b, f)), b.y, 1, b.h); g.fillRect(b.x, Math.round(fy(b, 0)), b.w, 1); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= b.w; x += 2) { const y = fy(b, filtDb(i, FL * Math.pow(FH / FL, x / b.w))); if (x) g.lineTo(b.x + x, y); else g.moveTo(b.x, y); } g.stroke(); dot(clamp(fx(b, val(i, 'fc')), b.x + 5, b.x + b.w - 5), clamp(fy(b, filtDb(i, val(i, 'fc'))), b.y + 6, b.y + b.h - 6));
    } else if (b.k === 'env' || b.k === 'fenv') {
      const { X, Y } = pts(i, b), s = val(i, EQ[b.k][2]) / 100, off = b.k === 'fenv' && !val(i, 'fe'); g.globalAlpha = off ? 0.35 : 1; g.beginPath(); g.moveTo(X[0], Y(0)); g.lineTo(X[1], Y(1)); for (let k = 1; k <= 20; k++) g.lineTo(X[1] + ((X[2] - X[1]) * k) / 20, Y(adsr(k / 20, 0, 1, s, 1, 9))); g.lineTo(X[3], Y(s)); for (let k = 1; k <= 20; k++) g.lineTo(X[3] + ((X[4] - X[3]) * k) / 20, Y(s * (1 - k / 20) ** 2));
      g.strokeStyle = col; g.lineWidth = 2; g.stroke(); g.lineTo(X[0], Y(0)); g.fillStyle = col; g.globalAlpha *= 0.18; g.fill(); g.globalAlpha = off ? 0.35 : 1; dot(X[1], Y(1)); dot(X[2], Y(s)); dot(X[4], Y(0)); g.globalAlpha = 1;
    } else {
      const s = b.k === 'smp' ? sampleOf(i.smp) : null, pad = padOf(i, sel), k = b.k === 'smp' ? 'S' + i.smp + Math.round(b.w) : JSON.stringify(pad) + sel + Math.round(b.w); if (memo.k !== k) memo = { k, a: peaks(s ? s.ch : renderNote(i, { p: sel, v: 127, d: 0.1 }, 48000), Math.max(1, Math.round(b.w))) };
      const A = s ? mx(i, b, 'st') : b.x, Z = s ? mx(i, b, 'en') : b.x + b.w, m = Math.max(0.3, ...memo.a.map(([l, h]) => Math.max(-l, h))); g.fillStyle = C.lane; g.fillRect(b.x, mid, b.w, 1);
      memo.a.forEach(([l, h], j) => { const x = b.x + j; g.fillStyle = x >= A && x <= Z ? col : C.bd; g.fillRect(x, mid - (h / m) * amp, 1, Math.max(1, ((h - l) / m) * amp)); });
      if (s) for (const q of MK) { if (q === 'ls' && (!val(i, 'lm') || val(i, 'hd'))) continue; const x = clamp(mx(i, b, q), b.x + 1, b.x + b.w - 2); g.fillStyle = C.wt; g.fillRect(x - 1, b.y + 16, 2, b.h); const t2 = { st: '始', ls: 'ル', en: '終' }[q] as string, x0 = q === 'en' ? x - 15 : x; g.fillRect(x0, b.y + 16, 15, 14); g.fillStyle = C.bg0; g.fillText(t2, x0 + 2.5, b.y + 23.5); }
    }
    g.fillStyle = C.mu; g.fillText(name, b.x + 7, b.y + 9); g.restore();
  }
}
function initDrag(): void {
  const cv = $<HTMLCanvasElement>('#inscv'); cv.addEventListener('pointerdown', (e) => {
    const t = cur(); if (!t || e.button || S.dragging) return; const x = e.offsetX, y = e.offsetY, id = t.id, b = boxes(t.inst).find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h), I = (): Inst => (track(id) || t).inst; if (!b) return; if (b.k === 'hit') { hear(); return; } if (b.k === 'wave') return;
    const A = flat(groups(t.inst)), put1 = (q: string, v: number) => setVal(I(), q, v), go = (f: (v: PointerEvent) => void) => drag(e, cv, { move: (v) => { f(v); S.rev++; drawInst(); } }), dbl = isDbl(e);
    if (b.k === 'filt') { if (dbl) { edit(() => { put1('fc', A.fc.d); put1('fr', A.fr.d); }); return; } const f0 = toPos(A.fc, val(t.inst, 'fc')), r0 = val(t.inst, 'fr'); go((v) => { put1('fc', fromPos(A.fc, f0 + (v.offsetX - x) / b.w)); put1('fr', clamp(Math.round(r0 + ((y - v.offsetY) / b.h) * 130), 0, 100)); }); return; }
    if (b.k === 'smp') {
      const L = MK.filter((q) => q !== 'ls' || (val(t.inst, 'lm') && !val(t.inst, 'hd'))).map((q) => [q, Math.abs(mx(t.inst, b, q) - x)] as const).sort((p, q) => p[1] - q[1])[0]; if (L[1] > (e.pointerType === 'touch' ? 26 : 16)) { hear(); return; }
      const r3 = (v: number) => Math.round(clamp(v, 0, 100) * 1000) / 1000; go((v) => { const p = ((v.offsetX - b.x) / b.w) * 100, a = val(I(), 'st'), z = val(I(), 'en'); if (L[0] === 'st') put1('st', r3(Math.min(p, z - 0.1))); else if (L[0] === 'en') put1('en', r3(Math.max(p, a + 0.1))); else put1('ls', r3(((p - a) / Math.max(0.1, z - a)) * 100)); }); return;
    }
    const { X, Y } = pts(t.inst, b), Q = EQ[b.k], s0 = val(t.inst, Q[2]), j = [[1, Y(1)], [2, Y(s0 / 100)], [4, Y(0)]].map(([k, yy]) => [k, Math.hypot(X[k] - x, yy - y)]).sort((p, q) => p[1] - q[1])[0][0], qi = j === 1 ? 0 : j === 2 ? 1 : 3, d = A[Q[qi]], p0 = toPos(d, val(t.inst, Q[qi])), u = (b.w - 20) / 3.5;
    if (dbl) { edit(() => { put1(Q[qi], d.d); if (j === 2) put1(Q[2], A[Q[2]].d); }); return; }
    go((v) => { put1(Q[qi], fromPos(d, p0 + (v.offsetX - x) / u)); if (j === 2) put1(Q[2], clamp(Math.round(s0 + ((y - v.offsetY) / (b.h - 32)) * 100), 0, 100)); });
  });
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLSelectElement, t = cur(); if (!t) return; if (el.dataset.insq) { const q = el.dataset.insq; edit(() => setVal(t.inst, q, +el.value)); }
    else if (el.id === 'insps' && el.value) { const v = el.value; edit(() => { t.inst = v.startsWith('u:') ? (JSON.parse(JSON.stringify(mine().find((x) => x.k === t.inst.k && x.n === v.slice(2)))) as Inst) : t.inst.k === 'synth' ? (synInst(v) as Inst) : kitInst(v); }); hear(); }
  });
}
/** 試しに鳴らす高さ */
export const testKey = (t: Track): number => (t.inst.k === 'kit' ? sel : t.inst.k === 'drums' ? 38 : t.inst.k === 'sampler' ? val(t.inst, 'rt') : roleOf(t) === 'bass' ? 40 : 64);
function hear(): void { const t = cur(); if (t && !PL.playing()) PL.preview(t.id, testKey(t), 100, t.inst.k === 'sampler' ? 1.5 : 0.6); }

/* ---------- サンプルを読む ---------- */
export const isAudio = (f: File): boolean => /^audio\//.test(f.type) || /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|aif|aiff)$/i.test(f.name);
/** 選んでいるサンプラー・ドラムの音に入れる。どちらでもなければ、新しいトラックを作る */
export async function loadSample(f: File, id = cur()?.id): Promise<void> {
  try {
    if (f.size > 300e6) throw new Error('300 MB までのファイルを使えます'); const key = sel;
    const b = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await f.arrayBuffer()).catch(() => { throw new Error('この形式には対応していません'); }), name = f.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'サンプル';
    const s = putSample(uid(), name, b.sampleRate, Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => b.getChannelData(c))), st = Math.floor(onsetOf(s) * 1e5) / 1e3;
    edit(() => {
      let t = id ? track(id) : undefined; if (!t || (t.inst.k !== 'sampler' && t.inst.k !== 'kit')) { t = newTrack('sampler', name, S.song.tracks.length); S.song.tracks.push(t); } S.tr = t.id; S.low = 'inst';
      if (t.inst.k === 'kit') { const o = padOf(t.inst, key); (t.inst.pads ||= {})[key] = { n: name, smp: s.id, p: { st, ...(o?.p.ch ? { ch: o.p.ch } : {}) } }; return; }
      const p = pitchOf(s), rt = p === null ? 60 : clamp(Math.round(p), 0, 127); if (t.name === kindName('sampler')) t.name = name;
      t.inst = { ...t.inst, n: name, smp: s.id, p: { ...t.inst.p, st, en: 100, ls: 0, rt, tu: p === null ? 0 : Math.round((rt - p) * 100), hd: p === null ? 1 : 0 } };
    }); hear(); toast(b.duration > MAX_SEC ? `長いため、初めの ${MAX_SEC} 秒を読み込みました` : `「${name}」を読み込みました`);
  } catch (e) { toast('音を読み込めませんでした：' + errText(e), true); }
}
export function initInst(): void { initDrag(); new ResizeObserver(() => paintInst()).observe($('#insg')); }
Object.assign(ACT, {
  insOpen: () => { S.low = 'inst'; if (S.side) S.side = ''; draw(); }, insHear: hear,
  insPad: (v: string) => { sel = +v; draw(); hear(); },
  insFile: () => { const id = cur()?.id, i = document.createElement('input'); i.type = 'file'; i.accept = 'audio/*,.wav,.mp3,.m4a,.ogg,.flac,.aif,.aiff'; i.onchange = () => { if (i.files?.[0]) void loadSample(i.files[0], id); }; i.click(); },
  insSyn: () => edit(() => { const t = cur(); if (t?.inst.pads) t.inst.pads[sel] = JSON.parse(JSON.stringify(KITS.find((x) => x[1] === t.inst.n)?.[2][sel] || KITS[0][2][sel])) as Pad; }),
  insSave: async () => {
    const t = cur(); if (!t) return; if (Object.values(t.inst.pads || {}).some((p) => p.smp)) { toast('サンプルを使ったドラムマシンは、プリセットに保存できません', true); return; }
    const r = await dialog('プリセットを保存', `<label class="fl"><span>名前</span><input name="n" required maxlength="40" value="${esc(instName(t.inst))}"></label>`, [['', 'キャンセル'], ['ok', '保存']]); if (!r) return; const n = String(r.form.get('n')).trim(); if (!n) return;
    edit(() => { t.inst.n = n; }); store([...mine().filter((x) => x.k !== t.inst.k || x.n !== n), JSON.parse(JSON.stringify(t.inst)) as Inst].sort((a, b) => String(a.n).localeCompare(String(b.n), 'ja'))); draw(); toast(`「${n}」を保存しました`);
  },
  insDel: async () => { const t = cur(); if (!t) return; const n = t.inst.n, r = await dialog('プリセットを削除', `<p>「${esc(n || '')}」を削除します。今のトラックの音は変わりません。</p>`, [['', 'キャンセル'], ['ok', '削除']]); if (!r) return; store(mine().filter((x) => x.k !== t.inst.k || x.n !== n)); draw(); },
});
export { makeInst };
