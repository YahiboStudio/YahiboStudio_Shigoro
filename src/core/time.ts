// 拍・小節・グリッド・音の名前
import type { Song } from './model';

type Sig = Song['sig'];
/** 拍子の 1 つぶん（分母の音符）は何拍（4 分音符）か */
export const unit = (g: Sig): number => 4 / g[1];
export const barLen = (g: Sig): number => g[0] * unit(g);
export const toSec = (beat: number, bpm: number): number => (beat * 60) / bpm;

/** 位置の表示「小節.拍.16 分」（1 から） */
export function posText(b: number, g: Sig): string {
  const x = Math.max(0, b) + 1e-6, bar = Math.floor(x / barLen(g)), r = x - bar * barLen(g), u = Math.floor(r / unit(g));
  return `${bar + 1}.${u + 1}.${Math.floor((r - u * unit(g)) / 0.25) + 1}`;
}
/** いま何番目の拍か（0 から） */
export const beatIn = (b: number, g: Sig): number => { const x = Math.max(0, b) + 1e-6; return Math.floor((x % barLen(g)) / unit(g)); };

/** グリッド：名前と拍 */
export const GRIDS: [string, string, number][] = [
  ['4', '4 分音符', 1], ['8', '8 分音符', 0.5], ['8t', '3 連 8 分音符', 1 / 3], ['16', '16 分音符', 0.25], ['16t', '3 連 16 分音符', 1 / 6], ['32', '32 分音符', 0.125],
];
export const gridLen = (k: string): number => (GRIDS.find((g) => g[0] === k) || GRIDS[3])[2];
export const snap = (t: number, g: number): number => Math.round(t / g) * g;
export const snapDown = (t: number, g: number): number => Math.floor(t / g + 1e-6) * g;

export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (p: number): string => NOTES[p % 12] + (Math.floor(p / 12) - 1);
export const isBlack = (p: number): boolean => [1, 3, 6, 8, 10].includes(p % 12);
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10];
/** キーの音階に入っている音か */
export const inKey = (p: number, k: Song['key']): boolean => (k.minor ? MIN : MAJ).includes((((p - k.root) % 12) + 12) % 12);
export const keyName = (k: Song['key']): string => NOTES[k.root] + (k.minor ? ' マイナー' : ' メジャー');
