// 画面の部品：HTML の差し替え・ボタン・横のバー・ドラッグ・ダイアログ・トースト
import { ic } from './icons';
import { S, snapshot, commit, putSong, draw, touch } from './state';
import { clamp } from '../core/model';

export const $ = <T extends HTMLElement = HTMLElement>(q: string): T => document.querySelector(q) as T;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** 中身を差し替える。同じなら何もしない。押していたボタンにフォーカスを戻す */
const last = new WeakMap<HTMLElement, string>();
export function put(el: HTMLElement, html: string): void {
  if (last.get(el) === html) return;
  const a = document.activeElement as HTMLElement | null, k = a && el.contains(a) ? a.dataset.k : null;
  last.set(el, html); el.innerHTML = html;
  if (k) el.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}

export const ACT: Record<string, (v: string, el: HTMLElement) => void> = {};
/** アイコンのボタン。名前は必ずツールチップと読み上げに付ける */
export function ib(icon: string, name: string, act: string, v = '', o: { on?: boolean; off?: boolean; cls?: string; s?: number } = {}): string {
  return `<button class="i ${o.on ? 'on' : ''} ${o.cls || ''}" data-a="${act}" data-v="${v}" data-k="${act}:${v}" title="${esc(name)}" aria-label="${esc(name)}"${o.on != null ? ` aria-pressed="${o.on}"` : ''}${o.off ? ' disabled' : ''}>${ic(icon, o.s || 18)}</button>`;
}

/* ---------- 横のバー（フェーダー） ---------- */
export interface Bar { name: string; pos: () => number; set: (pos: number) => void; def: number; step: number; text: () => string }
let barOf: (id: string) => Bar | null = () => null;
export const setBars = (f: typeof barOf): void => { barOf = f; };
export function bar(id: string, cls = '', label = true): string {
  const b = barOf(id); if (!b) return '';
  const p = clamp(b.pos(), 0, 1) * 100;
  return `<div class="bar ${cls}">${label ? `<span>${b.name}</span>` : ''}<i role="slider" tabindex="0" data-bar="${id}" data-k="bar:${cls}:${id}" aria-label="${b.name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}" aria-valuetext="${esc(b.text())}" title="${b.name}" style="--p:${p}%"><i></i></i>${label ? `<b>${b.text()}</b>` : ''}</div>`;
}
/** 同じ値のバーを、画面の全部の場所で直す */
export function syncBar(id: string): void {
  const b = barOf(id); if (!b) return;
  document.querySelectorAll<HTMLElement>(`[data-bar="${CSS.escape(id)}"]`).forEach((e) => {
    const p = clamp(b.pos(), 0, 1) * 100; e.style.setProperty('--p', p + '%'); e.setAttribute('aria-valuenow', String(Math.round(p))); e.setAttribute('aria-valuetext', b.text());
    const t = e.parentElement?.querySelector('b'); if (t) t.textContent = b.text();
  });
}
export function initBars(): void {
  document.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-bar]'); if (!el || e.button) return;
    const id = el.dataset.bar as string, b = barOf(id); if (!b) return;
    e.preventDefault(); el.focus({ preventScroll: true });
    if (isDbl(e)) { const s = snapshot(); b.set(b.def); commit(s); return; }
    const r = el.getBoundingClientRect(), vert = !!el.closest('.v'), size = vert ? r.height : r.width;
    const at = (v: PointerEvent) => (vert ? (r.bottom - v.clientY) / size : (v.clientX - r.left) / size);
    // つまみの近くなら今の値から、離れた所ならその場所の値から動かす
    const off = Math.abs(at(e) - b.pos()) * size < 10 ? b.pos() - at(e) : 0; let fine = 0, prev = at(e), cur = at(e) + off;
    const go = (v: PointerEvent) => { const x = at(v); if (v.shiftKey || fine) { fine = 1; cur += (x - prev) * (v.shiftKey ? 0.1 : 1); } else cur = x + off; prev = x; b.set(clamp(cur, 0, 1)); syncBar(id); touch(); };
    drag(e, el, { move: go, up: () => {}, now: !off });
  });
  document.addEventListener('keydown', (e) => {
    const el = (e.target as HTMLElement).closest?.<HTMLElement>('[data-bar]'); if (!el) return;
    const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[e.key]; if (!d || e.ctrlKey || e.metaKey) return;
    const b = barOf(el.dataset.bar as string); if (!b) return;
    e.preventDefault(); e.stopPropagation(); const s = snapshot(); b.set(clamp(b.pos() + d * b.step * (e.shiftKey ? 5 : 1), 0, 1)); commit(s);
  }, true);
}

