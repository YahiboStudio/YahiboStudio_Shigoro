// 先に鳴らす音を、画面とは別の所で作る。計算は core/inst.ts（書き出しと同じ）
import { renderNote } from '../core/inst';
import { putSample } from '../core/samples';
import type { Snd } from '../core/mixdown';
export type Ask = { smp: { id: string; name: string; sr: number; ch: Float32Array[] } } | { k: string; e: Snd & { lim?: number }; sr: number };
const W = self as unknown as { onmessage: (e: MessageEvent<Ask>) => void; postMessage(m: unknown, t?: Transferable[]): void };
W.onmessage = ({ data: d }) => { if ('smp' in d) { putSample(d.smp.id, d.smp.name, d.smp.sr, d.smp.ch); return; } const r = renderNote(d.e.inst, d.e, d.sr); W.postMessage({ k: d.k, r }, [r[0].buffer, r[1].buffer]); };
