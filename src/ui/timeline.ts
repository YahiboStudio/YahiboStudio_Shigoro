// 小節のタイムライン：区間・目盛り・トラックの行・クリップ
import { $, ACT, bar, dialog, drag, esc, fitCanvas, isDbl, mix, put, toast, touchPan } from './dom';
import { S, draw, edit, findClip, paint, selClips, touch, track } from './state';
import { ic } from './icons';
import { C } from './look';
import { known } from '../core/fx';
import { instIcon } from './insts';
import * as PL from './player';
import { COLORS, clamp, newTrack, r5, uid, type Clip, type Track } from '../core/model';
import { carve, clipAt, clipEnd, copyClip, roomAt, songEnd, splitClip, trimLeft } from '../core/edit';
import { barLen, snap, snapDown, unit } from '../core/time';
import { isDrum } from '../core/synth';
import { trackGain } from '../core/mixdown';

export const RH = 54;
const RUL = 24, MIN = 0.6, MAX = 200;
let W = 100, box: { x0: number; y0: number; x1: number; y1: number } | null = null, clipBoard: { dt: number; tr: string; c: Clip }[] = [];
const X = (b: number): number => (b - S.view.x) * S.view.ppb;
const B = (x: number): number => S.view.x + x / S.view.ppb;
/** クリップをそろえる間隔：細かく見ているときは拍、広く見ているときは小節 */
const grid = (): number => { const u = unit(S.song.sig); return u * S.view.ppb >= 14 ? u : barLen(S.song.sig); };
const sn = (b: number, e: { altKey: boolean }): number => (S.snap && !e.altKey ? snap(b, grid()) : b);

/* ---------- 組み立て ---------- */
export function drawTimeline(): void {
  const g = barLen(S.song.sig), ms = (t: string, name: string, act: string, id: string, on: boolean, cls = '') => `<button class="mb ${cls} ${on ? 'on' : ''}" data-a="${act}" data-v="${id}" data-k="${act}:${id}" title="${name}" aria-label="${name}" aria-pressed="${on}">${t}</button>`;
  put($('#heads'), S.song.tracks.map((t) => {
    const on = t.id === S.tr, dim = !trackGain(S.song, t)[0] && !trackGain(S.song, t)[1] && (t.mute || S.song.tracks.some((x) => x.solo));
    return `<div class="hd ${on ? 'on' : ''} ${dim ? 'dim' : ''}" data-tr="${t.id}" style="--c:${COLORS[t.color]}"><div><button class="hn" data-a="selTr" data-v="${t.id}" data-k="selTr:${t.id}" aria-pressed="${on}" title="${esc(t.name)}">${ic(instIcon(t.inst.k), 15)}<span>${esc(t.name)}</span></button>${known(t.fx).length ? `<span class="hfx" title="エフェクト">FX ${known(t.fx).length}</span>` : ''}${ms('M', 'ミュート', 'mute', t.id, t.mute)}${ms('S', 'ソロ', 'solo', t.id, t.solo, 'so')}</div>${bar('vol:' + t.id, 'mini')}</div>`;
  }).join('') + `<div class="hd mst ${S.tr === '@' ? 'on' : ''}" style="--c:${C.tx}"><div><button class="hn" data-a="selTr" data-v="@" data-k="selTr:@" aria-pressed="${S.tr === '@'}">${ic('mix', 15)}<span>全体</span></button>${known(S.song.master.fx).length ? `<span class="hfx" title="エフェクト">FX ${known(S.song.master.fx).length}</span>` : ''}</div></div><div class="addtr"><button class="b" data-a="addTr" data-k="addTr">＋ トラックを追加</button></div>`);
  put($('#secs'), S.song.sections.map((s) => `<button class="sec" data-sec="${s.id}" data-a="sec" data-v="${s.id}" data-k="sec:${s.id}"><b>${esc(s.name)}</b><small>${fmtBar(s.at / g + 1)}–${fmtBar((s.at + s.len) / g)} 小節</small></button>`).join(''));
  paintTimeline();
}
const fmtBar = (x: number): string => String(Math.round(x * 100) / 100);