/* ---------- ポインター ---------- */
let dt = 0, dx = 0, dy = 0;
/** 2 回続けて押したか（指でも同じ） */
export function isDbl(e: PointerEvent): boolean {
  const y = e.timeStamp - dt < 380 && Math.hypot(e.clientX - dx, e.clientY - dy) < (e.pointerType === 'touch' ? 24 : 6);
  dt = y ? 0 : e.timeStamp; dx = e.clientX; dy = e.clientY; return y;
}
let cancelDrag: (() => void) | null = null;
/** Esc：ドラッグをやめて元に戻す */
export function escDrag(): boolean { if (!cancelDrag) return false; cancelDrag(); return true; }
/** ドラッグ。曲を変えた分は、離したときに 1 回の変更にまとめる。now なら押した時点から動かす */
export function drag(e: PointerEvent, el: HTMLElement, o: { move: (v: PointerEvent) => void; up?: (moved: boolean) => void; now?: boolean }): void {
  if (S.dragging) return;
  const before = snapshot(), id = e.pointerId, x = e.clientX, y = e.clientY; let moved = false;
  S.dragging = true; try { el.setPointerCapture(id); } catch { /* 離れたあと */ }
  const end = () => { S.dragging = false; cancelDrag = null; el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', cancel); try { el.releasePointerCapture(id); } catch { /* 済み */ } };
  const mv = (v: PointerEvent) => { if (v.pointerId !== id) return; if (!moved && Math.hypot(v.clientX - x, v.clientY - y) < 4) return; moved = true; o.move(v); };
  const up = (v: PointerEvent) => { if (v.pointerId !== id) return; end(); o.up?.(moved || !!o.now); commit(before); };
  const cancel = () => { end(); if (before !== snapshot()) { putSong(JSON.parse(before)); S.rev++; } draw(); };
  cancelDrag = cancel;
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', cancel);
  if (o.now) o.move(e);
}
/** 指の操作：1 本で移動、2 本で拡大・縮小 */
export function touchPan(el: HTMLElement, o: { pan: (dx: number, dy: number) => void; zoom: (k: number, x: number) => void }): { down: (e: PointerEvent, pan: boolean) => boolean } {
  const P = new Map<number, { x: number; y: number }>(); let panning = false;
  const done = (e: PointerEvent) => { P.delete(e.pointerId); if (!P.size) panning = false; };
  el.addEventListener('pointermove', (e) => {
    const p = P.get(e.pointerId); if (!p) return;
    const q = [...P.entries()].find(([k]) => k !== e.pointerId)?.[1];
    if (q) { const a = Math.max(20, Math.abs(p.x - q.x)), b = Math.max(20, Math.abs(e.clientX - q.x)); o.zoom(b / a, (e.clientX + q.x) / 2 - el.getBoundingClientRect().left); }
    else if (panning) o.pan(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX; p.y = e.clientY;
  });
  el.addEventListener('pointerup', done); el.addEventListener('pointercancel', done);
  return { down(e, pan) {
    if (e.pointerType !== 'touch') return false;
    P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (P.size > 1) { escDrag(); return true; }
    panning = pan; return pan;
  } };
}
/** canvas を要素の大きさに合わせる。描く道具と大きさを返す */
export function fitCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const r = Math.min(2, devicePixelRatio || 1), W = Math.round(w * r), H = Math.round(h * r);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = w + 'px'; c.style.height = h + 'px'; }
  const g = c.getContext('2d') as CanvasRenderingContext2D; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); g.font = '10px "Noto Sans JP","Noto Sans CJK JP",sans-serif'; g.textBaseline = 'middle'; return g;
}
/** 2 つの色を混ぜる（k は a の割合） */
export function mix(a: string, b: string, k: number): string {
  const f = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map((i) => Math.round(f(a, i) * k + f(b, i) * (1 - k)).toString(16).padStart(2, '0')).join('');
}

/* ---------- 知らせ・確認 ---------- */
let tt = 0;
export function toast(s: string, err = false): void { const t = $('#toast'); t.textContent = s; t.className = err ? 'on err' : 'on'; clearTimeout(tt); tt = window.setTimeout(() => { t.className = ''; }, err ? 7000 : 3500); }
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** ダイアログ。押したボタンの値と、入力を返す（閉じたら null） */
export function dialog(title: string, body: string, btns: [string, string][], cls = ''): Promise<{ v: string; form: FormData } | null> {
  const d = document.createElement('dialog'); d.className = cls;
  d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${body}<div class="btns">${btns.map(([v, t], i) => `<button value="${v}" class="${v && i === btns.length - 1 ? 'go' : 'bt'}"${v === '' ? ' formnovalidate' : ''}>${t}</button>`).join('')}</div></form>`;
  document.body.appendChild(d); d.showModal();
  // Enter は、いちばん右の主なボタンを押したことにする
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); d.querySelector<HTMLElement>('.btns .go')?.click(); } });
  return new Promise((ok) => d.addEventListener('close', () => { const v = d.returnValue, form = new FormData(d.querySelector('form') as HTMLFormElement); d.remove(); ok(v ? { v, form } : null); }));
}
