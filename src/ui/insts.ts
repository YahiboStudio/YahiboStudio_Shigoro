// 音源の一覧（左のパネル）と、名前・アイコン
import { INSTS } from '../core/synth';
import type { Inst } from '../core/inst';
import { SYNS, kitInst, synInst } from '../core/presets';

export const GROUPS: [string, [string, string][]][] = [
  ['ドラム', [['drums', 'drum'], ['kit', 'pads']]],
  ['鍵盤', [['piano', 'key'], ['epiano', 'key'], ['organ', 'key'], ['bell', 'note'], ['mallet', 'note']]],
  ['シンセ', [['synth', 'tune'], ['lead', 'syn'], ['pad', 'syn'], ['sbass', 'syn']]],
  ['弦・管', [['guitar', 'str'], ['bass', 'str'], ['strings', 'str'], ['brass', 'wind'], ['flute', 'wind']]],
  ['サンプル', [['sampler', 'wave']]],
];
const SHORT: Record<string, string> = { epiano: 'エレピ', lead: 'リード', pad: 'パッド', synth: 'シンセ', kit: 'ドラムマシン', sampler: 'サンプラー' };
export const kindName = (k: string): string => SHORT[k] || (INSTS[k] || INSTS.piano).n;
export const instName = (i: Inst): string => i.n || kindName(i.k);
export const instIcon = (k: string): string => GROUPS.flatMap((g) => g[1]).find((x) => x[0] === k)?.[1] || 'key';
/** 一覧で選んだ音源の、初めの形。synth:プリセット も使える */
export function makeInst(v: string): Inst { const [k, id] = v.split(':'); return k === 'synth' ? (synInst(id || 'saw') as Inst) : k === 'kit' ? kitInst(id) : k === 'sampler' ? { k, p: {} } : { k }; }
/** 聞き比べで選べる音源 */
export const PICKS: [string, string][] = [...GROUPS.flatMap((g) => g[1]).filter(([k]) => !['drums', 'kit', 'sampler', 'synth'].includes(k)).map(([k]) => [k, kindName(k)] as [string, string]), ...SYNS.filter((x) => x[0] !== 'init').map((x) => ['synth:' + x[0], x[1]] as [string, string])];
