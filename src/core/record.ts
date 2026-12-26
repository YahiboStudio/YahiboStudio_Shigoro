// 弾いた音をトラックに入れる計算（画面に頼らない）
import { clipAt, clipEnd, roomAt, sortClips, sortNotes } from './edit';
import { r5, uid, type Clip, type Note, type Track } from './model';

/** 弾いた音。t は曲の拍 */
export interface Played { p: number; v: number; t: number; d: number }
/** 音を 1 つ入れる。その位置にクリップがあれば重ね、なければ小節の単位で作るか、mine（この録音で作ったクリップ）を伸ばす */
export function addPlayed(tr: Track, q: Played, bar: number, mine: Set<string>): { c: Clip; n: Note } {
  const t = Math.max(0, r5(q.t)), end = t + Math.max(0.02, q.d), up = (x: number): number => Math.ceil(x / bar - 1e-6) * bar; let c = clipAt(tr, t);
  if (!c) {
    const prev = [...tr.clips].filter((x) => clipEnd(x) <= t + 1e-6).sort((a, b) => b.at - a.at)[0];
    if (prev && mine.has(prev.id)) c = prev;
    else { const at = r5(Math.max(Math.floor(t / bar + 1e-6) * bar, prev ? clipEnd(prev) : 0)); c = { id: uid(), at, len: r5(roomAt(tr, at, Math.max(up(t + 1e-3), up(end)) - at)), off: 0, notes: [] }; tr.clips.push(c); sortClips(tr); mine.add(c.id); }
  }
  if (end > clipEnd(c) + 1e-4) c.len = r5(Math.max(c.len, roomAt(tr, c.at, up(end) - c.at)));
  const n: Note = { p: q.p, t: r5(t - c.at + c.off), d: r5(Math.max(0.02, q.d)), v: q.v }; c.notes.push(n); sortNotes(c.notes); return { c, n };
}
/** MIDI の信号を読む。使わない信号は null */
export function readMidi(d: ArrayLike<number>): { k: 'on' | 'off'; p: number; v: number } | { k: 'pedal'; on: boolean } | { k: 'quiet' } | null {
  const s = d[0] & 0xf0, a = d[1] & 127, b = (d[2] ?? 0) & 127; if (d[0] >= 0xf0 || d.length < 3) return null;
  if (s === 0x90 && b) return { k: 'on', p: a, v: b }; if (s === 0x80 || s === 0x90) return { k: 'off', p: a, v: 0 };
  if (s === 0xb0) { if (a === 64) return { k: 'pedal', on: b >= 64 }; if (a === 120 || a === 123) return { k: 'quiet' }; } return null;
}
