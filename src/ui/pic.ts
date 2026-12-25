// 映像を見ながら作る：映像のパネルと、カット・マーカーの行。計算は core/pic.ts
import { $, ACT, bar, dialog, drag, errText, esc, fitCanvas, ib, put, toast, type Bar } from './dom';
import { S, draw, edit, paint } from './state';
import { C } from './look';
import * as H from './host';
import * as PL from './player';
import { clamp } from '../core/model';
import { barLen, toSec } from '../core/time';
import { edges, fitTempo, parsePic, rateAt, seenAt, srcAt, type Cut, type Pic } from '../core/pic';

let pic: Pic | null = null, file: File | null = null, vol = 0.7, E: number[] = [], H0 = 190, W = 0, own = false;
interface El { c: Cut; el: HTMLVideoElement | HTMLImageElement; bad: boolean; seek: number }
const els = new Map<Cut, El>(), urls = new Map<string, Promise<string>>(), made: string[] = [];
export const curPic = (): Pic | null => pic;
/** 曲の位置（拍）の、映像の時刻 */
const timeAt = (b: number): number => (pic ? pic.at : 0) + toSec(b, S.song.bpm), beatOf = (t: number): number => ((t - (pic ? pic.at : 0)) * S.song.bpm) / 60;

/* ---------- 素材 ---------- */
/** 開いている Matsuko Editor のプロジェクト（ブラウザのデータベース）から、素材を 1 つ読む。何も書かない */
export function editorFile(db: string, id: string): Promise<Blob | null> {
  return new Promise((ok) => {
    const r = indexedDB.open(db); r.onupgradeneeded = () => r.transaction?.abort(); r.onerror = () => ok(null);
    r.onsuccess = () => { const d = r.result; d.onversionchange = () => d.close(); try { const q = d.transaction('files').objectStore('files').get(id); q.onsuccess = () => { ok(q.result instanceof Blob ? q.result : null); d.close(); }; q.onerror = () => { ok(null); d.close(); }; } catch { ok(null); d.close(); } };
  });
}
function url(m: string): Promise<string> {
  let u = urls.get(m); if (u) return u;
  const p = pic, bl = (b: Blob | null) => { if (!b) throw new Error('映像のファイルが見つかりません'); const s = URL.createObjectURL(b); made.push(s); return s; };
  u = H.DESK ? H.mediaUrl(p?.files?.[m] || '').then((x) => { if (x.startsWith('blob:')) made.push(x); return x; }) : file ? Promise.resolve(bl(file)) : editorFile(p?.pj || '', m).then(bl);
  urls.set(m, u); return u;
}
function drop(x: El): void { els.delete(x.c); if (x.el instanceof HTMLVideoElement) { x.el.pause(); x.el.removeAttribute('src'); x.el.load(); } x.el.remove(); }
function make(c: Cut): El {
  const el = c.k === 'i' ? new Image() : document.createElement('video'), x: El = { c, el, bad: false, seek: 0 }; els.set(c, x);
  if (el instanceof HTMLVideoElement) { el.playsInline = true; el.preload = 'auto'; el.muted = c.g === 0; el.disableRemotePlayback = true; el.tabIndex = -1; }
  el.onerror = () => { if (els.get(c) === x) { x.bad = true; miss(); } }; el.style.visibility = 'hidden'; $('#stage').appendChild(el);
  url(c.m).then((u) => { if (els.get(c) === x) el.src = u; }, () => { x.bad = true; miss(); }); return x;
}
let told = false;
function miss(): void { if (!told) { told = true; toast('表示できない映像があります', true); } }

