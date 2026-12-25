// エフェクトの種類と項目。画面・再生・書き出しが同じものを使う
import { clamp } from './model';

/** 項目：n 名前・d 初期値・a〜b 範囲・u 単位・log 対数の目盛り・o 選択肢（値は番号）・if ほかの項目が 0 のときだけ使う */
export interface Param { n: string; d: number; a: number; b: number; u?: string; log?: boolean; o?: string[]; if?: string; int?: boolean }
export interface FxDef { n: string; g: string; ic: string; p: Record<string, Param> }

const P = (n: string, d: number, a: number, b: number, u = '', x: Partial<Param> = {}): Param => ({ n, d, a, b, u, ...x });
const HZ = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, 'Hz', { log: true });
const MS = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, 'ms', { log: true });
const PC = (n: string, d: number, a = 0, b = 100): Param => P(n, d, a, b, '%');
const DB = (n: string, d: number, a: number, b: number): Param => P(n, d, a, b, 'dB');
const OP = (n: string, d: number, o: string[]): Param => ({ n, d, a: 0, b: o.length - 1, o });
/** テンポに合わせる長さ（拍）。0 は自由 */
export const SYNC = [0, 4, 2, 1.5, 1, 0.75, 0.5, 1 / 3, 0.25, 1 / 6, 0.125];
const SN = ['自由', '1 小節', '2 分', '付点 4 分', '4 分', '付点 8 分', '8 分', '8 分 3 連', '16 分', '16 分 3 連', '32 分'];
const LFO = (hz: number, sy = 0): Record<string, Param> => ({ sy: OP('周期', sy, SN), hz: { ...HZ('速さ', hz, 0.02, 20), if: 'sy' } });
const MX = (d = 100): Record<string, Param> => ({ mx: PC('原音との割合', d), out: DB('出力', 0, -60, 24) });

