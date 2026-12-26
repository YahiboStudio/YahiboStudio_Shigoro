// 曲のデータ（.shigoro ファイルの中身。JSON）
//
// - 時間の単位は「拍」（4 分音符 = 1）。テンポを変えても、データは変わらない
// - 項目を足すときは「なくても動く項目」にし、読むときに初期値を入れる。知らない項目は消さずに残す
// - 形を変えるときは VERSION を上げ、前の形を読んで直す処理を parseSong に足す
import { cleanIv } from './scale';
import { cleanInst, isNew, smpsOf, type Inst } from './inst';
import { packSample, sampleOf, unpackSample } from './samples';
import { FX, defaults } from './fxdefs';

/** 2：シンセ・ドラムマシン・サンプラー。使っていない曲は 1 のまま書くので、前のバージョンでも開ける */
export const VERSION = 2;
/** ノート：高さ（0〜127。60 が中央のド）・始まり（クリップの中の拍）・長さ（拍）・強さ（1〜127） */
export interface Note { p: number; t: number; d: number; v: number }
/** クリップ：at 位置・len 長さ・off 中身のどこから見せるか（どれも拍） */
export interface Clip { id: string; at: number; len: number; off: number; notes: Note[] }
/** オートメーションの点：t 曲の拍・v 値 */
export interface Pt { t: number; v: number }
/** エフェクト：k 種類・p 項目の値・src ダッキングのきっかけのトラック・auto 項目ごとの動き・by さいころで足したもの */
export interface Fx { id: string; k: string; on: boolean; p: Record<string, number>; src?: string; auto?: Record<string, Pt[]>; by?: string }
export interface Track { id: string; name: string; color: number; inst: Inst; vol: number; pan: number; mute: boolean; solo: boolean; fx: Fx[]; clips: Clip[] }
/** 曲の区間（イントロ・サビなど）。at・len は拍 */
export interface Section { id: string; name: string; at: number; len: number }
export interface Song {
  app: 'shigoro'; v: number; name: string;
  bpm: number; sig: [number, number]; key: { root: number; minor: boolean; scale?: string; notes?: number[] };
  sections: Section[]; tracks: Track[];
  master: { vol: number; fx: Fx[] }; loop: { on: boolean; a: number; b: number };
  /** Matsuko Editor に送った曲の印。素材の shg と同じ値 */
  link?: string;
}

export const MIN_DB = -60, MAX_DB = 6;
export const COLORS = ['#e08a78', '#d9ae62', '#9dbb74', '#6db5ae', '#7f9fd0', '#a98cc8', '#cc86a6'];
export const SIGS: [number, number][] = [[4, 4], [3, 4], [2, 4], [5, 4], [6, 8], [7, 8], [9, 8], [12, 8]];

let seq = 0;
export const uid = (): string => Date.now().toString(36) + (seq++).toString(36) + Math.floor(Math.random() * 1679616).toString(36);
export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
/** 計算の誤差がたまらないよう、960 分の 1 拍より細かい 1/10 万拍で丸める */
export const r5 = (x: number): number => Math.round(x * 1e5) / 1e5 || 0;

export const newFx = (k: string): Fx => ({ id: uid(), k, on: true, p: defaults(k) });
export function newTrack(k: string, name: string, color: number): Track {
  return { id: uid(), name, color: color % COLORS.length, inst: { k }, vol: -6, pan: 0, mute: false, solo: false, fx: [], clips: [] };
}
export function newSong(): Song {
  return {
    app: 'shigoro', v: VERSION, name: '無題の曲', bpm: 120, sig: [4, 4], key: { root: 0, minor: false }, sections: [],
    tracks: [newTrack('drums', 'ドラム', 0), newTrack('bass', 'ベース', 1), newTrack('piano', 'コード', 2), newTrack('lead', 'メロディー', 3)],
    master: { vol: 0, fx: [] }, loop: { on: false, a: 0, b: 16 },
  };
}

const num = (x: unknown, d: number, a = -Infinity, b = Infinity): number => (typeof x === 'number' && isFinite(x) ? clamp(x, a, b) : d);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const arr = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object') : []);
const str = (x: unknown, d: string): string => (typeof x === 'string' ? x : d);

function keyOf(o: Record<string, unknown>): Song['key'] {
  const k = { ...o, root: ((Math.round(num(o.root, 0)) % 12) + 12) % 12, minor: !!o.minor } as Song['key'];
  if (typeof o.scale !== 'string' || !o.scale) delete k.scale; if (Array.isArray(o.notes)) k.notes = cleanIv(o.notes); else delete k.notes; return k;
}