/* ---------- 開く・閉じる ---------- */
export function setPic(p: Pic | null, f: File | null = null, keep = true): void {
  [...els.values()].forEach(drop); urls.clear(); made.splice(0).forEach((u) => URL.revokeObjectURL(u));
  pic = p; file = f; told = false; E = p ? edges(p.cuts) : []; if (keep) store(); draw();
}
/** 次に開いたときのために残す。大きなファイルは写しを作らない */
function store(): void { if (own) void H.kvSet('pic', pic && (H.DESK || !file || file.size < 5e8) ? { pic, file, vol } : null).catch(() => {}); }
export async function restorePic(): Promise<void> {
  own = true;
  try { const o = await H.kvGet<{ pic: unknown; file: File | null; vol: number } | null>('pic'), p = o && parsePic(o.pic); if (!o || !p) return; vol = o.vol ?? vol; if (p.files) await H.allowMedia(Object.values(p.files)); setPic(p, o.file || null, false); } catch { /* 映像なしで始める */ }
}
/** 手元の動画ファイルを開く */
export async function openVideo(f: File | string): Promise<void> {
  const desk = typeof f === 'string', name = desk ? f.split(/[\\/]/).pop() || f : f.name;
  try {
    const u = desk ? await H.mediaUrl(f) : URL.createObjectURL(f), v = document.createElement('video'); v.preload = 'metadata'; v.muted = true;
    const d = await new Promise<number>((ok, ng) => { const t = setTimeout(() => ng(new Error('この映像は再生できない形式です')), 20000); v.onloadedmetadata = () => { clearTimeout(t); if (v.videoWidth) ok(v.duration); else ng(new Error('このファイルには映像がありません')); }; v.onerror = () => { clearTimeout(t); ng(new Error('この映像は再生できない形式です')); }; v.src = u; });
    v.removeAttribute('src'); v.load(); if (u.startsWith('blob:')) URL.revokeObjectURL(u); if (!isFinite(d) || !(d > 0)) throw new Error('映像の長さを読み取れません');
    const c = { m: 'file', s: 0, e: d, t: [[0, 0]] as [number, number][] };
    setPic({ pj: '', name, d, at: 0, marks: [], cuts: [{ ...c, k: 'v', g: 0 }, { ...c, k: 'a', g: 1 }], ...(desk ? { files: { file: f } } : {}) }, desk ? null : f);
  } catch (e) { toast(errText(e), true); }
}
export const isVideo = (f: File): boolean => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name);

