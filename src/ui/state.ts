// 画面の状態と、編集・元に戻す
import { newSong, type Clip, type Note, type Song, type Track } from '../core/model';

export const S = {
  song: newSong() as Song,
  /** 曲が変わるたびに増える。再生・自動保存が見る */
  rev: 1,
  /** 前回ファイルに保存してから変わったか */
  dirty: false,
  /** 選んでいるトラック（@ は全体） */
  tr: '' as string, clips: new Set<string>(), notes: new Set<Note>(),
  /** ピアノロールで開いているクリップ */
  open: '' as string,
  /** 選んでいるエフェクト・つまみかオートメーションか・動きを見ている項目 */
  fx: '', fxv: 'knob' as 'knob' | 'auto', fxq: '',
  low: 'roll' as 'roll' | 'inst' | 'fx' | 'mix' | 'dice' | 'wheel' | 'slot' | 'poker' | 'blind', lowH: 362, area: 'tl' as 'tl' | 'roll' | 'fx', side: '' as '' | 'left' | 'right',
  view: { x: 0, ppb: 11 }, roll: { x: 0, ppb: 60, top: 0, rh: 15 },
  grid: '16', snap: true, inScale: false, tool: 'sel' as 'sel' | 'pen', metro: false, dragging: false,
};
let undoL: string[] = [], redoL: string[] = [], drawFn = () => {}, paintFn = () => {};
export const hooks = { change: [] as (() => void)[] };
export function setDraw(d: () => void, p: () => void): void { drawFn = d; paintFn = p; }
export const draw = (): void => drawFn();
/** canvas だけを描き直す（ドラッグの途中など） */
export const paint = (): void => paintFn();

export const track = (id = S.tr): Track | undefined => S.song.tracks.find((t) => t.id === id);
export function findClip(id: string): { tr: Track; c: Clip } | null {
  for (const tr of S.song.tracks) { const c = tr.clips.find((x) => x.id === id); if (c) return { tr, c }; }
  return null;
}
export const selClips = (): { tr: Track; c: Clip }[] => S.song.tracks.flatMap((tr) => tr.clips.filter((c) => S.clips.has(c.id)).map((c) => ({ tr, c })));

/** 曲を変えている途中（ドラッグなど）。再生と canvas だけに伝える */
export function touch(): void { S.rev++; paint(); }
export const snapshot = (): string => JSON.stringify(S.song);
/** before（変える前の snapshot）からの変更を確定する。変わっていなければ何もしない */
export function commit(before: string): boolean {
  if (before === snapshot()) { draw(); return false; }
  undoL.push(before); if (undoL.length > 200) undoL.shift();
  redoL = []; changed(); return true;
}
export function edit(fn: () => void): void { const b = snapshot(); fn(); commit(b); }
/** 元に戻す操作に入れない変更（送った印）があったとき */
export const marked = (): void => changed();
function changed(): void { S.rev++; S.dirty = true; hooks.change.forEach((f) => f()); draw(); }
export const canUndo = (): boolean => undoL.length > 0;
export const canRedo = (): boolean => redoL.length > 0;
/** 曲を入れ替える。同じ高さ・位置のノートは選んだままにする */
export function putSong(s: Song): void {
  const ks = new Set([...S.notes].map((n) => n.p + '|' + n.t));
  S.song = s;
  if (!track() && S.tr !== '@') S.tr = s.tracks[0] ? s.tracks[0].id : '';
  S.clips = new Set(selClips().map((x) => x.c.id));
  const o = findClip(S.open); if (!o) S.open = '';
  S.notes = new Set(o ? o.c.notes.filter((n) => ks.has(n.p + '|' + n.t)) : []);
}
function step(from: string[], to: string[]): void {
  if (S.dragging) return;
  const j = from.pop(); if (!j) return;
  // Matsuko Editor に送った印は、元に戻しても残す
  const k = S.song.link; to.push(snapshot()); const n = JSON.parse(j) as Song; if (k) n.link = k; putSong(n); changed();
}
export const undo = (): void => step(undoL, redoL);
export const redo = (): void => step(redoL, undoL);
/** 別の曲を開く */
export function openSong(s: Song, dirty = false): void {
  undoL = []; redoL = []; S.open = ''; S.tr = ''; S.clips.clear(); S.notes.clear(); S.view.x = 0;
  putSong(s); S.rev++; S.dirty = dirty; hooks.change.forEach((f) => f()); draw();
}