/** 読む。足りない項目に初期値を入れ、範囲を超えた値を直す。Shigoro の曲でなければ Error */
export function parseSong(text: string): Song {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\ufeff/, '')); } catch { throw new Error('ファイルを読み込めません。壊れている可能性があります'); }
  const o = obj(raw);
  if (o.app !== 'shigoro' || !Array.isArray(o.tracks)) throw new Error('Shigoro の曲ではありません');
  if (num(o.v, 1) > VERSION) throw new Error('新しいバージョンの Shigoro で作られた曲です。Shigoro を更新してください');
  for (const [i, x] of Object.entries(obj(o.samples))) unpackSample(i, obj(x)); delete o.samples;
  const ids = new Set<string>(), id = (x: unknown): string => { let s = str(x, ''); if (!s || ids.has(s)) s = uid(); ids.add(s); return s; };
  const sg = Array.isArray(o.sig) ? o.sig : [], den = num(sg[1], 4), key = obj(o.key), lp = obj(o.loop), ms = obj(o.master);
  // 知らない種類のエフェクト（新しいバージョンで作ったもの）は、使わずに残す
  const fxs = (x: unknown): Fx[] => arr(x).map((f) => {
    const k = str(f.k, ''), D = Object.hasOwn(FX, k) ? FX[k].p : null, q = { ...f, id: id(f.id), k, on: f.on !== false } as Fx;
    if (!D) return q;
    const p = obj(f.p), au = obj(f.auto); q.p = { ...(p as Record<string, number>) }; delete q.auto; if (typeof f.src !== 'string') delete q.src;
    for (const n in D) { const v = num(p[n], D[n].d, D[n].a, D[n].b); q.p[n] = D[n].o || D[n].int ? Math.round(v) : v; }
    const A = Object.entries(au).flatMap(([n, L]) => { const d = D[n], P = d ? arr(L).filter((z) => typeof z.t === 'number' && typeof z.v === 'number').map((z) => ({ t: num(z.t, 0, 0), v: num(z.v, d.d, d.a, d.b) })).sort((y, z) => y.t - z.t) : []; return P.length ? [[n, P] as const] : []; });
    if (A.length) q.auto = Object.fromEntries(A); return q;
  });
  const a = num(lp.a, 0, 0), b = num(lp.b, a + 16, 0);
  if (typeof o.link !== 'string' || !o.link) delete o.link;
  return {
    ...o, app: 'shigoro', v: VERSION, name: str(o.name, '無題の曲'), bpm: num(o.bpm, 120, 20, 400),
    sig: [Math.round(num(sg[0], 4, 1, 32)), [1, 2, 4, 8, 16].includes(den) ? den : 4],
    key: keyOf(key),
    sections: arr(o.sections).map((s) => ({ ...s, id: id(s.id), name: str(s.name, ''), at: num(s.at, 0, 0), len: num(s.len, 16, 0.25) })).sort((x, y) => x.at - y.at),
    tracks: arr(o.tracks).map((t, i) => {
      const n = obj(t.inst);
      return {
        ...t, id: id(t.id), name: str(t.name, 'トラック ' + (i + 1)), color: Math.round(num(t.color, i, 0)) % COLORS.length,
        inst: cleanInst(n),
        vol: num(t.vol, 0, MIN_DB, MAX_DB), pan: num(t.pan, 0, -1, 1), mute: !!t.mute, solo: !!t.solo, fx: fxs(t.fx),
        clips: arr(t.clips).map((c) => ({
          ...c, id: id(c.id), at: num(c.at, 0, 0), len: num(c.len, 4, 0.01), off: num(c.off, 0, 0),
          notes: arr(c.notes).filter((x) => typeof x.p === 'number' && typeof x.t === 'number').map((x) => ({ ...x, p: Math.round(num(x.p, 60, 0, 127)), t: num(x.t, 0, 0), d: num(x.d, 0.25, 0.01), v: Math.round(num(x.v, 100, 1, 127)) })),
        })).sort((x, y) => x.at - y.at),
      };
    }),
    master: { ...ms, vol: num(ms.vol, 0, MIN_DB, MAX_DB), fx: fxs(ms.fx) }, loop: { ...lp, on: !!lp.on && b > a, a, b: b > a ? b : a + 16 },
  } as Song;
}
/** ファイルに書く形。使っているサンプルの音も入れる */
export function writeSong(s: Song): string {
  const I = [...new Set(s.tracks.flatMap((t) => smpsOf(t.inst)))].map((i) => sampleOf(i)).filter((x) => x !== null);
  return JSON.stringify({ ...s, v: s.tracks.some((t) => isNew(t.inst)) ? 2 : 1, ...(I.length ? { samples: Object.fromEntries(I.map((x) => [x.id, packSample(x)])) } : {}) });
}
