// クリップとノートの編集（画面に頼らない計算）
import { r5, uid, type Clip, type Note, type Song, type Track } from './model';

export const sortNotes = (L: Note[]): Note[] => L.sort((a, b) => a.t - b.t || a.p - b.p);
export const copyClip = (c: Clip): Clip => ({ ...c, id: uid(), notes: c.notes.map((n) => ({ ...n })) });
export const clipEnd = (c: Clip): number => c.at + c.len;

/** クリップの左の端を at に動かす（中身の位置は動かない）。前に伸ばした分は、中身を後ろにずらして空ける */
export function trimLeft(c: Clip, at: number): void {
  const d = r5(at - c.at);
  c.at = r5(at); c.len = r5(c.len - d); c.off = r5(c.off + d);
  if (c.off < 0) { const k = -c.off; c.notes.forEach((n) => { n.t = r5(n.t + k); }); c.off = 0; }
}
/** t（曲の拍）で 2 つに分ける。後ろの分を返す。端なら null */
export function splitClip(tr: Track, c: Clip, t: number): Clip | null {
  if (t <= c.at + 1e-4 || t >= clipEnd(c) - 1e-4) return null;
  const z = copyClip(c), k = r5(t - c.at);
  z.at = r5(t); z.len = r5(c.len - k); z.off = r5(c.off + k); c.len = k;
  tr.clips.push(z); sortClips(tr);
  return z;
}
export const sortClips = (tr: Track): void => { tr.clips.sort((a, b) => a.at - b.at); };
/** keep のクリップと重なるほかのクリップを、重ならないように切る（置いたものを優先） */
export function carve(tr: Track, keep: Clip[]): void {
  const ks = new Set(keep.map((c) => c.id));
  for (const k of keep) {
    const a = k.at, b = clipEnd(k);
    for (const c of [...tr.clips]) {
      if (ks.has(c.id) || clipEnd(c) <= a + 1e-4 || c.at >= b - 1e-4) continue;
      if (c.at < a - 1e-4 && clipEnd(c) > b + 1e-4) { splitClip(tr, c, b); c.len = r5(a - c.at); }
      else if (c.at < a - 1e-4) c.len = r5(a - c.at);
      else if (clipEnd(c) > b + 1e-4) trimLeft(c, b);
      else tr.clips.splice(tr.clips.indexOf(c), 1);
    }
  }
  sortClips(tr);
}
/** at から始まる新しいクリップの長さ。次のクリップにぶつかるところまで */
export function roomAt(tr: Track, at: number, want: number): number {
  const n = tr.clips.filter((c) => c.at > at + 1e-4).reduce((m, c) => Math.min(m, c.at), Infinity);
  return Math.min(want, n - at);
}
export const clipAt = (tr: Track, t: number): Clip | null => tr.clips.find((c) => t >= c.at && t < clipEnd(c)) || null;
/** 曲の終わり（いちばん後ろのクリップの終わり） */
export const songEnd = (s: Song): number => s.tracks.reduce((m, t) => t.clips.reduce((x, c) => Math.max(x, clipEnd(c)), m), 0);
/** ノートの始まりをグリッドにそろえる */
export function quantize(L: Note[], g: number): void { L.forEach((n) => { n.t = r5(Math.round(n.t / g) * g); }); }
