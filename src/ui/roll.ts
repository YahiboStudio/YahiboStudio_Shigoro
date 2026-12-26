// ピアノロール：鍵盤・目盛り・ノート・強さ。ドラムは音の名前の行だけを出す
import { $, ACT, drag, esc, fitCanvas, ib, isDbl, mix, put, toast, touchPan } from './dom';
import { S, commit, draw, edit, findClip, paint, snapshot, touch } from './state';
import { C } from './look';
import { ic } from './icons';
import { fxHead } from './fxui';
import { TOOLS, isLuck, luckHead, slim } from './luckui';
import * as PL from './player';
import { COLORS, clamp, r5, type Clip, type Note, type Track } from '../core/model';
import { clipEnd, quantize, sortNotes } from '../core/edit';
import { GRIDS, barLen, gridLen, isBlack, noteName, snap, snapDown, unit } from '../core/time';
import { inKey, stepKey, toKey } from '../core/scale';
import { drawNudge, nudgeOn } from './nudge';
import { PADK, isDrum, rowName } from '../core/inst';
import { roleOf } from '../core/luck';
import { insHead } from './instui';
import { down } from './live';

const KW = 64, RUL = 20, VH = 58, DR = PADK;
let W = 0, H = 0, rows: number[] = [], shown = '', box: { x0: number; y0: number; x1: number; y1: number } | null = null, board: Note[] = [], keyOn = -1, vel = 100;
const cur = (): { tr: Track; c: Clip } | null => findClip(S.open);
const X = (b: number): number => KW + (b - S.roll.x) * S.roll.ppb;
const B = (x: number): number => S.roll.x + (x - KW) / S.roll.ppb;
const Y = (p: number): number => RUL + rows.indexOf(p) * S.roll.rh - S.roll.top;
const rowAt = (y: number): number => clamp(Math.floor((y - RUL + S.roll.top) / S.roll.rh), 0, rows.length - 1);
const g0 = (): number => gridLen(S.grid);
/** 曲の拍でそろえる（クリップの始まりがずれていても、小節の線に合う） */
const sn = (b: number, e: { altKey: boolean }, f = snap): number => (S.snap && !e.altKey ? f(b, g0()) : b);
const nx = (c: Clip, n: Note): number => c.at + n.t - c.off;

