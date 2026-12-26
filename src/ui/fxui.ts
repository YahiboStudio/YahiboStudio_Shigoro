// エフェクトの画面：右の一覧、下のつまみとグラフ、オートメーション
import { $, ACT, bar, dialog, drag, esc, fitCanvas, ib, isDbl, put, toast, type Bar } from './dom';
import { S, draw, edit, track } from './state';
import { ic } from './icons';
import { C } from './look';
import * as PL from './player';
import { COLORS, clamp, newFx, r5, uid, type Fx, type Pt } from '../core/model';
import { FX, FXG, fmt, fromPos, toPos, type Param } from '../core/fxdefs';
import { autoAt, autoVals, known } from '../core/fx';
import { BLOCK, Chain, eqBands, eqResponse } from '../core/fxdsp';
import { isDrum } from '../core/inst';
import { barLen, snap, unit } from '../core/time';

/** 選んでいるトラック（全体なら id は空）のエフェクト */
export function rack(): { id: string; name: string; fx: Fx[] } | null { if (S.tr === '@') return { id: '', name: '全体', fx: S.song.master.fx }; const t = track(); return t ? { id: t.id, name: t.name, fx: t.fx } : null; }
export function curFx(): Fx | null { const L = known(rack()?.fx || []); return L.find((f) => f.id === S.fx) || L[0] || null; }
const anyFx = (id: string): Fx | undefined => [S.song.master, ...S.song.tracks].flatMap((x) => x.fx).find((f) => f.id === id);
const shown = (f: Fx, q: string): boolean => { const d = FX[f.k].p[q]; return !d.if || !f.p[d.if] || !!f.auto?.[d.if]; };
const val = (f: Fx, q: string): number => { const A = f.auto?.[q]; return A ? autoAt(FX[f.k].p[q], A, PL.position()) : f.p[q]; };
/** 値を変える。動きを付けた項目なら、いまの位置に点を打つ */
function setVal(f: Fx, q: string, v: number): void {
  const A = f.auto?.[q]; if (!A) { f.p[q] = v; return; }
  const b = r5(PL.position()), p = A.find((x) => Math.abs(x.t - b) < 0.06); if (p) p.v = v; else { A.push({ t: b, v }); A.sort((x, y) => x.t - y.t); }
}
/** つまみ（dom.ts の bar）。id は fx:エフェクト:項目 */
export function fxBar(id: string, q: string): Bar | null {
  const f = anyFx(id), d = f && Object.hasOwn(FX, f.k) ? FX[f.k].p[q] : null; if (!f || !d) return null; const F = (): Fx => anyFx(id) || f;
  return { name: d.n, pos: () => toPos(d, val(F(), q)), set: (p) => setVal(F(), q, fromPos(d, p)), def: toPos(d, d.d), step: d.int ? 1 / (d.b - d.a) : 0.01, text: () => fmt(d, val(F(), q)) };
}
const dia = (on: boolean): string => `<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 .8L9.200 5 5 9.200.8 5z" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.2"/></svg>`;
const SUM: Record<string, string> = { eq: '', filt: 'f', comp: 'ra', mb: 'ra', lim: 'ce', gate: 'th', trans: 'at', duck: 'am', sat: 'dr', dist: 'dr', crush: 'bt', rev: 'ty', dly: 'sy', wide: 'w', pitch: 'st', glit: 'pr' };
function sum(f: Fx): string { if (f.k === 'eq') return eqBands(f.p).filter((x) => x.on).length + ' 点'; const q = SUM[f.k] ?? 'dp'; return fmt(FX[f.k].p[q], f.p[q]); }