/* ---------- 描く ---------- */
export function paintTimeline(): void {
  const cv = $<HTMLCanvasElement>('#lanes'), wrap = $('#lanebox'); W = wrap.clientWidth; if (W < 10) return;
  S.view.ppb = clamp(S.view.ppb, MIN, MAX); S.view.x = clamp(S.view.x, 0, Math.max(0, extent() - W / S.view.ppb));
  const n = S.song.tracks.length, H = Math.max(n * RH, 1), g = fitCanvas(cv, W, H), bl = barLen(S.song.sig), u = unit(S.song.sig), p = S.view.ppb;
  // 小節・拍の線
  let bs = bl; while (bs * p < 10) bs *= 2;
  const lines = (st: number, c: string) => { g.fillStyle = c; for (let i = Math.ceil(S.view.x / st - 1e-6); X(i * st) < W; i++) g.fillRect(Math.round(X(i * st)), 0, 1, H); };
  S.song.tracks.forEach((t, i) => { g.fillStyle = t.id === S.tr ? C.bg1 : C.lane; g.fillRect(0, i * RH, W, RH); });
  if (u * p >= 9) lines(u, C.lane2); lines(bs, C.gap);
  S.song.sections.forEach((s) => { g.fillStyle = C.bd; g.fillRect(Math.round(X(s.at)), 0, 1, H); });
  S.song.tracks.forEach((t, i) => {
    const y = i * RH, c = COLORS[t.color], g0 = trackGain(S.song, t), mute = !g0[0] && !g0[1];
    g.globalAlpha = mute ? 0.4 : 1;
    for (const k of t.clips) paintClip(g, t, k, y, c);
    g.globalAlpha = 1; g.fillStyle = C.ln; g.fillRect(0, y + RH - 1, W, 1);
  });
  if (box) { g.strokeStyle = C.wt; g.strokeRect(Math.min(box.x0, box.x1) + 0.5, Math.min(box.y0, box.y1) + 0.5, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0)); }
  paintRuler(bs); layoutSecs(); movePlayhead(); onView();
  const e = extent(), th = $('#hthumb'); th.style.left = (S.view.x / e) * 100 + '%'; th.style.width = Math.min(100, (W / p / e) * 100) + '%';
}
const extent = (): number => Math.max(songEnd(S.song) + barLen(S.song.sig) * 16, S.song.loop.b, ...S.song.sections.map((s) => s.at + s.len), S.view.x + W / S.view.ppb, 64);
function paintClip(g: CanvasRenderingContext2D, t: Track, k: Clip, y: number, c: string): void {
  const x = X(k.at), w = k.len * S.view.ppb; if (x + w < 0 || x > W) return;
  const on = S.clips.has(k.id), op = S.open === k.id, h = RH - 5, y0 = y + 2, NH = 13;
  g.save(); g.beginPath(); g.rect(x + 1, y0, Math.max(1, w - 2), h); g.clip();
  g.fillStyle = mix(c, C.lane, on ? 0.5 : op ? 0.4 : 0.28); g.fillRect(x, y0, w, h);
  // 名前の帯
  g.fillStyle = on || op ? '#ffffff' : C.strip; g.fillRect(x, y0, w, NH); g.fillStyle = '#141414'; if (w > 24) g.fillText(t.name, Math.max(x, 0) + 6, y0 + NH / 2 + 0.5);
  g.fillStyle = mix(c, C.wt, 0.8);
  const vis = k.notes.filter((n) => n.t < k.off + k.len && n.t + n.d > k.off), dr = isDrum(t.inst);
  if (vis.length) {
    let lo = 127, hi = 0; for (const n of vis) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); }
    if (dr) { const R = [...new Set(vis.map((n) => n.p))].sort((a, b) => a - b), st = Math.min(9, (h - NH - 11) / Math.max(1, R.length - 1)); for (const n of vis) { const nx = X(k.at + n.t - k.off); g.fillRect(nx + 1, y0 + h - 8 - R.indexOf(n.p) * st, 4, 4); } }
    else { const sp = Math.max(12, hi - lo), nh = clamp((h - NH - 8) / sp, 2, 4); for (const n of vis) g.fillRect(X(k.at + n.t - k.off) + 1, y0 + NH + 3 + ((hi + (sp - hi + lo) / 2 - n.p) / sp) * (h - NH - 6 - nh), Math.max(1.5, n.d * S.view.ppb - 1), nh); }
  }
  if (on) { g.strokeStyle = C.wt; g.lineWidth = 2; g.strokeRect(x + 2, y0 + 1, w - 4, h - 2); }
  g.restore();
}
function paintRuler(bs: number): void {
  const g = fitCanvas($('#ruler'), W, RUL), l = S.song.loop, bl = barLen(S.song.sig);
  if (l.b > l.a) { g.fillStyle = l.on ? C.wt : C.bd; g.fillRect(X(l.a), RUL - 5, (l.b - l.a) * S.view.ppb, 4); }
  let st = bs; while (st * S.view.ppb < 34) st *= 2;
  for (let i = Math.floor(S.view.x / st); X(i * st) < W; i++) { g.fillStyle = C.mu; g.fillText(String(Math.round((i * st) / bl) + 1), X(i * st) + 4, 9); g.fillStyle = C.bd; g.fillRect(Math.round(X(i * st)), 0, 1, RUL); }
}
function layoutSecs(): void { S.song.sections.forEach((s) => { const e = document.querySelector<HTMLElement>(`[data-sec="${s.id}"]`); if (e) { e.style.left = X(s.at) + 1 + 'px'; e.style.width = Math.max(2, s.len * S.view.ppb - 2) + 'px'; } }); }
let onView = (): void => {};
/** 横の位置・拡大が変わったとき */
export const setOnView = (f: () => void): void => { onView = f; };
/** 再生の位置の線と、いまの区間 */
export function movePlayhead(): void {
  const b = PL.position(), x = X(b), e = $('#ph'); e.style.display = x < -1 || x > W ? 'none' : ''; e.style.transform = `translateX(${x}px)`;
  for (const s of S.song.sections) document.querySelector(`[data-sec="${s.id}"]`)?.classList.toggle('on', b >= s.at - 1e-6 && b < s.at + s.len - 1e-6);
}
/** 再生中：位置の線が端に来たら、次の画面へ送る */
export function follow(): void { const x = X(PL.position()); if (!S.dragging && (x > W - 8 || x < 0)) { S.view.x = Math.max(0, PL.position() - 24 / S.view.ppb); paintTimeline(); } }
export function zoom(k: number, x = W / 2): void { const b = B(x); S.view.ppb = clamp(S.view.ppb * k, MIN, MAX); S.view.x = Math.max(0, b - x / S.view.ppb); paintTimeline(); }

