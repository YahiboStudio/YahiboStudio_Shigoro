// 新しい曲のテンプレート：音源の組み合わせと、テンポ
import { newSong, newTrack, type Song } from './model';
import { withScale } from './scale';

export interface Tpl { id: string; n: string; note: string; bpm: number; minor?: boolean; tr: [inst: string, name: string][] }
export const TPLS: Tpl[] = [
  { id: 'std', n: '標準', note: 'ドラム・ベース・コード・メロディー', bpm: 120, tr: [['drums', 'ドラム'], ['bass', 'ベース'], ['piano', 'コード'], ['lead', 'メロディー']] },
  { id: 'one', n: 'トラック 1 つ', note: 'ピアノだけで始める', bpm: 120, tr: [['piano', 'ピアノ']] },
  { id: 'calm', n: '静かな BGM', note: '会話や説明の後ろに流す曲', bpm: 80, tr: [['piano', 'ピアノ'], ['strings', 'ストリングス'], ['pad', 'パッド'], ['bell', 'ベル']] },
  { id: 'pop', n: '明るい BGM', note: '商品紹介・日常の動画に', bpm: 126, tr: [['drums', 'ドラム'], ['bass', 'ベース'], ['guitar', 'ギター'], ['mallet', 'マレット'], ['piano', 'ピアノ']] },
  { id: 'edm', n: 'ダンス', note: '勢いのある場面・オープニングに', bpm: 128, minor: true, tr: [['kit', 'ドラムマシン'], ['sbass', 'シンセベース'], ['synth', 'シンセ'], ['lead', 'リード'], ['pad', 'パッド']] },
  { id: 'orch', n: '映画風', note: '壮大な場面・予告編に', bpm: 90, minor: true, tr: [['strings', 'ストリングス'], ['brass', 'ブラス'], ['flute', 'フルート'], ['piano', 'ピアノ'], ['drums', 'ドラム']] },
  { id: 'jingle', n: 'ジングル・効果音', note: '場面の切り替えに使う短い音', bpm: 120, tr: [['bell', 'ベル'], ['synth', 'シンセ'], ['kit', 'ドラムマシン']] },
];
export interface NewOpt { name: string; bpm: number; sig: [number, number]; root: number; scale: string }
/** make は音源の初めの形を作る関数（ui/insts.ts の makeInst） */
export function fromTpl(id: string, o: NewOpt, make: (k: string) => Song['tracks'][number]['inst']): Song {
  const t = TPLS.find((x) => x.id === id) || TPLS[0], s = newSong();
  s.name = o.name; s.bpm = o.bpm; s.sig = o.sig; s.key = withScale({ root: o.root, minor: false }, o.scale);
  s.tracks = t.tr.map(([k, n], i) => { const x = newTrack(k, n, i); x.inst = make(k); return x; });
  return s;
}