/** 右のパネルの一覧 */
export function fxList(): string {
  const r = rack(); if (!r) return ''; const L = known(r.fx), c = curFx();
  return `<div class="ph"><span>エフェクト</span>${L.length ? `<span class="n">${L.length}</span>` : ''}</div><div class="bd">${L.length ? `<div class="chain" style="margin-top:-8px;border-top:0">${L.map((f) => `<div class="fxr ${c === f && S.low === 'fx' ? 'on' : ''} ${f.on ? '' : 'off'}">${ib('power', f.on ? 'オフにする' : 'オンにする', 'fxOn', f.id, { on: f.on, s: 13, cls: 's pw' })}<button class="fxn" data-a="fxSel" data-v="${f.id}" data-k="fxSel:${f.id}">${ic(FX[f.k].ic, 15)}<span>${FX[f.k].n}</span>${f.auto ? dia(true) : ''}<small>${sum(f)}</small></button></div>`).join('')}</div>` : ''}<div class="rowb add"${L.length ? '' : ' style="margin-top:0"'}><button class="b" data-a="fxAdd" data-k="fxAdd">＋ エフェクトを追加</button></div></div>`;
}
/** 下のパネルの上の段 */
export function fxHead(): string {
  const r = rack(), f = curFx(); if (!r || !f) return ''; const i = known(r.fx).indexOf(f), n = known(r.fx).length, q = f.auto?.[autoQ(f)];
  return `<b class="cn">${FX[f.k].n}</b><span class="n">${esc(r.name)}</span><span class="sp"></span>${ib('power', f.on ? 'オフにする' : 'オンにする', 'fxOn', f.id, { on: f.on, s: 15, cls: 'pw' })}${ib('left', '前へ', 'fxPrev', '', { off: i < 1, s: 16 })}${ib('right', '後ろへ', 'fxNext', '', { off: i > n - 2, s: 16 })}${ib('dup', '複製', 'fxDup', '', { s: 16 })}${ib('trash', '削除', 'fxDel', '', { s: 16 })}<button class="b" data-a="fxInit" data-k="fxInit">初期値に戻す</button><div class="g"></div>${S.fxv === 'auto' && q ? '<button class="b" data-a="autoDel" data-k="autoDel">オートメーションを削除</button><span class="sp"></span>' : ''}<div class="seg">${[['knob', 'つまみ'], ['auto', 'オートメーション']].map(([v, t]) => `<button data-a="fxv" data-v="${v}" data-k="fxv:${v}" class="${S.fxv === v ? 'on' : ''}" aria-pressed="${S.fxv === v}">${t}</button>`).join('')}</div>`;
}
const qs = (f: Fx): string[] => Object.keys(FX[f.k].p);
const autoQ = (f: Fx): string => (FX[f.k].p[S.fxq] && shown(f, S.fxq) ? S.fxq : Object.keys(f.auto || {})[0] || qs(f).find((q) => !FX[f.k].p[q].o && shown(f, q)) || qs(f)[0]);
export function drawFx(): void {
  const el = $('#fxp'), f = curFx(); el.hidden = S.low !== 'fx'; if (el.hidden) return;
  $('#fxemp').hidden = !!f; put($('#fxemp'), rack() ? '<button class="b" data-a="fxAdd">＋ エフェクトを追加</button>' : ''); el.classList.toggle('au', S.fxv === 'auto' && !!f); if (!f) { put($('#fxl'), ''); return; }
  const D = FX[f.k].p, A = (q: string) => !!f.auto?.[q];
  if (S.fxv === 'auto') { const c = autoQ(f); put($('#fxl'), qs(f).filter((q) => shown(f, q)).map((q) => `<button class="aq ${q === c ? 'on' : ''}" data-a="autoQ" data-v="${q}" data-k="aq:${q}" aria-pressed="${q === c}"><span class="kf ${A(q) ? 'on' : ''}">${dia(A(q))}</span>${D[q].n}</button>`).join('')); }
  else {
    const row = (q: string): string => { const d = D[q], k = `<button class="kf ${A(q) ? 'on' : ''}" data-a="auto" data-v="${q}" data-k="kf:${q}" title="${d.n}のオートメーション" aria-label="${d.n}のオートメーション" aria-pressed="${A(q)}">${dia(A(q))}</button>`; return `<div class="row">${k}${d.o ? `<label class="ob"><span>${d.n}</span><select data-fxq="${q}">${d.o.map((o, i) => `<option value="${i}"${i === Math.round(val(f, q)) ? ' selected' : ''}>${o}</option>`).join('')}</select></label>` : bar(`fx:${f.id}:${q}`)}</div>`; };
    const src = f.k === 'duck' ? `<div class="row"><span class="kf"></span><label class="ob"><span>きっかけ</span><select id="fxsrc"><option value="">なし</option>${S.song.tracks.filter((t) => t.id !== S.tr).map((t) => `<option value="${t.id}"${t.id === f.src ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label></div>` : '';
    put($('#fxl'), src + qs(f).filter((q) => shown(f, q)).map(row).join(''));
  }
  paintFx();
}

/* ---------- グラフ ---------- */
let W = 0, H = 0, memo = { k: '', a: [] as number[], b: [] as number[] };
const FL = 20, FH = 20000, fx = (f: number): number => (Math.log(f / FL) / Math.log(FH / FL)) * W, xf = (x: number): number => FL * Math.pow(FH / FL, x / W);
const DBR = 20, gy = (d: number): number => H / 2 - (d / DBR) * (H / 2 - 8);
const live = (f: Fx): Record<string, number> => ({ ...f.p, ...autoVals(f, PL.position()) });
const color = (): string => { const t = track(); return t ? COLORS[t.color] : C.tx; };
function grid(g: CanvasRenderingContext2D, db = true): void {
  g.fillStyle = C.lane; for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) g.fillRect(Math.round(fx(f)), 0, 1, H); if (db) for (const d of [-12, 0, 12]) g.fillRect(0, Math.round(gy(d)), W, 1);
  g.fillStyle = C.mu; for (const [f, t] of [[100, '100'], [1000, '1k'], [10000, '10k']] as const) g.fillText(t, fx(f) + 4, H - 8); if (db) for (const d of [-12, 12]) g.fillText((d > 0 ? '+' : '−') + 12, 4, gy(d) - 7);
}
function spectrum(g: CanvasRenderingContext2D): void {
  const s = PL.spectrum(rack()?.id || ''); if (!s) return; const n = Math.min(96, Math.floor(W / 6)), w = W / n; g.fillStyle = color(); g.globalAlpha = 0.35;
  for (let i = 0; i < n; i++) { const a = Math.max(1, Math.floor((xf(i * w) / s.sr) * s.d.length * 2)), b = Math.max(a + 1, Math.ceil((xf((i + 1) * w) / s.sr) * s.d.length * 2)); let m = -200; for (let j = a; j < b && j < s.d.length; j++) m = Math.max(m, s.d[j]); const h = clamp((m + 90 + (i / n) * 14) / 80, 0, 1) * (H - 20); if (h > 0) g.fillRect(i * w, H - h, w - 1, h); }
  g.globalAlpha = 1;
}
function line(g: CanvasRenderingContext2D, f: (x: number) => number, c = C.wt, w = 2): void { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let x = 0; x <= W; x += 2) { const y = clamp(f(x), -9, H + 9); if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); g.lineWidth = 1; }
const EQH: [string, string, number][] = [['lc', '', 0], ['lsf', 'lsg', 1], ['p1f', 'p1g', 2], ['p2f', 'p2g', 3], ['hsf', 'hsg', 4], ['hc', '', 5]];
const eqPt = (p: Record<string, number>, i: number): [number, number] => { const [q, k] = EQH[i], f = p[q] < 10 ? (i ? FH : FL) : p[q]; return [clamp(fx(f), 9, W - 9), k ? gy(p[k]) : gy(0)]; };
function filtDb(p: Record<string, number>, f: number): number {
  const s = f / p.f, H2 = (k: number): number => { const re = 1 - s * s, im = k * s, d = re * re + im * im, ty = Math.round(p.ty), n = ty === 0 ? 1 : ty === 1 ? s ** 4 : ty === 2 ? im * im : re * re; return 10 * Math.log10(n / d + 1e-9); };
  return H2(2 - (p.q / 100) * 1.92) + (Math.round(p.sl) ? H2(1.6) : 0);
}
/** 実際の計算に試しの音を通して、波形・大きさの変化を出す */
function probe(f: Fx, p: Record<string, number>, bpm: number): { a: number[]; b: number[]; sec: number } {
  const wave = /sat|dist|crush/.test(f.k), SR = wave ? 48000 : 12000, sec = wave ? 1 / 220 : f.k === 'rev' ? Math.min(8, p.dc * 1.1 + 0.2) : f.k === 'trans' ? 0.6 : 240 / bpm, pre = wave ? Math.round((SR / 220) * 20) : 0, n = pre + Math.round(sec * SR), beat = (60 / bpm) * SR;
  const src = (i: number): number => { if (wave) return 0.6 * Math.sin((2 * Math.PI * 220 * (i - pre)) / SR); if (f.k === 'trem') return 0.7; if (f.k === 'trans') return 0.35 * Math.exp(-i / SR / 0.13) * (i & 1 ? 1 : -1); if (f.k === 'glit') { const q = i % (beat / 2); return 0.8 * Math.exp(-q / SR / 0.09) * (i & 1 ? 1 : -1) * (i % beat < beat / 2 ? 1 : 0.5); } return i < SR * 0.02 ? 0.8 * (i & 1 ? 1 : -1) * (f.k === 'rev' ? ((i * 7919) % 13) / 13 : 1) : 0; };
  const L = Float32Array.from({ length: n }, (_, i) => src(i)), R = L.slice(), c = new Chain(SR), T = { b: 0, bpm, on: true }, k = `${f.k}|${bpm}|${JSON.stringify(p)}|${Math.round(W)}`;
  if (memo.k === k) return { a: memo.a, b: memo.b, sec };
  const x0 = L.slice(); c.update([{ id: 'x', k: f.k, on: true, p }]); for (let i = 0; i < n; i += BLOCK) { T.b = (i / SR / 60) * bpm; const m = Math.min(BLOCK, n - i); c.run(L.subarray(i, i + m), R.subarray(i, i + m), m, T); }
  const N = Math.max(1, Math.floor(W / 2)), pick = (z: Float32Array): number[] => Array.from({ length: N }, (_, j) => { const u = pre + ((n - pre) * j) / N, v = pre + ((n - pre) * (j + 1)) / N; if (wave) return z[Math.floor(u)]; let q = 0; for (let i = Math.floor(u); i < Math.max(u + 1, v) && i < n; i++) q = Math.max(q, Math.abs(z[i])); return q; });
  memo = { k, a: pick(x0), b: pick(L) }; return { a: memo.a, b: memo.b, sec };
}
export function paintFx(): void {
  const box = $('#fxg'), f = curFx(); if (S.low !== 'fx' || !f) return; W = box.clientWidth; H = box.clientHeight; if (W < 60 || H < 40) return;
  if (S.fxv === 'auto') { paintAuto(f); return; }
  const g = fitCanvas($('#fxcv'), W, H), p = live(f), k = f.k; $('#fxcv').style.cursor = k === 'eq' || k === 'filt' ? 'grab' : 'default';
  if (k === 'eq' || k === 'filt') {
    grid(g); spectrum(g); const X = Array.from({ length: Math.ceil(W / 2) + 1 }, (_, i) => xf(i * 2)), Y = k === 'eq' ? eqResponse(p, X, PL.rate()) : X.map((x) => filtDb(p, x)); line(g, (x) => gy(Y[Math.round(x / 2)]));
    const H1 = (x: number, y: number, t: string, on: boolean) => { g.fillStyle = on ? C.wt : C.bg4; g.fillRect(x - 8, y - 8, 16, 16); g.strokeStyle = C.wt; g.strokeRect(x - 7.5, y - 7.5, 15, 15); g.fillStyle = on ? C.bg0 : C.tx; g.textAlign = 'center'; g.fillText(t, x, y + 0.5); g.textAlign = 'left'; };
    if (k === 'eq') { const on = eqBands(p); EQH.forEach((_, i) => { const [x, y] = eqPt(p, i); H1(x, y, String(i + 1), on[i].on); }); } else H1(clamp(fx(p.f), 9, W - 9), clamp(gy(filtDb(p, p.f)), 9, H - 9), '', true);
    return;
  }
  if (/^(comp|lim|gate)$/.test(k)) {
    // 入る大きさ（横）と、出る大きさ（縦）
    const s = Math.min(H - 16, W - 90), x0 = Math.max(8, (W - s) / 2), y0 = 8 + s, at = (d: number): number => ((d + 60) / 60) * s; g.fillStyle = C.lane; for (let d = -60; d <= 0; d += 12) { g.fillRect(Math.round(x0 + at(d)), 8, 1, s); g.fillRect(x0, Math.round(y0 - at(d)), s, 1); }
    const out = (d: number): number => { if (k === 'lim') return Math.min(d + p.gn, p.ce); if (k === 'gate') return d >= p.th ? d : d - p.rg; const u = d - p.th; return (2 * u < -p.kn ? d : p.kn > 0 && 2 * Math.abs(u) <= p.kn ? d + ((1 / p.ra - 1) * (u + p.kn / 2) ** 2) / (2 * p.kn) : u > 0 ? p.th + u / p.ra : d) + p.mu; };
    g.save(); g.beginPath(); g.rect(x0, 8, s, s); g.clip(); g.strokeStyle = C.bd; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + s, 8); g.stroke(); g.strokeStyle = C.wt; g.lineWidth = 2; g.beginPath(); for (let d = -60; d <= 0; d += 0.5) { const X = x0 + at(d), Y = y0 - at(out(d)); if (d > -60) g.lineTo(X, Y); else g.moveTo(X, Y); } g.stroke(); g.restore(); g.lineWidth = 1; reduce(g, f, x0 + s + 14, 8, s); return;
  }
  if (/^(sat|dist|crush|trem|trans|dly|rev|glit)$/.test(k)) {
    const { a, b, sec } = probe(f, p, S.song.bpm), wave = /sat|dist|crush/.test(k), mid = wave ? H / 2 : H - 18, amp = wave ? H / 2 - 10 : H - 32, y = (v: number): number => mid - clamp(v, -1.2, 1.2) * amp;
    g.fillStyle = C.lane; g.fillRect(0, Math.round(mid), W, 1); if (!wave) { const st = k === 'rev' || k === 'trans' ? (sec > 3 ? 1 : sec > 1 ? 0.5 : 0.1) : 60 / S.song.bpm; for (let t = 0; t < sec; t += st) { const x = Math.round((t / sec) * W); g.fillStyle = C.lane; g.fillRect(x, 0, 1, H); g.fillStyle = C.mu; g.fillText(k === 'rev' || k === 'trans' ? t.toFixed(1) + ' 秒' : Math.round(t / st) + 1 + '', x + 4, H - 7); } }
    if (wave) { line(g, (x) => y(a[Math.min(a.length - 1, x >> 1)]), C.bd, 1); line(g, (x) => y(b[Math.min(b.length - 1, x >> 1)])); } else { const bars = (z: number[], c: string, al: number) => { g.fillStyle = c; g.globalAlpha = al; z.forEach((v, i) => g.fillRect(i * 2, y(Math.min(1, v)), 2, Math.min(1, v) * amp)); g.globalAlpha = 1; }; bars(b, color(), 0.9); bars(a, C.wt, 0.22); }
    return;
  }
  grid(g, false); spectrum(g);
  if (k === 'mb') { g.fillStyle = C.wt; for (const q of ['f1', 'f2']) g.fillRect(Math.round(fx(p[q])), 0, 1, H); const F = [FL, p.f1, p.f2, FH]; g.fillStyle = C.tx; ['低域', '中域', '高域'].forEach((t, i) => g.fillText(t, fx(F[i]) + 6, 12)); }
  if (k === 'mb' || k === 'duck') reduce(g, f, W - 60, 8, H - 26);
}
/** 圧縮している量のメーター */
function reduce(g: CanvasRenderingContext2D, f: Fx, x: number, y: number, h: number): void { const r = Math.min(0, PL.reduction(f.id)); g.fillStyle = C.gap; g.fillRect(x, y, 8, h); g.fillStyle = '#e59a2f'; g.fillRect(x, y, 8, clamp(-r / 30, 0, 1) * h); g.fillStyle = C.tx2; g.fillText((r < -0.05 ? '−' : '') + Math.abs(r).toFixed(1), x + 13, y + 6); g.fillText('dB', x + 13, y + 19); }

/* ---------- オートメーション（上のタイムラインと同じ横の位置） ---------- */
const X = (b: number): number => (b - S.view.x) * S.view.ppb, B = (x: number): number => S.view.x + x / S.view.ppb, PY = (d: Param, v: number): number => 14 + (1 - toPos(d, v)) * (H - 28);
function paintAuto(f: Fx): void {
  const g = fitCanvas($('#fxcv'), W, H), q = autoQ(f), d = FX[f.k].p[q], A = f.auto?.[q], bl = barLen(S.song.sig), u = unit(S.song.sig), c = color(); $('#fxcv').style.cursor = 'crosshair';
  g.fillStyle = C.lane; g.fillRect(0, 0, W, H); let bs = bl; while (bs * S.view.ppb < 10) bs *= 2;
  for (const [st, k] of [[u, C.lane2], [bs, C.ln]] as const) if (st * S.view.ppb >= 9) { g.fillStyle = k; for (let i = Math.ceil(S.view.x / st - 1e-6); X(i * st) < W; i++) g.fillRect(Math.round(X(i * st)), 0, 1, H); }
  const y = (b: number): number => PY(d, A ? autoAt(d, A, b) : f.p[q]); g.fillStyle = c; g.globalAlpha = A ? 0.2 : 0.08;
  g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 2) g.lineTo(x, y(B(x))); g.lineTo(W, H); g.fill(); g.globalAlpha = 1; line(g, (x) => y(B(x)), A ? c : C.bd);
  for (const p of A || []) { const x = X(p.t); if (x < -9 || x > W + 9) continue; g.save(); g.translate(x, PY(d, p.v)); g.rotate(Math.PI / 4); g.fillStyle = p === pick ? C.wt : c; g.fillRect(-5, -5, 10, 10); g.strokeStyle = C.wt; g.strokeRect(-5, -5, 10, 10); g.restore(); if (p === pick) { g.fillStyle = C.tx; g.fillText(fmt(d, p.v), clamp(x + 11, 4, W - 60), clamp(PY(d, p.v) - 10, 10, H - 8)); } }
  g.fillStyle = C.mu; g.fillText(d.n, 8, 11); moveFx(true);
}
let pick: Pt | null = null, seen = 0;
/** 再生中：位置の線・周波数・メーターを動かす */
export function moveFx(only = false): void {
  if (S.low !== 'fx') return; const f = curFx(); if (!f) return;
  if (S.fxv === 'auto') { const x = X(PL.position()), e = $('#fph'); e.style.display = x < -1 || x > W ? 'none' : ''; e.style.transform = `translateX(${x}px)`; return; }
  if (only || performance.now() - seen < 32) return; seen = performance.now(); if (/^(eq|filt|comp|lim|gate|mb|duck|cho|flan|phas|wide|pitch)$/.test(f.k) || (f.auto && PL.playing())) paintFx();
}
/** 動きを付けた項目の、数字とつまみを今の位置に合わせる */
export const animated = (): string[] => { const f = S.low === 'fx' && S.fxv === 'knob' ? curFx() : null; return f?.auto ? Object.keys(f.auto).map((q) => `fx:${f.id}:${q}`) : []; };
export function delPoint(): boolean { const f = curFx(); if (S.low !== 'fx' || S.fxv !== 'auto' || !f || !pick) return false; const q = autoQ(f), i = (f.auto?.[q] || []).indexOf(pick); if (i < 0) return false; edit(() => rmPoint(f, q, i)); return true; }
function rmPoint(f: Fx, q: string, i: number): void { const A = f.auto?.[q]; if (!A || !f.auto) return; if (A.length === 1) { f.p[q] = A[0].v; delete f.auto[q]; if (!Object.keys(f.auto).length) delete f.auto; } else A.splice(i, 1); pick = null; }

export function initFx(): void {
  const cv = $<HTMLCanvasElement>('#fxcv');
  cv.addEventListener('pointerdown', (e) => {
    const f = curFx(); if (!f || e.button || S.dragging) return; S.area = 'fx'; const x = e.offsetX, y = e.offsetY, dbl = isDbl(e), near = e.pointerType === 'touch' ? 22 : 11;
    if (S.fxv === 'auto') {
      const q = autoQ(f), d = FX[f.k].p[q]; let A = f.auto?.[q]; const at = (v: PointerEvent): Pt => ({ t: r5(Math.max(0, S.snap && !v.altKey ? snap(B(v.offsetX), Math.min(unit(S.song.sig) / 4, 1)) : B(v.offsetX))), v: fromPos(d, 1 - (v.offsetY - 14) / (H - 28)) });
      const h = (A || []).filter((p) => Math.hypot(X(p.t) - x, PY(d, p.v) - y) < near).pop();
      if (h && dbl) { edit(() => rmPoint(f, q, (f.auto?.[q] || []).indexOf(h))); return; }
      drag(e, cv, { now: !h, move(v) {
        const n = at(v); if (!A) A = (f.auto ||= {})[q] = [];
        if (!h && (!pick || !A.includes(pick) || v === e)) { A.push((pick = { ...n })); } else { pick = h || pick; if (pick) Object.assign(pick, n); }
        A.sort((a, b) => a.t - b.t); S.rev++; paintFx();
      } }); pick = h || pick; paintFx(); return;
    }
    if (f.k !== 'eq' && f.k !== 'filt') return; const D = FX[f.k].p, p = live(f);
    const i = f.k === 'filt' ? 0 : EQH.map((_, j) => [j, Math.hypot(eqPt(p, j)[0] - x, eqPt(p, j)[1] - y)]).sort((a, b) => a[1] - b[1])[0][0], [fq, gq] = f.k === 'filt' ? ['f', 'q'] : EQH[i];
    if (f.k === 'eq' && Math.hypot(eqPt(p, i)[0] - x, eqPt(p, i)[1] - y) > near + 6) return;
    if (dbl) { edit(() => { if (f.k === 'eq') { if (gq) setVal(f, gq, 0); else setVal(f, fq, 0); } else { setVal(f, 'f', D.f.d); setVal(f, 'q', D.q.d); } }); return; }
    const q0 = p.q;
    drag(e, cv, { move(v) { const hz = clamp(xf(v.offsetX), Math.max(10, D[fq].a), D[fq].b); setVal(f, fq, fromPos(D[fq], toPos(D[fq], hz))); if (f.k === 'filt') setVal(f, 'q', clamp(q0 + (y - v.offsetY) / 1.5, 0, 100)); else if (gq) setVal(f, gq, clamp(Math.round((((H / 2 - v.offsetY) / (H / 2 - 8)) * DBR) * 10) / 10, -18, 18)); S.rev++; PL.syncGains(); drawFx(); } });
  });
  cv.addEventListener('wheel', (e) => { const f = curFx(); if (!f || S.fxv !== 'knob' || f.k !== 'eq') return; const p = live(f), i = [2, 3].find((j) => Math.hypot(eqPt(p, j)[0] - e.offsetX, eqPt(p, j)[1] - e.offsetY) < 30); if (i == null) return; e.preventDefault(); const q = i === 2 ? 'p1q' : 'p2q', d = FX.eq.p[q]; edit(() => setVal(f, q, fromPos(d, toPos(d, p[q]) - Math.sign(e.deltaY) * 0.03))); }, { passive: false });
  document.addEventListener('change', (e) => { const el = e.target as HTMLSelectElement, f = curFx(); if (!f) return; if (el.dataset.fxq) { const q = el.dataset.fxq; edit(() => setVal(f, q, +el.value)); } else if (el.id === 'fxsrc') edit(() => { if (el.value) f.src = el.value; else delete f.src; }); });
}
const load = (): void => { PL.loadFx().catch((e: Error) => toast('エフェクトを使えません：' + e.message, true)); };
const shift = (d: number) => () => edit(() => { const L = rack()?.fx, f = curFx(); if (!L || !f) return; const K = known(L), o = K[K.indexOf(f) + d]; if (!o) return; const i = L.indexOf(f), j = L.indexOf(o); L[i] = o; L[j] = f; });
Object.assign(ACT, {
  fxOpen: (v: string) => { S.tr = v; S.low = 'fx'; draw(); },
  fxSel: (v: string) => { S.fx = v; S.low = 'fx'; pick = null; if (S.side) S.side = ''; draw(); },
  fxOn: (v: string) => edit(() => { const f = anyFx(v); if (f) f.on = !f.on; }),
  fxAdd: async () => {
    const r = rack(); if (!r) return; const x = await dialog('エフェクトを追加', `<div class="fxgrid">${FXG.map((g) => `<h4>${g}</h4><div class="tiles">${Object.entries(FX).filter(([, d]) => d.g === g).map(([k, d]) => `<button class="tile" value="${k}">${ic(d.ic, 16)}<span>${d.n}</span></button>`).join('')}</div>`).join('')}</div>`, [['', 'キャンセル']], 'wd');
    if (!x || !Object.hasOwn(FX, x.v)) return; const f = newFx(x.v); load();
    // ダッキングのきっかけは、ドラムのトラックを初めに選ぶ
    if (f.k === 'duck') { const d = S.song.tracks.find((t) => isDrum(t.inst) && t.id !== r.id); if (d) f.src = d.id; }
    edit(() => { rack()?.fx.push(f); S.fx = f.id; S.low = 'fx'; S.fxv = 'knob'; if (S.side) S.side = ''; });
  },
  fxDup: () => edit(() => { const L = rack()?.fx, f = curFx(); if (!L || !f) return; const n = JSON.parse(JSON.stringify(f)) as Fx; n.id = uid(); L.splice(L.indexOf(f) + 1, 0, n); S.fx = n.id; }),
  fxDel: () => edit(() => { const L = rack()?.fx, f = curFx(); if (!L || !f) return; const K = known(L), i = K.indexOf(f); L.splice(L.indexOf(f), 1); S.fx = (K[i + 1] || K[i - 1])?.id || ''; }),
  fxInit: () => edit(() => { const f = curFx(); if (f) { f.p = { ...f.p, ...newFx(f.k).p }; delete f.auto; } }),
  fxPrev: shift(-1), fxNext: shift(1),
  fxv: (v: string) => { S.fxv = v as 'knob' | 'auto'; pick = null; draw(); }, autoQ: (v: string) => { S.fxq = v; pick = null; draw(); },
  auto: (q: string) => { const f = curFx(); if (!f) return; S.fxq = q; S.fxv = 'auto'; if (f.auto?.[q]) { draw(); return; } edit(() => { (f.auto ||= {})[q] = [{ t: r5(S.snap ? snap(PL.position(), unit(S.song.sig)) : PL.position()), v: f.p[q] }]; }); },
  autoDel: () => edit(() => { const f = curFx(); if (!f?.auto) return; const q = autoQ(f); if (!f.auto[q]) return; f.p[q] = val(f, q); delete f.auto[q]; if (!Object.keys(f.auto).length) delete f.auto; }),
});
export const newIds = (L: Fx[]): void => L.forEach((f) => { f.id = uid(); });