export const FX: Record<string, FxDef> = {
  eq: { n: 'EQ', g: '音色', ic: 'eq', p: {
    lc: P('低域カット', 0, 0, 500, 'Hz'), lsf: HZ('低域 周波数', 120, 20, 1000), lsg: DB('低域', 0, -18, 18),
    p1f: HZ('中低域 周波数', 400, 40, 10000), p1g: DB('中低域', 0, -18, 18), p1q: P('中低域 幅', 1, 0.2, 10, 'Q', { log: true }),
    p2f: HZ('中高域 周波数', 2500, 200, 16000), p2g: DB('中高域', 0, -18, 18), p2q: P('中高域 幅', 1, 0.2, 10, 'Q', { log: true }),
    hsf: HZ('高域 周波数', 8000, 1000, 18000), hsg: DB('高域', 0, -18, 18), hc: P('高域カット', 0, 0, 20000, 'Hz'), ...MX() } },
  filt: { n: 'フィルター', g: '音色', ic: 'filt', p: { ty: OP('種類', 0, ['ローパス', 'ハイパス', 'バンドパス', 'ノッチ']), sl: OP('傾き', 1, ['12 dB', '24 dB']), f: HZ('周波数', 1200, 20, 20000), q: PC('レゾナンス', 25), dp: P('揺れの深さ', 0, 0, 5, 'oct'), ...LFO(0.5, 2), ...MX() } },
  comp: { n: 'コンプレッサー', g: '音量', ic: 'comp', p: { th: DB('しきい値', -20, -60, 0), ra: P('比率', 3, 1, 20, ': 1', { log: true }), kn: DB('ニー', 6, 0, 24), at: MS('アタック', 10, 0.1, 200), re: MS('リリース', 120, 10, 2000), mu: DB('持ち上げ', 0, 0, 24), ...MX() } },
  mb: { n: '帯域別コンプレッサー', g: '音量', ic: 'mb', p: { f1: HZ('低・中の境目', 200, 40, 1000), f2: HZ('中・高の境目', 2500, 1000, 12000), t1: DB('低域 しきい値', -24, -60, 0), t2: DB('中域 しきい値', -24, -60, 0), t3: DB('高域 しきい値', -24, -60, 0), ra: P('比率', 3, 1, 20, ': 1', { log: true }), at: MS('アタック', 10, 0.1, 200), re: MS('リリース', 120, 10, 2000), g1: DB('低域 音量', 0, -24, 24), g2: DB('中域 音量', 0, -24, 24), g3: DB('高域 音量', 0, -24, 24), ...MX() } },
  lim: { n: 'リミッター', g: '音量', ic: 'lim', p: { gn: DB('入力', 0, 0, 24), ce: DB('上限', -1, -12, 0), re: MS('リリース', 80, 1, 1000) } },
  gate: { n: 'ゲート', g: '音量', ic: 'gate', p: { th: DB('しきい値', -45, -80, 0), rg: DB('下げる量', 40, 0, 80), at: MS('アタック', 2, 0.1, 50), ho: P('ホールド', 80, 0, 500, 'ms'), re: MS('リリース', 150, 5, 2000), ...MX() } },
  trans: { n: 'トランジェント', g: '音量', ic: 'trans', p: { at: PC('アタック', 40, -100, 100), su: PC('余韻', 0, -100, 100), ...MX() } },
  duck: { n: 'ダッキング', g: '音量', ic: 'duck', p: { am: DB('下げる量', -12, -40, 0), th: DB('しきい値', -40, -70, 0), at: MS('アタック', 5, 0.5, 500), re: MS('リリース', 180, 20, 3000) } },
  sat: { n: 'サチュレーター', g: 'ひずみ', ic: 'sat', p: { dr: DB('ドライブ', 8, 0, 36), bi: PC('かたより', 0), tn: HZ('明るさ', 16000, 500, 20000), ...MX() } },
  dist: { n: 'ディストーション', g: 'ひずみ', ic: 'dist', p: { ty: OP('種類', 0, ['ハード', 'フォールド', 'ファズ']), dr: DB('ドライブ', 18, 0, 48), lo: HZ('低域カット', 40, 20, 1000), tn: HZ('明るさ', 6000, 300, 20000), ...MX() } },
  crush: { n: 'ビットクラッシャー', g: 'ひずみ', ic: 'crush', p: { bt: P('ビット', 8, 1, 16, 'bit'), sr: HZ('サンプリング周波数', 11000, 300, 48000), ...MX() } },
  cho: { n: 'コーラス', g: '揺れ', ic: 'cho', p: { ...LFO(0.8), dp: PC('深さ', 40), wd: PC('広がり', 100), ...MX(45) } },
  flan: { n: 'フランジャー', g: '揺れ', ic: 'flan', p: { ...LFO(0.25), dp: PC('深さ', 70), fb: PC('フィードバック', 50, -95, 95), wd: PC('広がり', 50), ...MX(50) } },
  phas: { n: 'フェイザー', g: '揺れ', ic: 'phas', p: { ...LFO(0.4), dp: PC('深さ', 80), f: HZ('中心', 800, 100, 5000), fb: PC('フィードバック', 40, -90, 90), wd: PC('広がり', 30), ...MX(50) } },
  trem: { n: 'トレモロ・オートパン', g: '揺れ', ic: 'trem', p: { ...LFO(5, 6), sh: OP('形', 0, ['なめらか', '四角', '下がる']), dp: PC('深さ', 60), ph: P('左右のずれ', 0, 0, 180, '°'), ...MX() } },
  dly: { n: 'ディレイ', g: '空間', ic: 'dly', p: { sy: OP('間隔', 5, SN), tm: { ...MS('時間', 300, 1, 2000), if: 'sy' }, fb: PC('フィードバック', 35, 0, 95), pp: OP('左右の動き', 0, ['そのまま', '交互']), lo: HZ('低域カット', 120, 20, 2000), tn: HZ('明るさ', 7000, 300, 20000), ...MX(25) } },
  rev: { n: 'リバーブ', g: '空間', ic: 'rev', p: { ty: OP('種類', 1, ['ルーム', 'ホール', 'プレート']), dc: P('長さ', 2, 0.1, 15, '秒', { log: true }), pd: P('遅れ', 15, 0, 250, 'ms'), dm: HZ('明るさ', 6000, 500, 20000), lo: HZ('低域カット', 150, 20, 1000), wd: PC('広がり', 100), ...MX(25) } },
  wide: { n: 'ステレオの広がり', g: '空間', ic: 'wide', p: { w: PC('広がり', 130, 0, 200), mb: P('低域をモノラルに', 0, 0, 500, 'Hz'), ...MX() } },
  pitch: { n: 'ピッチシフト', g: '変化', ic: 'pitch', p: { st: P('半音', 12, -24, 24, '', { int: true }), ct: P('微調整', 0, -100, 100, 'cent'), ...MX(50) } },
  glit: { n: 'グリッチ', g: '変化', ic: 'glit', p: { sy: OP('間隔', 3, ['1 小節', '2 分', '4 分', '8 分', '16 分']), pr: PC('起こる割合', 40), rp: PC('繰り返し', 100), rv: PC('逆再生', 40), st: PC('テープ停止', 20), sd: P('パターン', 1, 1, 999, '', { int: true }), ...MX() } },
};
export const FXG = ['音色', '音量', 'ひずみ', '揺れ', '空間', '変化'];
export const paramOf = (k: string, q: string): Param => FX[k].p[q];
export const defaults = (k: string): Record<string, number> => Object.fromEntries(Object.entries(FX[k].p).map(([q, d]) => [q, d.d]));
/** 値 ⇔ 0〜1 の位置 */
export const toPos = (d: Param, v: number): number => (d.log ? Math.log(clamp(v, d.a, d.b) / d.a) / Math.log(d.b / d.a) : (clamp(v, d.a, d.b) - d.a) / (d.b - d.a));
export function fromPos(d: Param, p: number): number {
  const x = clamp(p, 0, 1), v = d.log ? d.a * Math.pow(d.b / d.a, x) : d.a + (d.b - d.a) * x;
  if (d.o || d.int) return Math.round(v);
  return clamp(d.b - d.a > 1000 || d.log ? +v.toPrecision(3) : Math.round(v * 10) / 10, d.a, d.b);
}
export function fmt(d: Param, v: number): string {
  if (d.o) return d.o[Math.round(v)] ?? '';
  if (d.u === 'Hz' && d.b <= 20) return v.toFixed(2) + ' Hz';
  if (d.u === 'Hz') return v <= 0 ? 'オフ' : v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 1 : 2) + ' kHz' : Math.round(v) + ' Hz';
  if (d.u === 'dB' && d.a === -60 && d.b === 24 && v <= -60) return '−∞ dB';
  if (d.u === 'ms' && v >= 1000) return (v / 1000).toFixed(2) + ' 秒';
  const s = d.int || d.u === '%' || d.u === '°' || d.u === 'cent' || (d.u === 'ms' && v >= 100) ? String(Math.round(Math.abs(v))) : Math.abs(v).toFixed(d.log && v < 10 && d.u !== 'ms' ? 2 : 1);
  return (v < 0 && +s ? '−' : v > 0 && d.a < 0 ? '+' : '') + s + (d.u ? ' ' + d.u : '');
}
