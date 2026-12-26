// シンセとドラムマシンのプリセット。音量（vo）は、内蔵音源と大きさ（LUFS）がそろうように決めた値
import type { Pad } from './inst';
type V = Record<string, number>;
/** [id, 名前, 分類, 役割, 値] */
export type Preset = [string, string, string, 'bass' | 'chord' | 'mel', V];
const B = 'ベース', L = 'リード', C = 'プラック・鍵盤', A = 'パッド', E = '効果';
const SYN0: Preset[] = [
  ['init', '初期設定', '基本', 'mel', {}],
  ['sub', 'サブベース', B, 'bass', { w1: 0, l1: 100, a: 4, d: 500, s: 90, r: 80, mo: 1, gl: 40, dr: 6 }],
  ['b808', '808 ベース', B, 'bass', { w1: 0, l1: 100, a: 1, d: 2500, s: 0, r: 200, pe: 12, pd: 40, mo: 1, gl: 90, dr: 10 }],
  ['reese', 'うねるベース', B, 'bass', { w1: 2, w2: 2, l1: 70, l2: 70, f2: 22, un: 3, ud: 20, us: 40, sb: 40, fc: 650, fr: 15, lf: 0.6, sy: 1, a: 5, d: 400, s: 90, r: 120, mo: 1 }],
  ['acid', 'アシッドベース', B, 'bass', { w1: 2, l1: 100, fc: 260, fr: 78, fe: 3.6, d2: 260, dr: 14, a: 1, d: 700, s: 60, r: 60, mo: 1, gl: 60, vf: 1 }],
  ['wob', 'ワブルベース', B, 'bass', { w1: 2, w2: 3, l1: 70, l2: 60, f2: 10, sb: 50, un: 3, ud: 14, us: 30, fc: 500, fr: 45, lf: 2.4, sy: 6, dr: 12, a: 3, d: 400, s: 100, r: 60, mo: 1 }],
  ['fmb', '硬いベース', B, 'bass', { w1: 0, w2: 0, l1: 100, t2: 12, f2: 0, fm: 62, fc: 3800, fe: 1.5, d2: 150, a: 1, d: 500, s: 45, r: 70, mo: 1 }],
  ['saw', 'ノコギリのリード', L, 'mel', { w1: 2, w2: 2, l1: 70, l2: 50, un: 3, ud: 14, fc: 6500, fr: 12, a: 4, d: 400, s: 75, r: 160, lp: 12, hz: 5.3, lo: 350 }],
  ['super', '厚いリード', L, 'mel', { w1: 2, l1: 90, w2: 2, t2: 12, l2: 35, un: 7, ud: 34, us: 90, fc: 11000, a: 3, d: 500, s: 80, r: 240, sb: 15 }],
  ['sq', '矩形のリード', L, 'mel', { w1: 3, l1: 90, pw: 28, fc: 7000, a: 3, d: 300, s: 70, r: 120, lp: 14, hz: 5.6, lo: 300, mo: 1, gl: 50 }],
  ['chip', 'ゲーム機の音', L, 'mel', { w1: 3, l1: 90, pw: 25, a: 1, d: 250, s: 55, r: 40 }],
  ['whis', '口笛', L, 'mel', { w1: 0, l1: 95, nl: 3, fc: 5000, a: 45, d: 300, s: 90, r: 160, lp: 22, hz: 5.4, lo: 250, oc: 1, mo: 1, gl: 70 }],
  ['sync', '鋭いリード', L, 'mel', { w1: 2, w2: 2, l1: 90, t2: 19, f2: 5, fm: 40, fc: 5200, fr: 25, fe: 1.4, d2: 500, a: 2, d: 400, s: 75, r: 120, dr: 8, mo: 1, gl: 40 }],
  ['pluck', '明るいプラック', C, 'chord', { w1: 2, w2: 3, l1: 70, l2: 45, un: 3, ud: 16, us: 70, fc: 500, fr: 22, fe: 4.2, d2: 260, a: 1, d: 650, s: 0, r: 260, vf: 1 }],
  ['soft', 'やわらかいプラック', C, 'chord', { w1: 1, w2: 0, l1: 90, t2: 12, f2: 0, l2: 30, fc: 1400, fe: 2, d2: 180, a: 2, d: 900, s: 0, r: 320 }],
  ['fmep', 'きらめくエレピ', C, 'chord', { w1: 0, w2: 0, l1: 95, t2: 24, f2: 3, fm: 34, l2: 6, a: 1, d: 2600, s: 0, r: 350, un: 2, ud: 5, us: 50, vs: 85 }],
  ['glass', 'ガラスのベル', C, 'mel', { w1: 0, w2: 0, l1: 90, t2: 19, f2: 0, fm: 42, l2: 14, a: 1, d: 3200, s: 0, r: 1200, un: 3, ud: 7, us: 80 }],
  ['stab', 'コードの一撃', C, 'chord', { w1: 2, l1: 85, un: 5, ud: 26, us: 90, fc: 1800, fr: 20, fe: 2.4, d2: 200, a: 1, d: 320, s: 0, r: 160, dr: 5 }],
  ['warm', 'あたたかいパッド', A, 'chord', { w1: 2, w2: 1, l1: 60, l2: 50, un: 5, ud: 16, us: 90, fc: 1100, fr: 8, lf: 0.4, hz: 0.18, a: 500, d: 1200, s: 85, r: 1400, a2: 900, d2: 2000, s2: 60, fe: 0.8 }],
  ['choir', '声のようなパッド', A, 'chord', { w1: 3, w2: 2, pw: 35, l1: 45, l2: 45, un: 5, ud: 20, us: 100, ft: 3, fc: 950, fr: 38, nl: 3, lp: 9, hz: 4.8, a: 350, d: 1000, s: 90, r: 1100 }],
  ['air', '空気のパッド', A, 'chord', { w1: 1, w2: 2, l1: 60, l2: 25, t2: 12, nl: 9, un: 5, ud: 18, us: 100, fc: 3800, lf: 0.7, hz: 0.12, a: 900, d: 1500, s: 90, r: 2400 }],
  ['pulse', '脈打つパッド', A, 'chord', { w1: 2, l1: 80, un: 5, ud: 22, us: 90, fc: 900, fr: 30, lf: 1.6, lw: 1, sy: 6, la: 45, a: 60, d: 800, s: 90, r: 500 }],
  ['rise', '上がっていく音', E, 'mel', { w1: 2, l1: 45, nl: 35, un: 7, ud: 50, us: 100, fc: 300, fr: 35, fe: 5.5, a2: 5000, d2: 5000, s2: 100, a: 2500, d: 1000, s: 100, r: 300, pe: -24, pd: 3000 }],
  ['zap', 'レーザー', E, 'mel', { w1: 3, l1: 90, pe: 36, pd: 160, a: 1, d: 320, s: 0, r: 100, fc: 9000 }],
  ['wind', '風', E, 'chord', { l1: 0, nl: 80, ft: 3, fc: 700, fr: 62, lf: 1.3, lw: 4, hz: 0.6, a: 1200, d: 1000, s: 100, r: 2000, vs: 40 }],
];
const HH: V = { bl: 0, ns: 1, nt: 1, nf: 7000, nl: 70, nd: 60, ch: 1 };
type Row = [number, V];
const KIT = (R: Row[]): Record<string, Pad> => Object.fromEntries(R.map(([k, p]) => [k, { p }]));
const tom = (tu: number, x: V = {}): V => ({ tu, sw: 0.8, sd: 90, bd: 420, bl: 75, nl: 6, nt: 0, nf: 1500, nd: 60, ...x });
const REST: Row[] = [[49, { bl: 0, nl: 65, nt: 1, nf: 5200, nd: 1500 }], [51, { bl: 0, ns: 1, nt: 2, nf: 6200, nl: 55, nd: 900 }], [54, { bl: 0, ns: 1, nt: 1, nf: 8200, nl: 55, nd: 180 }], [56, { bw: 2, tu: 560, sw: 0, bd: 260, bl: 38, nl: 25, ns: 1, nt: 2, nf: 1800, nd: 160 }], [70, { bl: 0, nl: 40, nt: 1, nf: 6500, nd: 70 }]];
const kit = (R: Row[]): Record<string, Pad> => KIT([...REST.filter(([k]) => !R.some((x) => x[0] === k)), ...R]);
const KIT0: [string, string, Record<string, Pad>][] = [
  ['std', 'スタンダード', kit([[36, { tu: 50, sw: 2.2, sd: 50, bd: 330, bl: 95, ck: 45, dr: 4 }], [37, { tu: 1700, sw: 0, bd: 30, bl: 45, nl: 30, nt: 2, nf: 3000, nd: 25 }], [38, { bw: 1, tu: 185, sw: 0.6, sd: 30, bd: 150, bl: 50, nl: 55, nt: 1, nf: 1400, nd: 210, ck: 30 }], [39, { bl: 0, nl: 75, nt: 2, nf: 1400, nd: 200, cl: 1 }], [42, HH], [46, { ...HH, nd: 420 }], [41, tom(85)], [45, tom(120)], [48, tom(170)]])],
  ['e808', 'エレクトロ', kit([[36, { tu: 44, sw: 1.6, sd: 45, bd: 1100, bl: 100, ck: 15, dr: 3 }], [37, { tu: 1750, sw: 0, bw: 1, bd: 28, bl: 55, nl: 15, nt: 2, nf: 2500, nd: 20 }], [38, { tu: 180, sw: 0.4, sd: 25, bd: 170, bl: 45, nl: 48, nt: 1, nf: 2200, nd: 180 }], [39, { bl: 0, nl: 80, nt: 2, nf: 1100, nd: 260, cl: 1 }], [42, { ...HH, nf: 8500, nd: 45 }], [46, { ...HH, nf: 8000, nd: 550 }], [41, tom(75, { bd: 600, nl: 0 })], [45, tom(110, { bd: 520, nl: 0 })], [48, tom(155, { bd: 450, nl: 0 })]])],
  ['house', 'ハウス', kit([[36, { tu: 52, sw: 2.8, sd: 65, bd: 430, bl: 100, ck: 60, dr: 9 }], [37, { tu: 1500, sw: 0.2, bd: 35, bl: 50, nl: 25, nt: 2, nf: 2600, nd: 30 }], [38, { bw: 1, tu: 210, sw: 0.8, sd: 25, bd: 120, bl: 40, nl: 65, nt: 1, nf: 1800, nd: 230, dr: 6 }], [39, { bl: 0, nl: 90, nt: 2, nf: 1600, nd: 230, cl: 1, dr: 4 }], [42, { ...HH, nf: 9000, nd: 50 }], [46, { ...HH, nf: 7200, nd: 330, nl: 80 }], [41, tom(95)], [45, tom(130)], [48, tom(180)]])],
  ['hip', 'ヒップホップ', kit([[36, { tu: 48, sw: 2, sd: 55, bd: 380, bl: 100, ck: 55, nl: 10, nt: 0, nf: 700, nd: 60, dr: 14 }], [37, { tu: 1200, sw: 0.3, bd: 40, bl: 50, nl: 35, nt: 2, nf: 2200, nd: 40, dr: 8 }], [38, { bw: 1, tu: 165, sw: 0.9, sd: 30, bd: 190, bl: 55, nl: 65, nt: 1, nf: 900, nd: 260, ck: 40, dr: 14 }], [39, { bl: 0, nl: 85, nt: 2, nf: 1300, nd: 180, cl: 1, dr: 10 }], [42, { ...HH, ns: 0, nf: 6000, nd: 55, nl: 45, dr: 6 }], [46, { ...HH, ns: 0, nf: 5500, nd: 330, nl: 42, dr: 6 }], [41, tom(80, { dr: 8 })], [45, tom(112, { dr: 8 })], [48, tom(150, { dr: 8 })]])],
  ['lofi', 'ローファイ', kit([[36, { tu: 55, sw: 1.4, sd: 40, bd: 240, bl: 85, nl: 14, nt: 0, nf: 500, nd: 80, dr: 8 }], [37, { tu: 900, sw: 0, bd: 35, bl: 45, nl: 30, nt: 2, nf: 1600, nd: 35 }], [38, { bw: 1, tu: 200, sw: 0.4, sd: 30, bd: 110, bl: 40, nl: 55, nt: 2, nf: 2200, nd: 170, dr: 8 }], [39, { bl: 0, nl: 70, nt: 2, nf: 900, nd: 170, cl: 1 }], [42, { ...HH, ns: 0, nt: 2, nf: 5200, nd: 45, nl: 55 }], [46, { ...HH, ns: 0, nt: 2, nf: 4800, nd: 220, nl: 50 }], [41, tom(90)], [45, tom(125)], [48, tom(165)]])],
  ['chip', 'ゲーム機', kit([[36, { bw: 2, tu: 45, sw: 3, sd: 50, bd: 170, bl: 70 }], [37, { bw: 2, tu: 900, sw: 0, bd: 30, bl: 40 }], [38, { bw: 2, tu: 180, sw: 1, sd: 30, bd: 60, bl: 30, nl: 60, nt: 0, nf: 9000, nd: 130 }], [39, { bl: 0, nl: 60, nt: 0, nf: 6000, nd: 90, cl: 1 }], [42, { bl: 0, nl: 45, nt: 1, nf: 6000, nd: 35, ch: 1 }], [46, { bl: 0, nl: 45, nt: 1, nf: 5000, nd: 170, ch: 1 }], [41, { bw: 2, tu: 90, sw: 1.5, sd: 90, bd: 200, bl: 55 }], [45, { bw: 2, tu: 130, sw: 1.5, sd: 90, bd: 190, bl: 55 }], [48, { bw: 2, tu: 190, sw: 1.5, sd: 90, bd: 180, bl: 55 }]])],
];
/** 音量（dB） */
const SV: Record<string, number> = {init: -8, sub: -5.5, b808: 0, reese: -4, acid: -0.5, wob: -3.5, fmb: -2.5, saw: -7, super: -9, sq: -6, chip: -4.5, whis: -9.5, sync: -8, pluck: 3, soft: -1, fmep: -6, glass: -5.5, stab: 0.5, warm: -6, choir: -2, air: -4.5, pulse: -5, rise: -1.5, zap: 1.5, wind: 12};
const KV: Record<string, V> = {std: {36: 3, 37: 3, 38: -1.5, 39: 6, 41: 2.5, 42: 8, 45: 4.5, 46: 8, 48: 4, 49: -5.5, 51: 6, 54: 9, 56: 0, 70: -6.5}, e808: {36: 4, 37: -1.5, 38: 0.5, 39: 7, 41: 3.5, 42: 9, 45: 3.5, 46: 10.5, 48: 3.5, 49: -5.5, 51: 6, 54: 9, 56: 0, 70: -6.5}, house: {36: 4, 37: 2.5, 38: -1.5, 39: 3, 41: 5, 42: 10, 45: 4.5, 46: 8, 48: 4, 49: -5.5, 51: 6, 54: 9, 56: 0, 70: -6.5}, hip: {36: 6, 37: 0.5, 38: -1, 39: 2.5, 41: 4, 42: -5, 45: 3.5, 46: -5, 48: 2.5, 49: -5.5, 51: 6, 54: 9, 56: 0, 70: -6.5}, lofi: {36: 4, 37: 5, 38: 4, 39: 9, 41: 5, 42: -0.5, 45: 4.5, 46: 1, 48: 4, 49: -5.5, 51: 6, 54: 9, 56: 0, 70: -6.5}, chip: {36: 2.5, 37: 3, 38: 3, 39: 2, 41: 3, 42: -3, 45: 2.5, 46: -3.5, 48: 2, 49: -5.5, 51: 6, 54: 9, 56: 0, 70: -6.5}};
export const SYNS: Preset[] = SYN0.map(([i, n, g, r, p]) => [i, n, g, r, SV[i] ? { ...p, vo: SV[i] } : p]);
/** [id, 名前, 音] */
export const KITS: [string, string, Record<string, Pad>][] = KIT0.map(([i, n, P]) => [i, n, Object.fromEntries(Object.entries(P).map(([k, x]) => [k, { p: KV[i]?.[k] ? { ...x.p, vo: KV[i][k] } : x.p }]))]);
export const synInst = (id: string): { k: string; n: string; p: V; ro: string } | null => { const x = SYNS.find((q) => q[0] === id); return x ? { k: 'synth', n: x[1], p: { ...x[4] }, ro: x[3] } : null; };
export const kitInst = (id = 'std'): { k: string; n: string; pads: Record<string, Pad> } => { const x = KITS.find((q) => q[0] === id) || KITS[0]; return { k: 'kit', n: x[1], pads: JSON.parse(JSON.stringify(x[2])) as Record<string, Pad> }; };
