// シンセ・ドラムマシン・サンプラーの項目。画面・再生・書き出しが同じものを使う
import { SYNC, type Param } from './fxdefs';
const P = (n: string, d: number, a: number, b: number, u = '', x: Partial<Param> = {}): Param => ({ n, d, a, b, u, ...x });
const HZ = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, 'Hz', { log: true });
const MS = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, 'ms', { log: true });
const PC = (n: string, d: number, a = 0, b = 100): Param => P(n, d, a, b, '%');
const DB = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, 'dB');
const ST = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, '半音', { int: true });
const CT = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, 'cent', { int: true });
const OP = (n: string, d: number, o: string[]): Param => ({ n, d, a: 0, b: o.length - 1, o });
const SN = ['自由', '1 小節', '2 分', '付点 4 分', '4 分', '付点 8 分', '8 分', '8 分 3 連', '16 分', '16 分 3 連', '32 分'];
export { SYNC };
export type Defs = Record<string, Param>;
/** [見出し, 項目] の並び */
export type Group = [string, Defs];
const WV = ['サイン', '三角', 'ノコギリ', '矩形'];
const VOICE: Group[] = [
  ['フィルター', { ft: OP('種類', 0, ['ローパス 24 dB', 'ローパス 12 dB', 'ハイパス', 'バンドパス']), fc: HZ('周波数', 20000, 20, 20000), fr: PC('レゾナンス', 10), fe: P('変化の量', 0, -8, 8, 'oct'), fk: PC('鍵盤に合わせる', 0), dr: DB('ドライブ', 0, 0, 36) }],
  ['フィルターの変化', { a2: MS('立ち上がり', 1, 1, 5000), d2: MS('減衰', 300, 1, 10000), s2: PC('保つ高さ', 0), r2: MS('余韻', 200, 5, 10000) }],
  ['音量の変化', { a: MS('立ち上がり', 3, 1, 5000), d: MS('減衰', 400, 1, 10000), s: PC('保つ大きさ', 80), r: MS('余韻', 120, 5, 10000) }],
  ['音の高さの変化', { pe: ST('始まりの高さ', 0, -48, 48), pd: MS('戻る時間', 60, 1, 3000) }],
  ['揺れ', { lw: OP('形', 0, ['サイン', '三角', 'ノコギリ', '矩形', 'ランダム']), sy: OP('周期', 0, SN), hz: { ...HZ('速さ', 5, 0.05, 20), if: 'sy' }, lo: P('効き始め', 0, 0, 3000, 'ms'), lp: CT('高さ', 0, 0, 1200), lf: P('フィルター', 0, 0, 5, 'oct'), la: PC('音量', 0) }],
];
const PLAY = (mo = 0): Defs => ({ mo: OP('同時に鳴る数', mo, ['和音', '1 音']), gl: { ...P('なめらかに移る', 0, 0, 1000, 'ms') }, oc: P('オクターブ', 0, -3, 3, '', { int: true }), vs: PC('強さ → 音量', 70), vf: P('強さ → フィルター', 0, 0, 5, 'oct'), vo: DB('音量', 0, -36, 18) });
export const SYN: Group[] = [
  ['オシレーター 1', { w1: OP('波形', 2, WV), t1: ST('高さ', 0, -24, 24), l1: PC('大きさ', 80), pw: PC('矩形の幅', 50, 3, 97), fm: PC('2 で変調', 0) }],
  ['オシレーター 2', { w2: OP('波形', 2, WV), t2: ST('高さ', 0, -24, 36), f2: CT('微調整', 7, -100, 100), l2: PC('大きさ', 0) }],
  ['重ねる音', { sb: PC('サブ', 0), nl: PC('ノイズ', 0), un: P('重ねる数', 1, 1, 7, '', { int: true }), ud: CT('ずらす量', 18, 0, 100), us: PC('左右の広がり', 60) }],
  ...VOICE, ['鳴らし方', PLAY()],
];
export const SMP: Group[] = [
  ['サンプル', { rt: P('元の高さ', 60, 0, 127, 'note', { int: true }), tu: CT('微調整', 0, -100, 100), st: PC('始まり', 0), en: PC('終わり', 100), rv: OP('向き', 0, ['そのまま', '逆再生']), hd: OP('長さ', 0, ['押している間', '最後まで']), lm: OP('ループ', 0, ['なし', '繰り返す']), ls: PC('ループの始まり', 0), xf: PC('ループのなじみ', 10, 0, 50) }],
  ...VOICE.map(([n, d]): Group => (n === '音量の変化' ? [n, { ...d, s: { ...d.s, d: 100 }, a: { ...d.a, d: 1 } }] : [n, d])), ['鳴らし方', PLAY()],
];
const OUT: Group = ['出力', { dr: DB('ドライブ', 0, 0, 36), pn: PC('左右', 0, -100, 100), ch: OP('重ねずに止める', 0, ['なし', 'グループ 1', 'グループ 2', 'グループ 3']), vs: PC('強さ → 音量', 80), vo: DB('音量', 0, -36, 18) }];
export const PAD: Group[] = [
  ['胴の音', { bw: OP('波形', 0, ['サイン', '三角', '矩形']), tu: HZ('高さ', 60, 20, 8000), sw: P('下がる幅', 2, 0, 7, 'oct'), sd: MS('下がる時間', 60, 2, 1000), bd: MS('長さ', 400, 5, 5000), bl: PC('大きさ', 80) }],
  ['ノイズ', { ns: OP('種類', 0, ['ノイズ', '金属']), nt: OP('フィルター', 1, ['ローパス', 'ハイパス', 'バンドパス']), nf: HZ('周波数', 2000, 40, 18000), nd: MS('長さ', 150, 5, 5000), nl: PC('大きさ', 0), cl: OP('たたき方', 0, ['1 回', '手拍子']) }],
  ['アタック', { ck: PC('クリック', 0) }], OUT,
];
export const PADS: Group[] = [['サンプル', { tn: P('高さ', 0, -24, 24, '半音'), st: PC('始まり', 0), en: PC('終わり', 100), rv: OP('向き', 0, ['そのまま', '逆再生']), dc: MS('長さ', 10000, 10, 10000), hc: HZ('高域カット', 20000, 200, 20000) }], OUT];
export const flat = (G: Group[]): Defs => Object.assign({}, ...G.map((g) => g[1])) as Defs;
export const DSYN = flat(SYN), DSMP = flat(SMP), DPAD = flat(PAD), DPADS = flat(PADS);
export const valuesOf = (D: Defs, p?: Record<string, number>): Record<string, number> => { const o: Record<string, number> = {}; for (const k in D) o[k] = p?.[k] ?? D[k].d; return o; };