/* ---------- 操作 ---------- */
export function openClip(id: string): void { S.open = id; S.low = 'roll'; S.notes.clear(); S.roll.ppb = 0; }
function pickClip(t: Track, c: Clip, add: boolean): void {
  if (add) { if (S.clips.has(c.id)) S.clips.delete(c.id); else S.clips.add(c.id); } else if (!S.clips.has(c.id)) S.clips = new Set([c.id]);
  S.tr = t.id; if (S.open !== c.id) openClip(c.id);
}
function newClip(t: Track, b: number): void {
  const at = snapDown(b, barLen(S.song.sig)); let a = at; if (clipAt(t, a)) a = snapDown(b, unit(S.song.sig));
  if (clipAt(t, a)) return;
  const c: Clip = { id: uid(), at: r5(a), len: r5(roomAt(t, a, barLen(S.song.sig) * 4)), off: 0, notes: [] };
  edit(() => { t.clips.push(c); carve(t, [c]); S.clips = new Set([c.id]); S.tr = t.id; openClip(c.id); });
}
const EDGE = 7;
function hit(x: number, y: number): { t: Track | undefined; c: Clip | null; edge: '' | 'l' | 'r' } {
  const t = S.song.tracks[Math.floor(y / RH)]; if (!t) return { t, c: null, edge: '' };
  const c = clipAt(t, B(x)); if (!c) return { t, c, edge: '' };
  const w = c.len * S.view.ppb, m = Math.min(EDGE, w / 4); return { t, c, edge: x - X(c.at) < m ? 'l' : X(clipEnd(c)) - x < m ? 'r' : '' };
}
export function initTimeline(): void {
  const cv = $<HTMLCanvasElement>('#lanes'), ru = $<HTMLCanvasElement>('#ruler'), body = $('#tlbody');
  const pan = touchPan(cv, { pan(dx, dy) { S.view.x = Math.max(0, S.view.x - dx / S.view.ppb); body.scrollTop -= dy; paintTimeline(); }, zoom });
  cv.addEventListener('pointermove', (e) => { if (S.dragging) return; const h = hit(e.offsetX, e.offsetY); cv.style.cursor = h.edge ? 'ew-resize' : h.c ? 'grab' : 'default'; });
  cv.addEventListener('pointerdown', (e) => {
    if (e.button || S.dragging && e.pointerType !== 'touch') return; S.area = 'tl';
    const h = hit(e.offsetX, e.offsetY), add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (pan.down(e, !h.c)) { if (!h.c && h.t && isDbl(e)) newClip(h.t, B(e.offsetX)); else if (!h.c && h.t) { S.tr = h.t.id; S.clips.clear(); draw(); } return; }
    const dbl = isDbl(e);
    if (!h.t || !h.c) {
      if (dbl && h.t) { newClip(h.t, B(e.offsetX)); return; }
      const old = add ? new Set(S.clips) : new Set<string>(); S.clips = old; if (h.t) S.tr = h.t.id;
      const x0 = e.offsetX, y0 = e.offsetY; draw();
      drag(e, cv, { move(v) {
        box = { x0, y0, x1: v.offsetX, y1: v.offsetY }; const [a, b] = [B(Math.min(x0, v.offsetX)), B(Math.max(x0, v.offsetX))], [p, q] = [Math.min(y0, v.offsetY) / RH, Math.max(y0, v.offsetY) / RH];
        S.clips = new Set(old); S.song.tracks.forEach((t, i) => { if (i + 1 > p && i < q) t.clips.forEach((c) => { if (c.at < b && clipEnd(c) > a) S.clips.add(c.id); }); }); paint();
      }, up() { box = null; } });
      return;
    }
    const t = h.t, c = h.c, was = S.clips.has(c.id); pickClip(t, c, add); draw(); if (!S.clips.has(c.id)) return;
    if (dbl) { S.low = 'roll'; draw(); return; }
    const x0 = e.offsetX;
    if (h.edge) {
      const L = selClips().map((x) => ({ ...x, o: copyClip(x.c) })), g = Math.min(grid(), unit(S.song.sig));
      drag(e, cv, { move(v) {
        const d = (v.offsetX - x0) / S.view.ppb;
        for (const { c: k, o } of L) {
          if (h.edge === 'r') { const z = S.snap && !v.altKey ? snap(clipEnd(o) + d, g) : clipEnd(o) + d; k.len = r5(Math.max(0.25, z - o.at)); }
          else { const a = clamp(S.snap && !v.altKey ? snap(o.at + d, g) : o.at + d, 0, clipEnd(o) - 0.25); Object.assign(k, { at: o.at, len: o.len, off: o.off, notes: o.notes.map((n) => ({ ...n })) }); trimLeft(k, a); }
        }
        touch();
      }, up(m) { if (m) settle(); } });
      return;
    }
    // 移動（Ctrl・⌘ を押しながらなら複製）
    const at0 = c.at, L = selClips().map((x) => ({ ...x, at: x.c.at, i: S.song.tracks.indexOf(x.tr) })), dupKey = add, i0 = S.song.tracks.indexOf(t); let dup = false;
    drag(e, cv, { move(v) {
      if (dupKey && !dup && !e.shiftKey) { dup = true; S.clips.add(c.id); L.forEach((x) => x.tr.clips.push(copyClip(x.c))); }
      const lo = Math.min(...L.map((x) => x.at)), d = Math.max(-lo, sn(at0 + (v.offsetX - x0) / S.view.ppb, v) - at0), n = S.song.tracks.length;
      const di = clamp(clamp(Math.floor(v.offsetY / RH), 0, n - 1) - i0, -Math.min(...L.map((x) => x.i)), n - 1 - Math.max(...L.map((x) => x.i)));
      for (const x of L) {
        x.c.at = r5(x.at + d); const to = S.song.tracks[x.i + di];
        if (to !== x.tr) { x.tr.clips.splice(x.tr.clips.indexOf(x.c), 1); to.clips.push(x.c); x.tr = to; }
      }
      S.tr = S.song.tracks[i0 + di].id; touch();
    }, up(m) { if (m) settle(); else if (!add && was) { S.clips = new Set([c.id]); } } });
  });
  cv.addEventListener('wheel', wheel, { passive: false }); ru.addEventListener('wheel', wheel, { passive: false }); $('#secs').addEventListener('wheel', wheel, { passive: false });
  // 目盛り：押すと移動、ドラッグでループの範囲
  ru.addEventListener('pointerdown', (e) => {
    if (e.button) return; const b0 = Math.max(0, S.snap && !e.altKey ? snapDown(B(e.offsetX), grid()) : B(e.offsetX));
    drag(e, ru, { move(v) { const b = Math.max(0, sn(B(v.offsetX), v)); const a = Math.min(b0, b), z = Math.max(b0, b); if (z - a > 0.2) { S.song.loop = { ...S.song.loop, on: true, a: r5(a), b: r5(z) }; touch(); } }, up(m) { if (!m) { PL.seek(S.snap && !e.altKey ? snap(B(e.offsetX), Math.min(grid(), unit(S.song.sig))) : B(e.offsetX)); movePlayhead(); } } });
  });
  // 下の横スクロールのつまみ
  const th = $('#hthumb'), hb = $('#hbar');
  hb.addEventListener('pointerdown', (e) => {
    const r = hb.getBoundingClientRect(), ex = extent(); let x = e.clientX;
    if (e.target !== th) { S.view.x = Math.max(0, ((e.clientX - r.left) / r.width) * ex - W / S.view.ppb / 2); paintTimeline(); }
    drag(e, hb, { move(v) { S.view.x = Math.max(0, S.view.x + ((v.clientX - x) / r.width) * ex); x = v.clientX; paintTimeline(); } });
  });
}
/** 動かしたあと：重なりを切る。両方が選んだものなら、右のものを優先 */
function settle(): void {
  for (const t of S.song.tracks) {
    const L = t.clips.filter((c) => S.clips.has(c.id)).sort((a, b) => a.at - b.at); if (!L.length) continue;
    carve(t, L); for (let i = 0; i < L.length - 1; i++) if (clipEnd(L[i]) > L[i + 1].at) { L[i].len = r5(L[i + 1].at - L[i].at); if (L[i].len < 0.01) t.clips.splice(t.clips.indexOf(L[i]), 1); }
  }
}
export function wheel(e: WheelEvent): void {
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.004)), e.offsetX); return; }
  const d = e.shiftKey ? e.deltaY || e.deltaX : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0; if (!d) return;
  e.preventDefault(); S.view.x = Math.max(0, S.view.x + (d * (e.deltaMode ? 30 : 1)) / S.view.ppb); paintTimeline();
}