export function drawRoll(): void {
  const o = cur(), sel = S.notes.size, two = $('#low').clientWidth < 1400;
  // 道具がタブと並ばない幅では、2 段目に出す
  const tools = S.low === 'inst' ? insHead() : S.low !== 'roll' || !o ? '' :
    `<b class="cn">${esc(o.tr.name)}</b><span class="sp"></span>${ib('sel', '選択', 'tool', 'sel', { on: S.tool === 'sel' })}${ib('pen', '鉛筆', 'tool', 'pen', { on: S.tool === 'pen' })}<span class="sp"></span>${ib('magnet', 'グリッドにそろえる', 'snap', '', { on: S.snap })}<select id="grid" title="グリッド" aria-label="グリッド">${GRIDS.map((g) => `<option value="${g[0]}"${g[0] === S.grid ? ' selected' : ''}>${g[1]}</option>`).join('')}</select>${ib('quant', 'クオンタイズ', 'quant')}${isDrum(o.tr.inst) ? '' : ib('scale', 'スケールの音だけを入力', 'inScale', '', { on: S.inScale }) + ib('toscale', 'スケールに合わせる', 'toScale')}${ib('dice', '少し変える', 'nudge', '', { on: nudgeOn() })}<span class="sp"></span>${ib('dup', '複製', 'ntDup', '', { off: !sel })}${ib('trash', '削除', 'ntDel', '', { off: !sel })}<div class="g"></div>${ib('zout', '縮小', 'rzout')}${ib('zin', '拡大', 'rzin')}${ib('fit', '全体を表示', 'rfit')}`;
  put($('#lowbar'), `<div class="tabs" role="tablist">${[['roll', 'ピアノロール'], ['inst', '音源'], ['fx', 'エフェクト'], ['mix', 'ミキサー'], ...TOOLS].map(([v, t, i, job]) => `<button data-a="low" data-v="${v}" data-k="low:${v}" class="${S.low === v ? 'on' : ''}" role="tab" aria-selected="${S.low === v}">${i ? ic(i, 15) : ''}${job ? `<span class="tj">${t}<small>${job}</small></span>` : t}</button>`).join('')}</div>` + (S.low === 'fx' ? fxHead() : isLuck() ? (slim() ? '' : luckHead()) : two ? '' : tools));
  const rb = $('#rbar'); rb.hidden = !two || !tools; put(rb, two ? tools : '');
  $('#roll').hidden = S.low !== 'roll'; $('#mixer').hidden = S.low !== 'mix';
  drawNudge(); if (S.low === 'roll') paintRoll();
}
function fit(o: { tr: Track; c: Clip }): void {
  const r = S.roll; r.ppb = clamp((W - KW - 12) / o.c.len, 4, 400); r.x = o.c.at;
  if (isDrum(o.tr.inst)) { r.rh = clamp(Math.floor((H - RUL - VH) / rows.length), 15, 26); r.top = 0; return; }
  r.rh = 15; const P = o.c.notes.map((n) => n.p), mid = P.length ? (Math.min(...P) + Math.max(...P)) / 2 : roleOf(o.tr) === 'bass' ? 40 : 64;
  r.top = (127 - mid) * r.rh - (H - RUL - VH) / 2;
}
export function paintRoll(): void {
  const w = $('#roll'), cv = $<HTMLCanvasElement>('#rollcv'); if (w.hidden) return;
  W = w.clientWidth; H = w.clientHeight; if (W < 80 || H < 60) return;
  const g = fitCanvas(cv, W, H), o = cur(); if (!o) { moveRollHead(); g.fillStyle = C.mu; g.textAlign = 'center'; g.font = '12px "Noto Sans JP","Noto Sans CJK JP",sans-serif'; g.fillText('クリップが選択されていません', W / 2, H / 2); g.textAlign = 'left'; return; }
  const { tr, c } = o, r = S.roll, dr = isDrum(tr.inst), col = COLORS[tr.color], sig = S.song.sig;
  rows = dr ? [...new Set([...DR, ...c.notes.map((n) => n.p)])].sort((a, b) => b - a) : Array.from({ length: 128 }, (_, i) => 127 - i);
  if (shown !== c.id + dr || !r.ppb) { shown = c.id + dr; fit(o); }
  const bot = H - VH; r.top = clamp(r.top, 0, Math.max(0, rows.length * r.rh - (bot - RUL))); r.x = Math.max(0, r.x);
  g.save(); g.beginPath(); g.rect(0, RUL, W, bot - RUL); g.clip();
  rows.forEach((p, i) => {
    const y = RUL + i * r.rh - r.top; if (y > bot || y + r.rh < RUL) return;
    if (!dr) { g.fillStyle = inKey(p, S.song.key) ? C.lane : C.lane2; g.fillRect(KW, y, W - KW, r.rh); } else { g.fillStyle = i % 2 ? C.lane2 : C.lane; g.fillRect(KW, y, W - KW, r.rh); }
    g.fillStyle = !dr && p % 12 === S.song.key.root ? C.bd : C.gap; g.fillRect(KW, y + r.rh - 1, W - KW, 1);
  });
  g.restore();
  // 拍の線
  const bl = barLen(sig), u = unit(sig); let f = g0(); while (f * r.ppb < 7) f *= 2;
  const lines = (st: number, cl: string) => { g.fillStyle = cl; for (let i = Math.ceil(r.x / st - 1e-6); X(i * st) < W; i++) g.fillRect(Math.round(X(i * st)), RUL, 1, H - RUL); };
  if (f < u) lines(f, mix(C.gap, C.lane, 0.55)); if (u * r.ppb > 6) lines(u, C.gap); lines(bl, C.bd);
  // クリップの外は暗くする
  g.fillStyle = document.documentElement.dataset.theme === 'light' ? 'rgba(70,70,70,.45)' : 'rgba(10,10,10,.55)'; const xa = X(c.at), xb = X(clipEnd(c)); if (xa > KW) g.fillRect(KW, RUL, xa - KW, H); if (xb < W) g.fillRect(Math.max(KW, xb), RUL, W, H);
  g.save(); g.beginPath(); g.rect(KW, RUL, W - KW, H); g.clip();
  for (const n of c.notes) {
    const x = X(nx(c, n)), nw = Math.max(3, n.d * r.ppb), y = Y(n.p), on = S.notes.has(n); if (x + nw < KW || x > W) continue;
    if (y > RUL - r.rh && y < bot) {
      const h = Math.min(r.rh - 1, bot - y); g.fillStyle = on ? C.wt : mix(col, C.lane, 0.42 + (0.58 * n.v) / 127);
      if (dr) g.fillRect(x, y + 1, Math.min(nw, Math.max(6, r.rh * 0.7)), h - 2);
      else { g.fillRect(x, y, nw - 1, h); if (nw > 30 && r.rh >= 12) { g.fillStyle = on ? C.bg0 : '#141414'; g.fillText(noteName(n.p), x + 4, y + r.rh / 2); } }
    }
  }
  g.fillStyle = C.lane2; g.fillRect(KW, bot, W, VH); g.fillStyle = C.ln; g.fillRect(KW, bot, W, 1);
  for (const n of c.notes) { const x = X(nx(c, n)), h = ((VH - 8) * n.v) / 127, on = S.notes.has(n); g.fillStyle = on ? C.wt : col; g.fillRect(x, H - h, 2, h); g.fillRect(x, H - h, 7, 3); }
  if (box) { g.strokeStyle = C.wt; g.strokeRect(Math.min(box.x0, box.x1) + 0.5, Math.min(box.y0, box.y1) + 0.5, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0)); }
  g.restore();
  // 鍵盤・ドラムの名前
  g.save(); g.beginPath(); g.rect(0, RUL, KW, bot - RUL); g.clip();
  rows.forEach((p, i) => {
    const y = RUL + i * r.rh - r.top; if (y > bot || y + r.rh < RUL) return; const on = keyOn === p || (down.has(p) && tr.id === S.tr);
    if (dr) { g.fillStyle = on ? col : C.bg2; g.fillRect(0, y, KW - 1, r.rh - 1); g.fillStyle = on ? '#141414' : C.tx2; g.fillText(rowName(tr.inst, p) || noteName(p), 4, y + r.rh / 2, KW - 8); return; }
    const b = isBlack(p); g.fillStyle = on ? col : b ? C.keyb : C.key; g.fillRect(0, y, KW - 1, r.rh - (b ? 0 : 1)); if (b) { g.fillStyle = C.key; g.fillRect(KW * 0.62, y, KW * 0.38 - 1, r.rh); g.fillStyle = '#a8a8a8'; g.fillRect(KW * 0.62, y + r.rh / 2, KW * 0.38 - 1, 1); }
    if (p % 12 === 0) { g.fillStyle = '#4c4c4c'; g.fillText(noteName(p), KW - 23, y + r.rh / 2); }
  });
  g.restore();
  g.fillStyle = C.bg1; g.fillRect(0, bot, KW, VH); g.fillStyle = C.mu; g.fillText('強さ', 8, bot + 14); const v1 = [...S.notes][0]; if (v1) { g.fillStyle = C.tx; g.fillText(String(v1.v), 8, bot + 32); }
  g.fillStyle = C.bg1; g.fillRect(0, 0, W, RUL); g.fillStyle = C.mu;
  let st = u * r.ppb > 44 ? u : bl; while (st * r.ppb < 44) st *= 2;
  for (let i = Math.ceil(r.x / st - 1e-6); X(i * st) < W; i++) { const b = i * st, q = Math.floor(b / bl + 1e-6), k = Math.round((b - q * bl) / u); g.fillText(st < bl ? `${q + 1}.${k + 1}` : String(q + 1), X(b) + 4, 10); }
  moveRollHead();
}
export function moveRollHead(): void { const x = X(PL.position()), e = $('#rph'); e.style.display = !cur() || x < KW || x > W ? 'none' : ''; e.style.transform = `translateX(${x}px)`; }
export function followRoll(): void { const o = cur(); if (!o || S.low !== 'roll' || S.dragging || !S.roll.ppb) return; const b = PL.position(), x = X(b); if (b >= o.c.at && b < clipEnd(o.c) && (x > W - 6 || x < KW)) { S.roll.x = b; paintRoll(); } }
function rzoom(k: number, x = (W + KW) / 2): void { const b = B(x); S.roll.ppb = clamp(S.roll.ppb * k, 4, 600); S.roll.x = Math.max(0, b - (x - KW) / S.roll.ppb); paintRoll(); }