/* ---------- 画面 ---------- */
const tc = (t: number): string => { const x = Math.max(0, Math.floor(t * 10 + 1e-6)); return `${Math.floor(x / 600)}:${String(Math.floor(x / 10) % 60).padStart(2, '0')}.${x % 10}`; };
export function picBar(i: string): Bar | null { return i === 'vol' ? { name: '映像の音量', pos: () => vol, set: (p) => { vol = p; store(); }, def: 0.7, step: 0.05, text: () => Math.round(vol * 100) + ' %' } : null; }
export function drawPic(): void {
  $('#picbox').hidden = !pic; $('#cuts').hidden = !pic; if (!pic) { put($('#picin'), ''); return; }
  $('#picbox').style.height = Math.min(H0, innerHeight * 0.4) + 'px';
  put($('#picin'), `<div class="pt"><b title="${esc(pic.name)}">${esc(pic.name)}</b>${ib('x', '映像を閉じる', 'picX', '', { s: 16 })}</div><div class="ptc"><span id="ptc" class="big"></span><small>/ ${tc(pic.d)}</small></div><label class="pf"><span>曲の始まり</span><input id="picat" type="number" min="0" step="0.1" max="${pic.d.toFixed(2)}" value="${+pic.at.toFixed(3)}"><span>秒</span></label>${bar('pic:vol')}<div class="rowb">${ib('prev', '前のマーカー・カットへ', 'picJ', '-1')}${ib('next', '次のマーカー・カットへ', 'picJ', '1')}<button class="b" data-a="picFit" data-k="picFit">テンポを合わせる</button></div>`);
  movePic();
}
/** 位置に合わせて映像を動かす。画面の更新のたびに呼ぶ */
export function movePic(): void {
  if (!pic) return; const t = timeAt(PL.position()), on = PL.playing(), see = seenAt(pic.cuts, t), now = performance.now();
  $('#ptc').textContent = tc(t);
  for (const c of pic.cuts) {
    let x = els.get(c); if (!(t > c.s - 1.5 && t < c.e + 0.3)) { if (x) drop(x); continue; }
    x ||= make(c); const el = x.el; el.style.visibility = c === see && !x.bad ? '' : 'hidden'; if (!(el instanceof HTMLVideoElement) || el.readyState < 1) continue;
    const act = t >= c.s && t < c.e, want = clamp(srcAt(c, clamp(t, c.s, c.e)), 0, Math.max(0, (el.duration || 1e9) - 0.02)), off = Math.abs(el.currentTime - want), r = rateAt(c, t);
    el.volume = clamp(c.g * vol, 0, 1); el.muted = c.g * vol === 0;
    if (on && act && r > 0.06) {
      el.playbackRate = clamp(r, 0.1, 10); if (el.paused) el.play().catch(() => {});
      if (off > (c.k === 'a' ? 0.12 : 0.18) && !el.seeking && now - x.seek > 700) { x.seek = now; el.currentTime = want + 0.03 * r; }
    } else { if (!el.paused) el.pause(); if (off > 0.015 && !el.seeking) el.currentTime = want + 0.002; } // 前のコマにならないよう、少し後ろへ
  }
}
const X = (t: number): number => (beatOf(t) - S.view.x) * S.view.ppb;
export function paintCuts(): void {
  if (!pic) return; W = $('#tltop').clientWidth; const hh = 20, g = fitCanvas($('#cuts'), W, hh); g.fillStyle = C.lane2; g.fillRect(0, 0, W, hh);
  const a = Math.max(0, X(0)), b = Math.min(W, X(pic.d)); if (b > a) { g.fillStyle = C.bd; g.globalAlpha = 0.45; g.fillRect(a, 0, b - a, hh - 1); g.globalAlpha = 1; }
  g.fillStyle = C.lane; for (const t of E) { const x = Math.round(X(t)); if (x >= 0 && x < W) g.fillRect(x, 0, 1, hh); }
  let to = -1; pic.marks.forEach((m) => { const x = Math.round(X(m.t)); if (x < -200 || x > W) return; g.fillStyle = C.wt; g.beginPath(); g.moveTo(x, 3); g.lineTo(x + 7, 7); g.lineTo(x, 11); g.fill(); g.fillRect(x - 1, 3, 1, hh); if (m.name && x + 10 > to) { g.fillText(m.name, x + 10, 10); to = x + 14 + g.measureText(m.name).width; } });
  g.fillStyle = C.ln; g.fillRect(0, hh - 1, W, 1);
}
const spots = (): number[] => (pic ? [...new Set([...pic.marks.map((m) => m.t), ...E])].filter((t) => beatOf(t) >= 0).sort((a, b) => a - b) : []);
const seek = (t: number): void => { PL.seek(Math.max(0, beatOf(t))); paint(); };
async function fit(): Promise<void> {
  if (!pic) return; const p = pic, now = timeAt(PL.position()), end = Math.max(0, ...E) || p.d;
  const T: [number, string][] = [[end, '映像の終わり'], ...p.marks.map((m): [number, string] => [m.t, m.name || 'マーカー']), [now, '再生位置']];
  const L = T.filter(([t]) => t - p.at > 0.5), g = barLen(S.song.sig); if (!L.length) { toast('合わせる位置がありません', true); return; }
  const opt = (i: number) => fitTempo(L[i][0] - p.at, S.song.bpm, g).map((x) => `<option value="${x.bpm}">${x.bars} 小節（テンポ ${x.bpm}）</option>`).join('');
  const wait = dialog('テンポを合わせる', `<label class="fl"><span>小節の頭を合わせる位置</span><select name="t">${L.map(([t, n], i) => `<option value="${i}">${esc(n)}（${tc(t)}）</option>`).join('')}</select></label><label class="fl"><span>そこまでの長さ</span><select name="b">${opt(0)}</select></label>`, [['', 'キャンセル'], ['ok', '合わせる']]);
  const s = $<HTMLSelectElement>('dialog[open] [name=t]'); s.onchange = () => { $('dialog[open] [name=b]').innerHTML = opt(+s.value); };
  const r = await wait, q = r && Number(r.form.get('b')); if (q) edit(() => { S.song.bpm = q; });
}
Object.assign(ACT, {
  picX: () => setPic(null), picFit: () => void fit(),
  picJ: (d: string) => { const t = timeAt(PL.position()), L = spots(), x = +d > 0 ? L.find((y) => y > t + 0.02) : L.reverse().find((y) => y < t - 0.02); if (x != null) seek(x); },
  picOpen: () => { void H.pickVideo().then((f) => { if (f) void openVideo(f); }, (e) => toast(errText(e), true)); },
});
export function initPic(): void {
  document.addEventListener('change', (e) => { const el = e.target as HTMLInputElement; if (el.id !== 'picat' || !pic) return; const v = parseFloat(el.value); if (isFinite(v)) pic.at = clamp(v, 0, pic.d); el.value = String(+pic.at.toFixed(3)); store(); paint(); });
  // カットとマーカーの行：近くを押すと、そこへそろえて移動
  $('#cuts').addEventListener('pointerdown', (e) => { if (e.button || !pic) return; const x = e.offsetX, n = spots().map((t) => ({ t, d: Math.abs(X(t) - x) })).sort((a, b) => a.d - b.d)[0]; PL.seek(n && n.d < 9 ? Math.max(0, beatOf(n.t)) : Math.max(0, S.view.x + x / S.view.ppb)); paint(); });
  $('#psplit').addEventListener('pointerdown', (e) => { const y = e.clientY, h = $('#picbox').offsetHeight; drag(e, $('#psplit'), { move(v) { H0 = clamp(h + v.clientY - y, 110, innerHeight * 0.6); $('#picbox').style.height = H0 + 'px'; paint(); } }); });
}