/* ---------- クリップの操作（ボタン・キー） ---------- */
export const clipOps = {
  del() { edit(() => { selClips().forEach(({ tr, c }) => tr.clips.splice(tr.clips.indexOf(c), 1)); if (S.open && !findClip(S.open)) S.open = ''; S.clips.clear(); }); },
  dup() {
    const L = selClips(); if (!L.length) return; const a = Math.min(...L.map((x) => x.c.at)), z = Math.max(...L.map((x) => clipEnd(x.c)));
    edit(() => { S.clips.clear(); L.forEach(({ tr, c }) => { const k = copyClip(c); k.at = r5(c.at + z - a); tr.clips.push(k); S.clips.add(k.id); }); settle(); });
  },
  split() { const b = PL.position(), L = selClips().length ? selClips() : S.song.tracks.filter((t) => t.id === S.tr).flatMap((tr) => { const c = clipAt(tr, b); return c ? [{ tr, c }] : []; }); let n = 0; edit(() => L.forEach(({ tr, c }) => { if (splitClip(tr, c, b)) n++; })); if (!n) toast('再生位置がクリップの上にありません'); },
  copy() { const L = selClips(); if (!L.length) return; const a = Math.min(...L.map((x) => x.c.at)); clipBoard = L.map(({ tr, c }) => ({ dt: c.at - a, tr: tr.id, c: copyClip(c) })); },
  paste() {
    if (!clipBoard.length) return; const b = S.snap ? snapDown(PL.position(), unit(S.song.sig)) : PL.position(), one = new Set(clipBoard.map((x) => x.tr)).size === 1;
    edit(() => { S.clips.clear(); clipBoard.forEach((x) => { const t = (one && track()) || track(x.tr); if (!t) return; const k = copyClip(x.c); k.at = r5(b + x.dt); t.clips.push(k); S.clips.add(k.id); }); settle(); });
  },
  all() { S.clips = new Set(S.song.tracks.flatMap((t) => t.clips.map((c) => c.id))); draw(); },
  move(d: number) { const L = selClips(); if (!L.length) return; const g = grid(), k = Math.max(d * g, -Math.min(...L.map((x) => x.c.at))); edit(() => { L.forEach(({ c }) => { c.at = r5(c.at + k); }); settle(); }); },
};
Object.assign(ACT, {
  selTr: (v: string) => { S.tr = v; draw(); },
  mute: (v: string) => edit(() => { const t = track(v); if (t) t.mute = !t.mute; }),
  solo: (v: string) => edit(() => { const t = track(v); if (t) t.solo = !t.solo; }),
  addTr: () => edit(() => { const t = newTrack('piano', 'ピアノ', S.song.tracks.length); S.song.tracks.push(t); S.tr = t.id; S.clips.clear(); }),
  clDel: clipOps.del, clDup: clipOps.dup, clSplit: clipOps.split,
  tzin: () => zoom(1.4), tzout: () => zoom(1 / 1.4),
  tfit: () => { S.view.x = 0; S.view.ppb = clamp(W / Math.max(barLen(S.song.sig) * 4, songEnd(S.song) * 1.03), MIN, MAX); paintTimeline(); },
  sec: async (v: string) => {
    // 1 回目は移動、いまの区間をもう 1 回押すと編集
    const s = S.song.sections.find((x) => x.id === v); if (!s) return; const b = PL.position();
    if (b >= s.at - 1e-6 && b < s.at + s.len - 1e-6 && !PL.playing()) await secDialog(v); else { PL.seek(s.at); movePlayhead(); }
  },
  addSec: () => secDialog(''),
});
const SEC = ['イントロ', 'A メロ', 'B メロ', 'サビ', '間奏', 'アウトロ'];
async function secDialog(id: string): Promise<void> {
  const L = S.song.sections, s = L.find((x) => x.id === id), g = barLen(S.song.sig), end = L.reduce((m, x) => Math.max(m, x.at + x.len), 0), n = s || { name: SEC[Math.min(L.length, SEC.length - 1)], at: end, len: g * 4 };
  const r = await dialog(s ? '区間' : '区間を追加', `<label class="fl"><span>名前</span><input name="n" list="secl" maxlength="30" required value="${esc(n.name)}"></label><datalist id="secl">${SEC.map((x) => `<option>${x}</option>`).join('')}</datalist><label class="fl"><span>始まりの小節</span><input name="a" type="number" min="1" max="9999" step="1" required value="${Math.round(n.at / g) + 1}"></label><label class="fl"><span>長さ（小節）</span><input name="l" type="number" min="1" max="999" step="1" required value="${Math.max(1, Math.round(n.len / g))}"></label>`, [['', 'キャンセル'], ...(s ? [['del', '削除'] as [string, string]] : []), ['ok', s ? '決定' : '追加']]);
  if (!r) return;
  edit(() => {
    if (r.v === 'del') { S.song.sections = L.filter((x) => x.id !== id); return; }
    const v = (k: string) => Number(r.form.get(k)), q = { id: id || uid(), name: String(r.form.get('n')), at: r5((v('a') - 1) * g), len: r5(v('l') * g) };
    // 重なる区間は、重ならないところまで縮める
    const o: typeof L = []; for (const x of L) { if (x.id === id) continue; const e = x.at + x.len, z = q.at + q.len; if (e <= q.at || x.at >= z) o.push(x); else if (x.at < q.at) o.push({ ...x, len: r5(q.at - x.at) }); else if (e > z) o.push({ ...x, at: z, len: r5(e - z) }); }
    S.song.sections = [...o, { ...s, ...q }].sort((a, b) => a.at - b.at);
  });
}