function hit(c: Clip, x: number, y: number, dr: boolean): { n: Note; edge: boolean } | null {
  const p = rows[rowAt(y)];
  for (let i = c.notes.length - 1; i >= 0; i--) { const n = c.notes[i]; if (n.p !== p) continue; const a = X(nx(c, n)), w = dr ? Math.max(8, S.roll.rh * 0.7) : Math.max(5, n.d * S.roll.ppb); if (x >= a - 1 && x <= a + w) return { n, edge: !dr && x > a + w - Math.min(8, w / 3) }; }
  return null;
}
/** スケールの音だけを入力するとき、近いスケールの音にする */
const fitP = (p: number, dr: boolean): number => (S.inScale && !dr ? toKey(p, S.song.key) : p);
const say = (tr: Track, p: number, v = 100): void => { if (!PL.playing()) PL.preview(tr.id, p, v); };

export function initRoll(): void {
  const cv = $<HTMLCanvasElement>('#rollcv');
  const pan = touchPan(cv, { pan(dx, dy) { S.roll.x = Math.max(0, S.roll.x - dx / S.roll.ppb); S.roll.top -= dy; paintRoll(); }, zoom: rzoom });
  cv.addEventListener('pointermove', (e) => { if (S.dragging) return; const o = cur(); if (!o) return; const y = e.offsetY, h = e.offsetX > KW && y > RUL && y < H - VH ? hit(o.c, e.offsetX, y, isDrum(o.tr.inst)) : null; cv.style.cursor = h ? (h.edge ? 'ew-resize' : 'grab') : y >= H - VH && e.offsetX > KW ? 'ns-resize' : S.tool === 'pen' ? 'crosshair' : 'default'; });
  cv.addEventListener('pointerdown', (e) => {
    if (e.button || S.dragging && e.pointerType !== 'touch') return; S.area = 'roll';
    const o = cur(); if (!o) return; const { tr, c } = o, x = e.offsetX, y = e.offsetY, dr = isDrum(tr.inst), add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (y < RUL) { if (x > KW) { PL.seek(sn(B(x), e)); paint(); } return; }
    if (y >= H - VH) { if (x > KW) velDrag(e, cv, c); return; }
    if (x < KW) { const go = (v: PointerEvent) => { const p = rows[rowAt(v.offsetY)]; if (p !== keyOn) { keyOn = p; PL.preview(tr.id, p); paintRoll(); } }; drag(e, cv, { move: go, now: true, up() { keyOn = -1; } }); return; }
    const h = hit(c, x, y, dr);
    if (pan.down(e, !h && S.tool === 'sel') && !(isDbl(e) && !h)) { S.notes.clear(); draw(); return; }
    const dbl = e.pointerType !== 'touch' && isDbl(e);
    if (h) {
      if (dbl) { edit(() => { c.notes.splice(c.notes.indexOf(h.n), 1); S.notes.delete(h.n); }); return; }
      const was = S.notes.has(h.n); if (add) { if (was) S.notes.delete(h.n); else S.notes.add(h.n); } else if (!was) S.notes = new Set([h.n]);
      draw(); if (!S.notes.has(h.n)) return; say(tr, h.n.p, h.n.v); vel = h.n.v; move(e, cv, tr, c, h.n, h.edge, add, was); return;
    }
    if (S.tool === 'pen' || dbl || e.pointerType === 'touch') {
      const before = snapshot(), b = clamp(sn(B(x), e, snapDown), c.at, clipEnd(c) - 0.05), n: Note = { p: fitP(rows[rowAt(y)], dr), t: r5(b - c.at + c.off), d: r5(Math.min(g0(), clipEnd(c) - b)), v: vel };
      if (B(x) < c.at || B(x) >= clipEnd(c)) return;
      c.notes.push(n); sortNotes(c.notes); S.notes = new Set([n]); commit(before); say(tr, n.p, n.v); if (!dr) move(e, cv, tr, c, n, true, false, true); return;
    }
    const old = add ? new Set(S.notes) : new Set<Note>(); S.notes = old; draw();
    drag(e, cv, { move(v) {
      box = { x0: x, y0: y, x1: v.offsetX, y1: clamp(v.offsetY, RUL, H - VH) }; const [a, b] = [B(Math.min(x, v.offsetX)), B(Math.max(x, v.offsetX))], [p, q] = [rowAt(Math.min(y, box.y1)), rowAt(Math.max(y, box.y1))];
      S.notes = new Set(old); c.notes.forEach((n) => { const i = rows.indexOf(n.p); if (i >= p && i <= q && nx(c, n) < b && nx(c, n) + n.d > a) S.notes.add(n); }); paint();
    }, up() { box = null; } });
  });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault(); const k = e.deltaMode ? 30 : 1;
    if (e.ctrlKey || e.metaKey) { rzoom(Math.exp(-e.deltaY * k * 0.004), Math.max(KW, e.offsetX)); return; }
    if (e.shiftKey) S.roll.x = Math.max(0, S.roll.x + ((e.deltaY || e.deltaX) * k) / S.roll.ppb); else { S.roll.x = Math.max(0, S.roll.x + (e.deltaX * k) / S.roll.ppb); S.roll.top += e.deltaY * k; } paintRoll();
  }, { passive: false });
}
/** 選んだノートの移動・長さ。Ctrl・⌘ を押しながらの移動は複製 */
function move(e: PointerEvent, cv: HTMLCanvasElement, tr: Track, c: Clip, n0: Note, edge: boolean, dupKey: boolean, was: boolean): void {
  const L = [...S.notes].map((n) => ({ n, o: { ...n }, i: rows.indexOf(n.p) })), o0 = { ...n0 }, x0 = e.offsetX, i0 = rowAt(e.offsetY), at = c.at - c.off; let lp = n0.p, dup = false;
  drag(e, cv, { move(v) {
    const dx = (v.offsetX - x0) / S.roll.ppb;
    if (edge) { const z = sn(at + o0.t + o0.d + dx, v), d = z - (at + o0.t + o0.d); for (const { n, o } of L) n.d = r5(Math.max(S.snap && !v.altKey ? Math.min(g0(), o.d) : 0.03, o.d + d)); touch(); return; }
    if (dupKey && !e.shiftKey && !dup) { dup = true; L.forEach(({ o }) => c.notes.push({ ...o })); }
    const lo = Math.min(...L.map((q) => q.o.t)), d = Math.max(-lo, sn(at + o0.t + dx, v) - at - o0.t), di = clamp(rowAt(v.offsetY) - i0, -Math.min(...L.map((q) => q.i)), rows.length - 1 - Math.max(...L.map((q) => q.i)));
    for (const q of L) { q.n.t = r5(q.o.t + d); q.n.p = di ? fitP(rows[q.i + di], isDrum(tr.inst)) : q.o.p; }
    if (n0.p !== lp) { lp = n0.p; say(tr, lp, n0.v); } touch();
  }, up(m) { sortNotes(c.notes); if (!m && was && !dupKey && !edge) S.notes = new Set([n0]); } });
}
/** 強さ：押した所に近いノートを変える。選んだノートがあれば、まとめて同じだけ動かす */
function velDrag(e: PointerEvent, cv: HTMLCanvasElement, c: Clip): void {
  const near = (x: number) => { let m = 10, r: number | null = null; for (const n of c.notes) { const d = Math.abs(X(nx(c, n)) + 2 - x); if (d < m) { m = d; r = n.t; } } return r == null ? [] : c.notes.filter((n) => n.t === r); };
  const first = near(e.offsetX), at = (v: PointerEvent) => clamp(Math.round(((H - v.offsetY) / (VH - 8)) * 127), 1, 127);
  if (first.some((n) => S.notes.has(n))) { const L = [...S.notes].map((n) => ({ n, v: n.v })), b = (first.find((n) => S.notes.has(n)) as Note).v; drag(e, cv, { move(v) { const d = at(v) - b; L.forEach((q) => { q.n.v = clamp(q.v + d, 1, 127); }); touch(); } }); return; }
  drag(e, cv, { now: true, move(v) { near(v.offsetX).forEach((n) => { n.v = at(v); }); touch(); } });
}

