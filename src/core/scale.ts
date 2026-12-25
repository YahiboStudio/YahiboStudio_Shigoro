// スケール（音階）。曲の key に、なくても動く項目 scale・notes として保存する。メジャー・マイナーは minor だけで表す
import type { Song } from './model';

export type Key = Song['key'];
export interface Scale { id: string; n: string; iv: number[] }
export const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10];
const s = (id: string, n: string, ...iv: number[]): Scale => ({ id, n, iv });
export const SCALES: [string, Scale[]][] = [
  ['基本', [s('maj', 'メジャー', ...MAJ), s('min', 'ナチュラルマイナー', ...MIN), s('hmin', 'ハーモニックマイナー', 0, 2, 3, 5, 7, 8, 11), s('mmin', 'メロディックマイナー', 0, 2, 3, 5, 7, 9, 11)]],
  ['5 音・ブルース', [s('pmaj', 'メジャーペンタトニック（ヨナ抜き長音階）', 0, 2, 4, 7, 9), s('pmin', 'マイナーペンタトニック', 0, 3, 5, 7, 10), s('blues', 'ブルース', 0, 3, 5, 6, 7, 10)]],
  ['モード', [s('dor', 'ドリアン', 0, 2, 3, 5, 7, 9, 10), s('phr', 'フリジアン', 0, 1, 3, 5, 7, 8, 10), s('lyd', 'リディアン', 0, 2, 4, 6, 7, 9, 11), s('mix', 'ミクソリディアン', 0, 2, 4, 5, 7, 9, 10), s('loc', 'ロクリアン', 0, 1, 3, 5, 6, 8, 10)]],
  ['和風・琉球', [s('yona', 'ヨナ抜き短音階', 0, 2, 3, 7, 8), s('miyako', '都節', 0, 1, 5, 7, 8), s('ryu', '琉球', 0, 4, 5, 7, 11)]],
  ['特殊', [s('whole', 'ホールトーン', 0, 2, 4, 6, 8, 10), s('dimi', 'ディミニッシュ', 0, 2, 3, 5, 6, 8, 9, 11)]],
];
const ALL = new Map(SCALES.flatMap(([, L]) => L).map((x) => [x.id, x]));
/** 主音からの音程。知らないスケール（新しいバージョンのもの）は、メジャーかマイナーにする */
export const keyIv = (k: Key): number[] => (k.scale === 'custom' && k.notes ? k.notes : (k.scale && ALL.get(k.scale)?.iv) || (k.minor ? MIN : MAJ));
export const scaleId = (k: Key): string => (k.scale === 'custom' && k.notes ? 'custom' : k.scale && ALL.has(k.scale) ? k.scale : k.minor ? 'min' : 'maj');
export const scaleName = (k: Key): string => (scaleId(k) === 'custom' ? 'カスタム' : (ALL.get(scaleId(k)) as Scale).n);
/** 主音を含む、重なりのない音程にする */
export const cleanIv = (L: unknown[]): number[] => [...new Set([0, ...L.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 12)])].sort((a, b) => a - b);
/** スケールを変えたキー。minor も合わせるので、前のバージョンで開いても近い音階になる */
export function withScale(k: Key, id: string, notes: number[] = []): Key {
  const o = { ...k }; delete o.scale; delete o.notes;
  if (id !== 'maj' && id !== 'min') { if (id === 'custom') { o.scale = id; o.notes = cleanIv(notes); } else if (ALL.has(id)) o.scale = id; }
  if (o.scale || id === 'maj' || id === 'min') { const iv = id === 'custom' ? (o.notes as number[]) : (ALL.get(id) as Scale).iv; o.minor = !iv.includes(4) && (iv.includes(3) || iv.includes(1)); }
  return o;
}
export const inKey = (p: number, k: Key): boolean => keyIv(k).includes((((p - k.root) % 12) + 12) % 12);
/** 一番近いスケールの音。同じ近さなら下 */
export function toKey(p: number, k: Key): number { for (let d = 0; d < 12; d++) { if (p - d >= 0 && inKey(p - d, k)) return p - d; if (p + d < 128 && inKey(p + d, k)) return p + d; } return p; }
/** スケールの中で n 段動かす */
export function stepKey(p: number, n: number, k: Key): number { let q = p, left = Math.abs(n); const s = Math.sign(n); while (left) { q += s; if (q < 0 || q > 127) return p; if (inKey(q, k)) left--; } return q; }
