// トラックの音源。内蔵音源（synth.ts）と、シンセ・ドラムマシン・サンプラー（voice.ts）をまとめて扱う
import * as Y from './synth';
import { pad, tailPad, tailSmp, tailSyn, voice, type Hit, type LR } from './voice';
import { DPAD, DPADS, DSMP, DSYN, SYNC, type Defs } from './instdefs2';
import { KITS } from './presets';

/** ドラムマシンの 1 つの音：n 名前・smp サンプル・p 項目の値 */
export interface Pad { n?: string; smp?: string; p: Record<string, number> }
/** 音源：k 種類。シンセ（synth）は p、サンプラー（sampler）は p と smp、ドラムマシン（kit）は pads。n はプリセットの名前 */
export interface Inst extends Y.Inst { n?: string; p?: Record<string, number>; smp?: string; pads?: Record<string, Pad>; ro?: string }
export const NEW = ['synth', 'kit', 'sampler'];
export const isNew = (i?: Inst | null): boolean => !!i && NEW.includes(i.k);
export const isDrum = (i?: Inst | null): boolean => (i?.k === 'kit' ? true : isNew(i) ? false : Y.isDrum(i));
export const PADK = Object.keys(Y.INSTS.drums.drum || {}).map(Number).sort((a, b) => a - b);
const alias = (p: number): number => (PADK.includes(p) ? p : Number((Y.INSTS.drums.alias || {})[p]) || 0);
/** ドラムマシンの、高さ p で鳴る音。なければ null */
export const padOf = (i: Inst, p: number): Pad | null => i.pads?.[p] || i.pads?.[alias(p)] || null;
/** ドラムの行の名前 */
export const rowName = (i: Inst, p: number): string => (i.k === 'kit' && padOf(i, p)?.n) || Y.drumOf(p)?.n || '';
export function noteTail(i: Inst, p: number, d: number): number { if (i.k === 'synth') return tailSyn(i.p, d); if (i.k === 'sampler') return tailSmp(i.smp, i.p, p, d); if (i.k === 'kit') { const q = padOf(i, p); return q ? tailPad(q.p, q.smp) : 0; } return Y.noteTail(i, p, d); }
/** 曲のテンポに合わせる揺れの速さを入れる */
export function live(i: Inst, bpm: number): Inst { const s = isNew(i) && i.p?.sy ? SYNC[i.p.sy] : 0; return s ? { ...i, p: { ...i.p, hz: bpm / 60 / s } } : i; }
/** 1 つの音だけを作るのに要る分。ほかの音を変えても作り直さないようにする */
export const only = (i: Inst, p: number): Inst => { if (i.k !== 'kit') return i; const q = padOf(i, p); return { k: 'kit', pads: q ? { [p]: q } : {} }; };
export function renderNote(i: Inst, e: Hit, sr: number): LR {
  if (i.k === 'synth') return voice(i.p, undefined, e, sr, i.p?.hz); if (i.k === 'sampler') return voice(i.p, i.smp || '', e, sr, i.p?.hz);
  if (i.k === 'kit') { const q = padOf(i, e.p); return q ? pad(q.p, q.smp, e, sr) : [new Float32Array(1), new Float32Array(1)]; }
  const n = Math.max(1, Math.ceil(Math.min(Y.noteTail(i, e.p, e.d), e.lim ?? Infinity) * sr)), L = new Float32Array(n), R = new Float32Array(n); Y.addNote(i, e.p, e.v, e.d, 0, 0, L, R, n, sr); return [L, R];
}
export const smpsOf = (i: Inst): string[] => [i.smp, ...Object.values(i.pads || {}).map((q) => q.smp)].filter((x): x is string => !!x);
/** 読んだデータを直す。知らない項目は残す */
export function cleanInst(o: Record<string, unknown>): Inst {
  const k = typeof o.k === 'string' && (NEW.includes(o.k) || o.k in Y.INSTS) ? o.k : 'piano', r = { ...o, k } as Inst, obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
  const vals = (D: Defs, x: unknown): Record<string, number> => { const q = { ...obj(x) } as Record<string, number>; for (const n in D) if (n in q) { const v = q[n]; if (typeof v !== 'number' || !isFinite(v)) delete q[n]; else { const c = Math.max(D[n].a, Math.min(D[n].b, v)); q[n] = D[n].o || D[n].int ? Math.round(c) : c; } } return q; };
  if (!NEW.includes(k)) return r; if (typeof r.n !== 'string') delete r.n; if (typeof r.smp !== 'string') delete r.smp;
  if (k !== 'kit') r.p = vals(k === 'synth' ? DSYN : DSMP, o.p);
  else { const P = Object.entries(obj(o.pads)).filter(([p]) => /^\d+$/.test(p) && +p < 128); r.pads = P.length ? Object.fromEntries(P.map(([p, x]) => { const y = obj(x), z = { ...y } as unknown as Pad; if (typeof y.smp !== 'string') delete z.smp; if (typeof y.n !== 'string') delete z.n; z.p = vals(z.smp ? DPADS : DPAD, y.p); return [p, z]; })) : JSON.parse(JSON.stringify(KITS[0][2])); }
  return r;
}