/* ---------- ノートの操作（ボタン・キー） ---------- */
const need = (fn: (c: Clip, L: Note[], tr: Track) => void): void => { const o = cur(); if (o && S.notes.size) edit(() => { fn(o.c, [...S.notes], o.tr); sortNotes(o.c.notes); }); };
export const noteOps = {
  del: () => need((c) => { c.notes = c.notes.filter((n) => !S.notes.has(n)); S.notes.clear(); }),
  dup: () => need((c, L) => { const a = Math.min(...L.map((n) => n.t)), z = Math.max(...L.map((n) => n.t + n.d)), w = Math.max(g0(), Math.ceil((z - a) / g0() - 1e-6) * g0()); const N = L.map((n) => ({ ...n, t: r5(n.t + w) })); c.notes.push(...N); S.notes = new Set(N); const e = Math.max(...N.map((n) => n.t + n.d)); if (e > c.off + c.len) growTo(c, e - c.off); }),
  copy: () => { const L = [...S.notes]; if (!L.length) return; const a = Math.min(...L.map((n) => n.t)); board = L.map((n) => ({ ...n, t: r5(n.t - a) })); },
  paste: () => { const o = cur(); if (!o || !board.length) return; const p = PL.position(), b = clamp(S.snap ? snapDown(p, g0()) : p, o.c.at, Math.max(o.c.at, clipEnd(o.c) - g0())); edit(() => { const N = board.map((n) => ({ ...n, t: r5(b - o.c.at + o.c.off + n.t) })); o.c.notes.push(...N); sortNotes(o.c.notes); S.notes = new Set(N); }); },
  all: () => { const o = cur(); if (o) { S.notes = new Set(o.c.notes); draw(); } },
  move: (dt: number, dp: number) => need((_c, L, tr) => {
    const k = Math.max(dt * g0(), -Math.min(...L.map((n) => n.t))); L.forEach((n) => { n.t = r5(n.t + k); });
    if (dp && !L.some((n) => n.p + dp < 0 || n.p + dp > 127)) { if (isDrum(tr.inst)) { const I = L.map((n) => rows.indexOf(n.p) - Math.sign(dp)); if (I.every((i) => i >= 0 && i < rows.length)) L.forEach((n, i) => { n.p = rows[I[i]]; }); } else if (S.inScale) L.forEach((n) => { n.p = Math.abs(dp) === 12 ? n.p + dp : stepKey(n.p, dp, S.song.key); }); else L.forEach((n) => { n.p += dp; }); say(tr, L[0].p, L[0].v); }
  }),
};
/** 後ろのクリップにぶつからない範囲で、クリップを小節の区切りまで伸ばす */
function growTo(c: Clip, len: number): void { const o = findClip(c.id); if (!o) return; const g = barLen(S.song.sig), next = o.tr.clips.filter((k) => k.at >= clipEnd(c) - 1e-6 && k !== c).reduce((m, k) => Math.min(m, k.at), Infinity); c.len = r5(Math.max(c.len, Math.min(next - c.at, Math.ceil(len / g - 1e-6) * g))); }
Object.assign(ACT, {
  low: (v: string) => { S.low = v as typeof S.low; draw(); }, tool: (v: string) => { S.tool = v as 'sel' | 'pen'; draw(); }, snap: () => { S.snap = !S.snap; draw(); },
  inScale: () => { S.inScale = !S.inScale; draw(); },
  toScale: () => { const o = cur(); if (!o || isDrum(o.tr.inst)) return; let k = 0; edit(() => {
    for (const n of S.notes.size ? S.notes : o.c.notes) { const p = toKey(n.p, S.song.key); if (p !== n.p) { n.p = p; k++; } }
    // 同じ位置・同じ高さに重なったノートは 1 つにする
    if (k) { const N = o.c.notes; o.c.notes = N.filter((n, i) => !N.some((m, j) => j < i && m.p === n.p && Math.abs(m.t - n.t) < 0.02)); for (const n of S.notes) if (!o.c.notes.includes(n)) S.notes.delete(n); }
  }); toast(k ? `${k} 個のノートをスケールに合わせました` : 'すべてスケールの音です'); },
  quant: () => { const o = cur(); if (o) edit(() => { quantize(S.notes.size ? [...S.notes] : o.c.notes, g0()); sortNotes(o.c.notes); }); },
  ntDel: noteOps.del, ntDup: noteOps.dup, rzin: () => rzoom(1.4), rzout: () => rzoom(1 / 1.4), rfit: () => { const o = cur(); if (o) { fit(o); paintRoll(); } },
});
